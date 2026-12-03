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
