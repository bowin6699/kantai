# Round 23 收尾：4 项线上细节修复

## 0. 背景与约束

上一轮（`752e324`，`BUILD_ID=3ViLC_3DQP5Y279szA7H6`）交付后，用户实测发现 4 处残留问题。本轮按用户要求：

- **恰好 1 批 4 个子代理**并行（`fix-fav-button` / `fix-leagues-map` / `fix-news-title` / `fix-glossary`），4 个全部成功；
- 共享样式只由主代理收口（本轮主代理改了 `app/globals.css` 的层叠层级、`app/api/fm/[...path]/route.ts` 的新闻出口）；
- 不改三栏/子页面骨架、不动队徽原色、保持「冷雾钛白 + 巴萨蓝红金」与独立 `scale` 悬停；
- 未提交任何密钥（`.env.local` 600 权限，仓库零密钥片段）。

### 为什么恰好 4 个：上一轮 8 个子代理全部失败的根因

- 8 个子会话（00:31:58 创建）全部在 00:32:45–00:33:04 间以 `turn/end reason=error` 结束，错误码 `RATE_LIMIT`，只跑 1–6 步；
- 两种 429：`bili_throttle_hold`（网关对 opencode.ai 连续限流、指数退避、期间零出网）与 `workspace concurrency limit (current limit: 20)`；
- 本机 `maxActiveSubagents` 默认 8（`maxDepth` 默认 1，满额直接拒绝、不排队），因此第 9 个子代理被拒；
- 结论：瓶颈在上游 workspace 并发 + 网关限流，把本机上限调大没用；**单批 4 个是最稳档位**（历史 5 并发可行但接近上限，3 并发必然成功）。

## 1. 收藏页空状态按钮黑字 → 纯白

- 根因：`app/globals.css` 的 `a { color: inherit; text-decoration: none }` 是**未分层**声明。Tailwind v4 的 `text-white` 在 `@layer utilities` 里，按 CSS Cascade Layers 规则，未分层普通声明优先于所有层 → `text-white` 静默失效，按钮文字继承 `--fm-ink`（浅色 `rgb(28,33,46)` 压在蓝底上）。
- 修法：
  1. `app/favourites/page.tsx` 的按钮改为 `style={{ background: "var(--blue)", color: "#FFFFFF" }}`，任何态（含 hover/focus/dark）都是纯白；
  2. 主代理收口：把 `a { … }` 整条规则包进 `@layer base { … }`，从根上修掉「未分层规则压过 utilities」这一类问题（当前无 `<Link className="text-*">` 使用者，行为不变）。
- 生产实测（`/favourites` 空状态，去掉 `.dark` 后的浅色态）：`color rgb(255,255,255)`、`background rgb(95,146,232)`；截图 `docs/round-23/fix/prod-fav-empty-button.png`。

## 2. /all-leagues 跨国错译（阿尔巴尼亚 / 阿根廷）

- 根因：`lib/zhNames.generated.json` 的 AI 生成词条把 `"Superiore Qualification"` 译成「意大利足球甲级联赛资格赛」、`"Primera B Nacional Qualification"` 译成「巴拿马乙级联赛资格赛」；`leagueFor()` 先精确命中 `GEN_LEAGUE`，早于「Qualification → 资格赛」的后缀规则，于是串国。
- 修法：
  - 新建 `lib/leagueNameById.ts`：`LEAGUE_NAME_BY_ID` 精确表（`COUNTRYCODE:leagueId` 键，阿尔巴尼亚 3 条 + 阿根廷 10 条）+ `zhLeagueById(name, lang, ccode, id)`（英文直返 → 精确表 → 回落 `zhLeague`）；
  - `app/all-leagues/page.tsx` 4 处展示/搜索调用改走 `zhLeagueById`；
  - `lib/zhNames.ts` 追加 ALB/ARG 两条国家级词条兜底。
- 生产实测（展开两分组后读取）：
  - 阿尔巴尼亚：`阿尔巴尼亚超级联赛`、`阿尔巴尼亚超级联赛资格赛`、`阿尔巴尼亚超级杯`；
  - 阿根廷：`阿甲`、`阿根廷全国乙级联赛`、`大都会乙级联赛&联邦A锦标赛`、`阿根廷杯`、`阿根廷超级杯`、`阿根廷职业联赛杯`、`阿根廷全国乙级联赛资格赛`、`阿根廷国际超级杯`、`夏季锦标赛`、`冠军杯` —— 13 条全部属于本国、无「意大利/巴拿马」串国。

## 3. 新闻列表标题与 /article H1 统一（+ 补回被吞掉的 vs）

