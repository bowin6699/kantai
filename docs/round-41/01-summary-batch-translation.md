# Round 41-A/B/D：每日摘要「整批上下文翻译」+ 预热 + 词表治理

> 状态：实施中（A 已完成，B/D 子 Agent 进行中）。最终 BUILD_ID / commit / 门禁结果见文末记录。

## 1. 问题（Round 41 只读排查结论）

球队页 `/teams/[id]/overview` 的「每日摘要」有四个相互叠加的问题：

1. **首访露英文**：Round 35 把同步翻译改成 `after()` 后台补译后，英文 HTML 先进入 ISR（`revalidate = 120s`）与 nginx `of_html` 页缓存（15s）；DB 里后来写入的中文要等缓存窗口过期、且正好被下一访客撞上才会生效（实测请求间隔中位 14s、p90 1884s、最长 2h07m）。
2. **3 段 = 3 次独立请求**：每段单独一次 `callZhipuText`，互不知道彼此、不带球队/对手上下文，「同篇译名统一」在当前架构下不可能做到。
3. **混引擎**：智谱单条失败 → 单条降级 B 站（`Index-Translate-2B#p5`，**无任何术语表**）；译文按 `sha1(英文)` 永久缓存、`isUsable` 接受任何历史引擎版本，同篇文章长期混引擎，同一人名出现多种译名（Gyökeres → 哲凯赖什/吉科雷斯/吉约凯斯…）。
4. **零质检**：`inspectTranslation` 只用于整篇文章路径；摘要路径没有任何质检，与 `inspectTranslation` 的路径不一致，Flash 小模型的「埃弗顿→托特纳姆热刺」「arsenal of firepower→大名单」这类张冠李戴会直接进缓存。

## 2. 方案 A：摘要整批上下文翻译

### 2.1 数据流

```
NewsSummary(server component)
  → readSummaryCache(ids)              // 同步、<5ms、严格当前版本
  → 命中：直接渲染中文
  → 未命中：先渲染英文，after() 后台执行
      → translateSummaries(items, context)
          → 命中「当前版本」缓存则跳过
          → 未命中整篇(N≤6段)一次请求：
              system = SUMMARY_BATCH_SYSTEM_PROMPT
                     + 球队/对手/联赛上下文（summaryContext）
                     + 命中术语表（matchGlossaryForText）
              user   = {"paragraphs":["英文1","英文2","英文3"]}
              输出   = {"paragraphs":["中文1","中文2","中文3"]}
          → parseSummaryJson：段数必须一致、每段必须有汉字，否则整批失败
          → 质检：inspectTranslation(文章质检复用) + checkSummaryEntities(实体一致性)
              - 不合格：带 issues 回灌模型修订一次
              - 仍不合格 / 请求异常：整批降级 B 站（system 注入同一份术语表）
              - B 站结果仍实体不一致：保留英文，不写坏缓存（宁缺毋滥）
          → cacheTranslations：只写当前版本 model tag
```

### 2.2 关键契约

| 位置 | 契约 |
| --- | --- |
| `lib/translate.ts` `translateSummaries(items, context?, {timeoutMs?})` | 入参 `{id,text}[]`；返回 `Map<id,zh>`；不抛错；命中缓存不发请求；未命中才翻译；只写当前版本 |
| `lib/translate.ts` `readSummaryCache(ids)` | 严格版本命中（`row.model === provider.model`）才返回，供球队页与预热任务共用 |
| `lib/translate.ts` `summaryId(text)` | `"sum:" + sha1(text)`，沿用旧缓存主键 |
| `ZHIPU_PROMPT_VERSION` | `a2 → b1`：摘要缓存跨版本失效，旧混引擎摘要一次性淘汰 |
| `PROMPT_VERSION`（B 站） | `p5 → p6`：B 站摘要也换新 prompt（含术语表注入） |
| `SUMMARY_BATCH_TIMEOUT_MS` | `20_000ms`（整批一次请求，实测 3 段 8–13s；超时即整批降级） |
| `SUMMARY_BATCH_MAX_ITEMS` | `6`（单次最多 6 段，摘要正常 3 段） |
| `lib/summaryContext.ts` `buildTeamSummaryContext(payload)` | 从 `teams?id=` payload 提取 `teamEn/teamZh/leagueEn/leagueZh/opponentEn/opponentZh`；对手优先 `overview.nextMatch/lastMatch.opponent` |
| `lib/summaryEntityCheck.ts` `checkSummaryEntities(en, zh, context?)` | ①上下文实体英文出现→译文必须含对应中文 ②命中术语表的高价值专名必须在译文出现 ③原文比分必须保留 |

