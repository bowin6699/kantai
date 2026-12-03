# Round 42：中文译文专名（Pro Ref / PGMOL）被误清洗修复

## 1. 问题

Round 41 上线后已知限制：球队每日摘要里出现「曼城已正式向 投诉」这类缺词 ——
英文原文 `City have formally complained to Pro Ref demanding explanations ...`
中的机构专名 **Pro Ref** 在译后清洗阶段被整段删除。

线上实证（生产 `news_zh`，id `sum:d35c6ef0911360a3553d2b082cde94ddfee7e52d`）：

- title_en：`City have formally complained to Pro Ref demanding explanations for several controversial VAR decisions ...`
- title_zh（修复前）：`曼城已正式向 投诉，要求对方就与阿森纳2-2战平期间几个争议性的VAR判罚进行解释 ...`

## 2. 根因

`lib/translateGuard.ts` 的 `stripGluedLatin()`（L296-309）会删除「紧贴汉字的拉丁串」：

```ts
([\u3400-\u9fff])([A-Za-z][A-Za-z'’-]{0,20})   // 汉字 + 拉丁
([A-Za-z][A-Za-z'’-]{0,20})([\u3400-\u9fff])   // 拉丁 + 汉字
```

只跳过 `LATIN_ALLOWLIST` 里的单 token。自然中文不带空格，于是：

- `向Pro Ref投诉` → 先删 `Pro`（"向Pro" 命中）→ `向 Ref投诉` → 再删 `Ref`（"Ref投" 命中）→ `向 投诉`
- `机构PGMOL对此` → `机构对此`

`lib/translate.ts` 的 `cleanBodyResidue()` → `stripResidualLatin()`（L460-480）存在同类规则（标题/摘要 `cleanZh()` 与文章正文共用该链）。

## 3. 修复

### 3.1 专名白名单 + 占位符保护（`lib/translateGuard.ts`）

- `export const PROPER_NOUN_ALLOWLIST`：首批 `["PGMOL", "Pro Ref"]`（裁判机构简称）。
- `protectProperNouns(text)`：清洗前把命中的专名整体替换为私有区占位符 `\uE000{下标}\uE001`；
  `restoreProperNouns(text)`：清洗后再还原。
- 匹配规则：拉丁词边界（`(?<![A-Za-zÀ-ÿ0-9])…(?![A-Za-zÀ-ÿ0-9])`）、大小写精确、
  多词条目词间 `\s+`（兼容多空格）、长条目优先。
- 接入点：`postCleanZh()`（L328 protect / L337 restore）与
  `lib/translate.ts cleanBodyResidue()`（L494 / L508），覆盖摘要、标题、文章正文、
  缓存读路径与文章页二次兜底。
- 原文已含 `\uE000/\uE001` 时 fail-safe：跳过保护，且调用方**只在 protect 真正生效时**
  才 restore（避免把原文里形似占位符的 `\uE0000\uE001` 误还原成白名单词条）。

### 3.2 新增词条的扩展方式

只需往 `PROPER_NOUN_ALLOWLIST` 追加字符串：

- 添加前确认仓库/上游文本语境里该词确实应保留拉丁写法（裁判机构、品牌简称等）；
- 不要加入大小写不固定的普通英文词（继续走 `LATIN_ALLOWLIST`）；
- 加完即生效，无需改匹配函数/接入点；建议同步补一条 `scripts/test-proper-nouns.mjs` 断言。

### 3.3 不误放行的四道保险

1. 大小写精确（`pro ref` / `PGMOL` 小写形态不保护）；
2. 拉丁词边界（`PGMOLX`、`Pro Refs`、`Pro Reference` 不命中）；
3. 多词条目按完整短语整体匹配，不逐 token 放行；
4. 白名单是最小人工硬编码集（本轮仅 2 条，遵循「宁少勿多」；评估过 PFA，
   仓库无赛事语境证据，未添加）。

## 4. 单测

`scripts/test-proper-nouns.mjs`（`node --experimental-strip-types`，10 个用例）：

- 保留：`向Pro Ref投诉` / `向Pro Ref 投诉` / `向 Pro Ref投诉` / `机构PGMOL对此` / `PGMOL和Pro Ref`；
- 仍清洗：`机构XYZ对此`→`机构对此`、`德布劳yne回归`→`德布劳内回归`、`博德/Glimt`→`博德闪耀`；
- `postCleanZh` 幂等；`VAR`/`xG` 既有白名单行为不变；
- 占位符边界：孤立 `\uE000/\uE001` 不崩、顺序不变；`\uE0000\uE001` 等形似占位符
  不被还原成 `PGMOL`/`Pro Ref`；PUA 与真实专名混排不注入词条、幂等。