- 根因：列表标题走 `translateTitles()`，缓存 `news_zh`（主键 fotmob 新闻 id）；详情 H1 走 `translateArticle()`，缓存 `articles`（主键 `sha1(url)`）。两套译文、两套缓存键 → 必然不一致。列表链接本来就带 `t=<卡片标题>`，但详情页只把 `t` 当兜底，正常情况下不生效。
- `vs` 丢失根因：智谱逐标题翻译会吞 `vs.`；随后 `lib/translateGuard.ts` 的 `squeezeCjkSpaces` 把「布鲁日 利物浦」粘连成「布鲁日利物浦」（中文去空格本身合理，不能删）。
- 修法：
  - H1 优先级改为 **`t`（列表卡片标题，逐字相等）→ `articles.title_zh` → `title_en` → 兜底**；`rememberListTitle()` 把列表标题回写 `articles.title_zh`（COALESCE，不动正文），二次访问/无参访问也一致；
  - `lib/article.ts:674` 新增 `restoreMissingVs(title, pageUrl?)`：仅当标题含中文、无 `vs/对阵/对垒/迎战/遭遇/交手/碰面`、URL slug 含 `-vs-` 时，用 5866 条队名白名单从 slug 两侧取中文队名插回 ` vs `，无法确定时原样返回；
  - 新增 `app/api/news/title-fix/route.ts`（POST、≤60 条、纯计算、`no-store`），`/news` 渲染前批量修复；
  - 主代理补：`app/api/fm/[...path]/route.ts` 的 `shapeNews()` 在 `localizeNews()` 之后统一 `restoreMissingVs`，让首页新闻栏也走同一出口；
  - 抽检发现另一类标题缺陷：比分型标题会丢掉开头队名（`Como 1-0 AEK Athens: …` → 「1-0击败雅典AEK：…」）。新增 `restoreLeadingTeam(titleEn, titleZh)`（`lib/translateGuard.ts`），只在「译文以比分开头 + 英文开头队名能确定中文」时补回主队，接入 `translateTitles()` 的缓存/新译两条路径与 `shapeNews()`；修复后该条为「科莫1-0雅典：米拉绝杀救主避免达库尼亚罚丢点球」。
- 生产实测（`/news` 与点进去的 H1）：
  - 列表：`葡萄牙体育 vs 曼联` 类标题 3 条带 `vs`；
  - `H1 === 列表标题`：`Sporting CP 对阵曼联：前瞻、预测、看点` → 详情 H1 逐字相同（改前：「SportingCP 对阵红魔预测：波切蒂诺渴望忘记噩梦首秀」）；
  - 第二条 `沙巴 vs 巴塞罗那：前瞻、预测、看点` → H1 逐字相同（改前：「萨巴对阵巴塞罗那预测：蓝衣军渴望大胜即便缺少球星」）；
  - 详情页「← 返回新闻」存在、封面图与正文图正常（`/api/img` 代理）；
  - 线上 83 条中文标题批量校验：恰好修 2 条、0 误报。

## 4. 术语库补漏 + 译文一致性加固（含缓存刷新）

- 新增词条（只注入原文命中的，避免串台）：`Sporting CP/Sporting → 葡萄牙体育`（带负向守卫，排除 sporting director / Sporting Kansas City）、`Opta → Opta`（禁「欧宝体育/奥塔/奥普塔」）、`Andoni Iraola/Iraola → 安东尼·伊拉奥拉`、`Villarreal → 比利亚雷亚尔`、`Blaugrana → 红蓝军团`（禁「蓝衣军」）、`Lamine Yamal → 拉明·亚马尔`。
- 时间短语：`on the hour mark → 第60分钟`、`on the stroke of half-time → 半场结束前`、`in the dying minutes → 最后阶段/终场前`。
- 一致性：`lib/translateGuard.ts` 新增 `CONSISTENCY_RULES` 与 `checkTranslationConsistency()`（接入 `inspectTranslation()`，不通过会把 reasons 回灌重译），prompt 加「同篇译名 100% 统一」硬规则；prompt 版本 `ZHIPU_PROMPT_VERSION a1→a2`、`PROMPT_VERSION p4→p5`。
- 工具：`scripts/check-translation-quality.mjs`（只读质检，`--limit/--live/--input/--json`，exit 0/1/2）；`scripts/retranslate-recent.sh` 支持 `KEY=` 单篇、`CHUNK=4`、`curl -m 600`。
- 基线（修复前）：本地最近 30 篇 PASS 24 / FAIL 6；线上 `--live --limit=15` PASS 12 / FAIL 3（`Sporting CP` 未译、`Boro→博尔顿`、`Como` 缺失）。

