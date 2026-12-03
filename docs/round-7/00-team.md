# Round 7 看板 · 中文覆盖与内容块补齐

目标（对应用户 2026-11-12 的四个要求）：球员名 100% 中文（含冷门/青年队）、新闻标题与内容中文意译、fotmob 内容块补齐、保持线上交付质量。

## 分工与状态

| 线 | 子 Agent | 范围（文件边界） | 状态 |
|---|---|---|---|
| H 球员名 | Agent H | `lib/translit.ts`、`lib/zhPlayers.ts`、`scripts/zh-coverage.mjs`、`docs/round-7/01-names.md` | ✅ 完成，待审校 |
| I 新闻意译 | Agent I | `lib/translate.ts`、`lib/db.ts`(news_zh)、`app/api/fm/[...path]/route.ts`、`scripts/translate-news.mjs`、`docs/round-7/02-news-zh.md` | ✅ 完成；真实翻译待 API Key |
| J 内容块 | Agent J | `components/team/TopRated.tsx`、`TeamInfoPanels.tsx`(教练历史)、`components/match/AboutMatch.tsx`、`docs/round-7/03-blocks.md` | ✅ 完成 |
| D 审校 | 独立审校 Agent | 只读 | 进行中 |
| 主 Agent | — | 接入、中文化补漏、段落翻译、门禁、提交、部署 | 进行中 |

## 交付内容

- **球员名**：词典 1 834 条 + 音译兜底 990 条，库内 2 824 人 **0 空值、0 残留拉丁字母**。日韩球员走词典（孙兴慜、三笘薰…），其余走确定性音译，不联网、不伪造。
- **新闻标题**：代理层对 `worldnews/topnews` 的 `lang=zh` 请求做意译，结果落 `news_zh` 表缓存；无 key 时原文 200，不阻塞。
- **每日摘要**（球队页）：新增 `translateParagraphs`，按段落意译并缓存，与标题共用 provider；无 key 时英文 + 「原文」标注。
- **比赛页数据洞察**：6 种英文模板句改为中文模板（`lib/zhInsights.ts`），未收录的句子直接不显示，避免中文页面冒英文。
- **内容块**：球队页「评分最高」「教练历史」，比赛页「关于比赛」（赛事/开球/球场/场地/容量/裁判/上座/天气/湿度）。

## 已知限制

1. 没有 `DEEPSEEK_API_KEY` / `DASHSCOPE_API_KEY` 时，新闻与每日摘要保持英文（或 `[zh]` 占位，仅 `TRANSLATE_STUB=1` 本地用）。
2. 音译有 5 个已记录的不理想例子（`docs/round-7/01-names.md`），属可读但不够"媒体通行"。
3. 球场名、裁判名保留原文（专名，中文媒体通常也保留）。
4. RSC payload 中会出现英文原始字段，属序列化数据，不影响可见文本。

## 验收

- `env -u NODE_OPTIONS node scripts/zh-coverage.mjs`：0 空值 / 0 拉丁残留。
- `env -u NODE_OPTIONS npx tsc --noEmit`：0 错。
- `env -u NODE_OPTIONS node scripts/accept.mjs`：38/38 通过。
- 页面可见英文抽查：首页/联赛/球队/球员/比赛/新闻列表均无残留英文句子（专名除外）。
## 审校结论（独立审校 Agent，15:12 快照）

初判 **FAIL**，3 个阻塞项 + 7 个 P1，全部已修：

| 问题 | 修法 |
|---|---|
| B1 翻译预算失效（最坏 6.25s） | 每轮请求前检查 deadline；单条超时 = 剩余时间 ÷ 还需轮数（下限 700ms），整批封顶 2.5s |
| B2 并发池返回稀疏数组，单条失败丢整批 | 并发池失败位填 `null` 并过滤，消费端不再遇到空洞 |
| B3 「加载更多」固定拉英文 | `NewsFeed` 增加 `lang` prop，topnews 传 `zh` |
| P1 洞察句显示 playerId | `nameFor` 优先用 `statValue.name`，球员走 `zhPlayer`，缺名才回退 id |
| P1 非拉丁名字音译成空串 | `zhPlayer` 末尾 `translitName(name) \|\| name` |
| P1 stub 优先级、缓存失效、单一 provider | 按用户要求**只保留 Index-Translate**：stub 优先于在线、`isUsable` 只认当前 model、删掉 DeepSeek/DashScope 分支 |
| P1 球队页摘要阻塞 TTFB | `Suspense` 包裹 `NewsSummary`，流式补译 |
| P2 lint purity、脚本 provider 文案、文档过时 | 已修 / 已更新 |

复核：`tsc` 0 错、`eslint` 0 error、门禁 **38/38（72.2s）**、冷翻译 20 条 2.7s、`居莱尔的绝佳机会创造数在赛事中排第2位（12次）`。