回归：`test-summary-batch`(8) / `test-glossary`(8) / `test-hot-teams`(10) /
`test-fm-cached`(16) 等全部既有测试通过；`npx tsc --noEmit` 0 错；改动文件 eslint 0 error。

## 5. 对抗式 Review

构建前由独立只读 Review 子 Agent 审完整 diff：结论 **ALLOW BUILD**，无阻塞缺陷；
白名单未发现过宽放行或绕过路径；未触碰安全红线（layout/globals/首页/Nginx/DB 表结构/
HLS/防爬虫/环境变量）。Review 提出的 P2-1（PUA 形似占位符被误还原）已在构建前修复并补测；
P3 级建议（方括号专名口径、possessive 残迹等）记录为后续跟进项。

## 6. 部署与验收记录

（构建/部署后回填）

## 6. 部署与验收记录

### 6.1 构建与部署

| 项目 | 值 |
|---|---|
| 构建 | `NODE_OPTIONS=--max-old-space-size=3000 next build`，exit 0 |
| BUILD_ID | `hHCInam46s3kEcED04rga` |
| 本地门禁 | 38/38 PASS（143.6s） |
| commit | `a467406`（4 文件：2 lib + 1 脚本 + 1 文档） |
| 部署 | `DEPLOY_KEY=… DEPLOY_HOST=root@<prod-server-ip> bash scripts/deploy.sh --local-build`，push `e9e6821..a467406`，远端 BUILD_ID 一致，pm2 online |
| 生产门禁 | 38/38 PASS（147.3s） |

### 6.2 线上问题行重译验证

线上被误清洗的摘要（Round 41 旧构建写入）：

- id：`sum:d35c6ef0911360a3553d2b082cde94ddfee7e52d`
- en：`City have formally complained to Pro Ref demanding explanations for several controversial VAR decisions …`
- zh（修复前）：`曼城已正式向 投诉，要求对方就与阿森纳2-2战平期间几个争议性的VAR判罚进行解释 …`

处理方式（定向刷新，不 bump 版本、不批量重译）：

1. 该 id 与当前线上 payload 中同主题摘要（`sum:31b5776f…`，旧构建写入）分别备份到
   服务器 `/tmp/r42-proref-row-backup.json` 与 `/tmp/r42-backup-sum_31b5776f….json` 后删除；
2. 访问 `/teams/8456/overview?cb=…` 触发渲染，`after()` 后台重译写库；
3. 重译后行内容（生产库实测）：`… 俱乐部已向Pro Ref正式投诉要求解释。`
   model=`zhipu:glm-4-flash-250414#b1`；
4. 生产库复查：`model LIKE '…b1' AND title_en LIKE '%Pro Ref%' AND title_zh NOT LIKE '%Pro Ref%'`
   命中 **0** 行；`title_zh LIKE '%向 投诉%'` 命中 **0** 行。

### 6.3 生产 DOM 实测（真实 Chrome，390×844）

`https://kantai.bwin369.fun/teams/8456/overview`：

- 摘要区可见文本：`曼城在酋长球场与阿森纳战成2-2平，……俱乐部已向Pro Ref正式投诉要求解释。` → 含 **Pro Ref**；
- 无「向 投诉」缺词；页面水合 3.6s；`scrollWidth=390 / innerWidth=390` 零横向溢出；0 console error；
- 截图：`/tmp/r42-dom-proof.png`（本机临时目录）。

### 6.4 部署后清洗函数直测（生产构建源码）

在生产源码目录用 Node 直接执行 `postCleanZh`（`/tmp/r42-clean.mjs`）：

```
"曼城已正式向Pro Ref投诉，要求解释五个争议判罚。" -> 原样保留 Pro Ref
"向Pro Ref 投诉" -> 原样保留
"机构PGMOL对此回应。" -> 原样保留 PGMOL
"机构XYZ对此回应。" -> "机构对此回应。"   # 噪声仍被正常清洗
```

### 6.5 已知限制 / 后续建议

- 修复只影响**新产生**的译文；旧构建写入的缓存行不会自动重译。本次已定向刷新受影响的
  线上行（b1 摘要中 en 含 Pro Ref 的行已全部修复）。如后续发现其他旧缓存缺词，可对目标行
  做同样的「备份→删行→访问触发重译」，或另开一轮做摘要缓存批量重译（会带来一次集中 API 消耗）。
- Review 记录的 P3 级建议（方括号专名口径、possessive 残迹、斜杠归一路径）未在本轮处理。