### 2.3 为什么这样设计

- **整批一次请求**：同一次 completion 内模型能看见 3 段全文，译名统一成为可实现的硬约束（prompt 第 2 条），从结构上消除「逐段各自翻译」的根因。
- **上下文 + 术语表双保险**：球队/对手/联赛译名由 `zhNames` 词典给出并注入 prompt；命中术语表（含球员）优先于模型自由发挥。
- **B 站也注入 glossary**：B 站无球员词典，是自由音译错误的主因；本次把同一份 glossary 以 system prompt 追加块注入（`INDEX_SUMMARY_PROMPT + glossaryBlock`），并保留逐段调用（B 站不适合整批 JSON，但可以拿到同一份术语表）。
- **严格版本缓存**：`isSummaryUsable` 只认 `row.model === provider.model`；版本 bump 即旧摘要失效重译，避免「新旧混引擎长期共存」。
- **实体一致性兜底**：不只看「像不像中文」，而是对照 payload 检查球队/球员译名是否张冠李戴；不过则保留英文，把坏译文挡在缓存之外。

## 3. 方案 D：词表扩充 + 旧摘要重译

### 3.1 词表扩充（`lib/footballGlossary.ts`）

59 → **107 条**（+48，无删除；匹配算法 `wordPattern`/`FORM_GUARDS` 零改动）：

- 俱乐部 +34：Arsenal/Man City/Man United/Liverpool/Tottenham/Chelsea/Everton/Bournemouth/Leeds/Aston Villa/Newcastle/West Ham/Crystal Palace/Brighton/Wolves/Fulham/Brentford/Nottingham Forest/Barcelona/Atletico/Bayern/Juventus/Inter/AC Milan/Napoli/PSG/Ajax/Benfica/Porto/Celtic/Rangers/Flamengo/Boca/River（Real Madrid/Dortmund/Sporting CP 原已存在）。
- 球员 +14：Jobe Bellingham、Foden、Salah、Van Dijk、Kane、Mbappé、Vinicius、Rodri、Palmer、Isak、Bruno Fernandes、Rice、Lautaro、Rashford（Haaland/Gyökeres/Madueke/Cherki/Bellingham/Ødegaard/Saka 沿用并补全名 aliases）。
- 昵称别名：Spurs/Gunners/Man City/Man Utd/Barca/Barça/Juve/Forest 等；无变音符写法（Gyokeres/Mbappe/Odegaard/Martinez）全部可命中。

### 3.2 旧摘要重译工具（`scripts/retranslate-summaries.mjs`）

- 默认 `--dry-run` 只读统计：按 model 分组列出 `news_zh` 中 `id LIKE 'sum:%'` 的行、当前版本行数、非当前版本候选数；
- `--apply`（需先 `--limit N` 试跑）：动态 import 真 `lib/translate.ts`，**不传 context、只靠 glossary** 按 `SUMMARY_BATCH_MAX_ITEMS=6` 分块重译，写库由 `translateSummaries` 内部按真实引擎落 model；
- 安全边界：目标 DB 必须位于仓库 `.data/` 下，否则 exit 2；`TRANSLATE_STUB=1` 或无 provider 时拒绝 apply；自动加载 `.env.local`。

本地快照实测：摘要行 575 条，当前版本（#b1）2 条 = 冒烟测试结果，非当前版本 573 条（#a2 208 / Index#p3 175 / #p5 126 / #p4 61 / #a1 3）。全量重译约 96 批 ≈ 13 分钟，未在本轮耗时执行；生产上线后由「版本 bump 失效 + 预热 + 访问懒补译」逐步覆盖（热门球队由 B 预热优先处理）。

### 3.3 摘要实体一致性校验（`lib/summaryEntityCheck.ts`）