## 5. 构建 / 部署 / 门禁

- 本地构建：`rm -rf .next && NODE_OPTIONS=--max-old-space-size=3000 ./node_modules/.bin/next build` → `build_exit=0`，`BUILD_ID=YDlHYxmHZ4g2LKuBpl-jK`（服务器不再自建，避免 1.3GB 峰值 OOM）。
- 代码提交：`7911111 fix(round-23): 收藏页空状态按钮白字、全部联赛跨国错译、新闻列表与详情H1统一（含vs补全）、术语库与译文一致性加固`；抽检后追加 `e663664 fix(i18n): 比分型标题补回被吞掉的开头队名（Como 1-0 AEK Athens → 科莫1-0…），词条补 Como`。
- 构建产物：`7911111` → `BUILD_ID=YDlHYxmHZ4g2LKuBpl-jK`；`e663664` → `BUILD_ID=u78nfzJtw68WFpbxy448k`。
- 部署：`bash scripts/deploy.sh --local-build` → push 源码 + rsync `.next` + 清 `of_html` + pm2 restart，远端 `BUILD_ID` 一致。
- 门禁：本地 **38/38（95.7s）**、生产 **38/38（70.9s）**（`7911111` 构建）；`e663664` 仅改标题后处理与词典，复跑生产关键页面 200、`/news` 标题校验通过。

## 6. 部署后的缓存刷新（重译批次）与质检结果

- 服务器执行 `LIMIT=20 bash scripts/retranslate-recent.sh`（本机专用 `/api/news/retranslate`，逐篇 `translateArticle` + 350ms 间隔、`CHUNK=4`）：
  - `scanned 20 / retranslated 12 / failed 0`；`provider` 分布 **zhipu 14 / index 6**；残留问题标题 **0**；
  - 对照示例：
    - `Sporting CP vs. Man Utd Predictions…` → 「Sporting CP 对阵曼联：前瞻、预测、看点」→ **「葡萄牙体育对阵曼联预测：波切蒂诺力图忘却噩梦首秀」**；
    - `Sabah vs. Barcelona…La Blaugrana…` → 「萨巴对阵巴塞罗那预测：蓝衣军…」→ **「沙巴对阵红蓝军团预测：无球星加持仍有望大胜」**；
    - `Club Brugge vs. Liverpool…` → 「布鲁日 vs 利物浦预测：红军…」→「布鲁日对阵利物浦预测：红军力求延续曼联大胜势头」；
    - `Real Madrid 5-1 PSV…` → 旧「…领衔迅猛欧冠回归」→ 新「…领衔欧冠强势回归」。
- 同时按关键词清理 `news_zh` 历史脏标题（`Sporting CP`/`奥普塔`/`拉米内`/`安托尼`/`蓝衣军`/`体育葡萄牙`/`Boro→博尔顿`）共 **54 条**，并强制刷新 `worldnews?lang=zh` → 列表标题变为「葡萄牙体育 vs 曼联：前瞻、预测、看点」等（0 条残留）。
- 质检脚本 `scripts/check-translation-quality.mjs --live`：升级前 **PASS 12 / FAIL 3**（15 条），清理+重译后 **PASS 15/15**、再抽 **16/16**（0 FAIL）。
  - 另修脚本自身：`loadGuardRules()` 原先把 `translateGuard.ts` 原样拷到临时目录导入，新增 `import { zhTeam }` 后会缺依赖；改为剥离顶层 `import`（质检只跑纯规则函数）。


## 7. 已知限制

1. 「列表标题 = 详情 H1」意味着详情页不再展示整篇译文的详细标题（`rememberListTitle` 会回写 `articles.title_zh`）。这是用户要求的一致性代价；若以后想保留详细标题，可加 `title_full_zh` 列。
2. 列表标题来自 `news_zh` 缓存（主键 fotmob 新闻 id），术语库升级后**存量缓存**要等自然过期或按关键词清理才会用新词；本轮已做关键词清理。
3. `Sporting CP` 这类品牌缩写：最新 20 篇正文已重译为「葡萄牙体育」；更早的文章正文只有被再次翻译/访问时才会更新（本轮只刷最新 20 篇 + 按关键词清缓存，不做全库重译，避免长时间占用智谱额度）。
4. 首页新闻栏与 `/news` 现在共用 BFF 出口的 `restoreMissingVs`，但两者缓存 TTL 不同，极端情况下同一条新闻在极短时间内可能一处已修、一处未修（秒级，自愈）。