对照 payload 实体检查：①上下文球队/对手/联赛英文出现 → 译文必须含对应中文；②命中的高价值术语（首字母大写+含中文）必须出现在译文；③原文比分 `X-Y` 必须保留。不合格：智谱结果先带 issues 修订一次，仍不合格整批降级 B 站；B 站结果仍不合格 → 保留英文、不写缓存（宁缺毋滥）。

## 4. 方案 B：预热任务

### 4.1 `lib/hotTeams.ts`（新建）

```ts
export const HOT_TEAM_IDS: number[]; // 12 队：8456 Man City、9825 Arsenal、8633 Real Madrid、8636 Inter、
// 9823 Bayern、9885 Juventus、8586 Tottenham、10260 Man Utd、8650 Liverpool、8455 Chelsea、10261 Newcastle、8634 Barcelona
export async function prewarmTeamSummaries(opts?: {
  budgetMs?: number; teamIds?: number[]; concurrency?: number;
}): Promise<PrewarmStats>;
```

- 流程：按热门球队顺序（worker 池，默认 concurrency=3、budgetMs=12000）→ 签名请求 `teams?id=` → `overview.newsSummary.items`（≤3 段）→ `readSummaryCache` 找 missing → 仅 missing 调 `translateSummaries(missing, buildTeamSummaryContext(payload), {timeoutMs: 动态 1–8s})`；
- `FM_PREWARM=0` 关闭；任何异常只 `failed++`，**永不 throw**；`wrote` 通过翻译后复读缓存计数。

### 4.2 cron 集成（`app/api/news/prefetch/route.ts`，+11 行）

现有 `*/20` prefetch 逻辑之后执行（总耗时 >80s 则跳过），返回 JSON 新增 `prewarm` 字段，其余原字段/鉴权/扫描逻辑不变。预算：cron 100s > route 80s 门槛 + prewarm 12s + 余量。

## 5. 单测（新增）

`scripts/test-summary-batch.mjs`（`node --experimental-strip-types`，7 用例）：

1. 智谱成功：3 段一次请求、严格 JSON、写缓存 `zhipu:glm-4-flash-250414#b1`；
2. 请求体确实携带球队上下文与命中术语表，user 是整段 JSON 数组；
3. 整批 JSON 解析失败 → **整批**降级 B 站，且 B 站 system 注入同一份术语表；
4. 智谱实体错译 → 带 issues 修订一次，第二次合格才写缓存；
5. B 站兜底仍存在**硬伤**（上下文球队/对手/联赛张冠李戴、比分丢失，`severe`）→ 不写缓存、返回空 Map（保留英文）；仅术语专名漏译时记录 warn 并接受可读译文（避免因 B 站能力所限让用户长期看英文）；B 站结果同样跑 `inspectTranslation`（只记 warn，不作为拒绝依据）；
6. 版本 bump：旧 `#a2` 缓存不再命中，触发重译并覆盖；
7. 当前版本全命中 → 0 次上游请求。

## 6. 已知限制

- `isSummaryUsable` 的版本号是「全站级」失效：bump 后所有摘要（包括本来质量尚可的）都会在下次访问/预热时重译一次；整批请求量 = 每队 1 次 completion（约 2s），预热按热门球队列表分摊。
- B 站兜底仍是逐段调用（B 站不支持可靠的整批 JSON），但共享同一份上下文/术语表；若 B 站结果实体不一致会保留英文（可能短期内仍有英文）。
- `wordPattern` 仍是大小写不敏感正则：小写普通词（如 "city council"）可能误命中俱乐部词条，本次未改匹配算法（数据扩充优先，避免回归）。
- 首访英文的「缓存窗口」问题不在本任务范围（A+B 上线后窗口被压缩到「摘要刚更新且未轮到预热」的窄区间）。

## 7. 回滚

- 代码回滚：`git revert <round-41 commit>` 后 `bash scripts/deploy.sh --local-build`。
- 数据侧：本次不删除旧缓存，`news_zh` 表结构不变；版本 bump 只是让旧行不再被复用（旧行保留，可人工查证）。
- 紧急降级：`FM_PREWARM=0` 关闭预热；`TRANSLATE_STUB=1` 走 stub（仅测试）。

## 8. 部署与验收记录

（构建后回填：本地 BUILD_ID、commit、本地 38/38、远端 BUILD_ID、线上 38/38、生产 DOM/接口证据。）
