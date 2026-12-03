# Round 43 · 集锦负缓存主动轮询（比赛结束后 24h 内每小时重查）

> 状态：**代码已实现，待回填验证记录**（本文档骨架由实现子 Agent 起草，主 Agent 回填本地/生产门禁与验证结果）。
> 关联案件：m00001（Round 43 任务）· 5795543（Newcastle United vs Manchester United，hoofoot 负缓存过了 6h 仍为 false）。

## 1. 背景

`lib/sources/hoofoot.ts` 为每场比赛在 `match_highlights` 表里缓存一条 `payload`（`HighlightResult` JSON）。
当 hoofoot 列表里暂时找不到该场集锦时，写入 **负缓存** `{ matched: false, source: "hoofoot" }`，`fetched_at` 记录本次查询时间。
改动前负缓存固定 TTL = 6h（`TTL_NEGATIVE_MS`）：用户访问比赛页 → `HighlightSection` 在 `after()` 里调 `refreshMatchHighlights()` → 命中未过期缓存则直接返回 false，**只有等 6h 后下一次用户访问才会再查**。

案件 5795543：比赛已结束、hoofoot 当时尚未上传集锦，写入负缓存后 6h 内用户再访问一直是「暂无集锦」，实际集锦在比赛结束后 1～2h 内已上线。需要把「比赛刚结束窗口内」的被动 6h 等待，改成**主动每小时轮询**。

## 2. 目标语义（用户已确认，参数不可改）

1. **窗口**：以「开球 + 2h」为近似结束时间 `endedAt`（沿用既有近似口径），`endedAt` 起 **24h** 为主动轮询窗口。
2. **频率**：窗口内若查询结果 `matched: false`，每隔 **1h** 主动重查一次。
3. **查到即停**：一旦 `matched: true`，该场立即停止轮询（正缓存 TTL 正常生效：近期 45min / 归档 30d）。
4. **超时回被动**：`endedAt` 超过 24h 仍为 false → 停止主动轮询，负缓存 TTL 回 **6h**，恢复原「等用户访问触发重查」的被动模式。
5. **复用**：轮询必须走既有 `refreshMatchHighlights(query)`（同一套 hoofoot 列表抓取 + findMatch + SQLite/内存写回 + 单飞），**不新增**任何抓 hoofoot 的代码。
6. **无状态**：不新增 SQLite 表、不依赖进程内存；候选每轮从 `match_highlights` 行 + `matches` 表派生 → **服务器重启自动恢复**。

## 3. 边界合约

### 3.1 状态存储 = 复用现有缓存行（无新表 / 无内存队列）

每轮轮询完全从数据库派生，不维护任何「待轮询队列」：

| 判定 | 数据来源 |
| --- | --- |
| 是否负缓存 | `match_highlights.payload`（JSON 解析 + `isHighlightResult` 守卫 + `matched === false`） |
| 是否已结束 | `matches.status IN ('FT','AET','Pen','AW')` + `matches.utc_time`（SQL 侧过滤） |
| 近似结束时间 | `parseQueryTimeMs(matches.utc_time)` + `MATCH_END_APPROX_MS`（2h） |
| 是否在 24h 窗口内 | `now - endedAt <= HIGHLIGHT_POLL_WINDOW_MS`（24h） |
| 距上次查询是否满 1h | `now - fetched_at >= HIGHLIGHT_POLL_INTERVAL_MS`（1h） |
| 队名（查询必需） | `matches.home_id/away_id` → `teams.name`（LEFT JOIN，空则跳过） |
| 联赛 | `matches.league_id` → `leagues.name`（可空，仅用于日志/查询） |

结论：**重启/多进程/单进程都能工作**，因为没有任何「已推送」「待处理」标记需要跨重启保留；`fetched_at` 本身就是节流时钟（写缓存时由 `upsertMatchHighlightRow` 更新）。

### 3.2 候选 SQL（`lib/db.ts: listHighlightPollRows`）

```sql
SELECT h.match_id AS match_id, h.payload AS payload, h.fetched_at AS fetched_at,
       m.utc_time AS utc_time, m.status AS status,
       th.name AS home_name, ta.name AS away_name, l.name AS league_name
FROM match_highlights h
JOIN matches m ON CAST(h.match_id AS INTEGER) = m.id
LEFT JOIN teams th ON th.id = m.home_id
LEFT JOIN teams ta ON ta.id = m.away_id
LEFT JOIN leagues l ON l.id = m.league_id
WHERE m.utc_time >= ? AND m.status IN ('FT','AET','Pen','AW')
  AND json_valid(h.payload) AND json_extract(h.payload, '$.matched') = 0
ORDER BY h.fetched_at ASC
LIMIT ?
```

- `match_highlights.match_id` 是 TEXT、`matches.id` 是 INTEGER，必须 `CAST(... AS INTEGER)` 连接。
- `m.utc_time >= floor`：floor = `now - 24h - 2h`（ISO 字符串，与 `utc_time` 的 ISO 格式字典序一致）。
- `ORDER BY fetched_at ASC`：优先处理最久没查过的场次，预算紧张时也不会饿死某一场。
- 只读 helper，DB 异常不在此捕获，由调用方兜底。

### 3.3 纯函数判定（`lib/sources/hoofoot.ts`，单测直接覆盖）

- `negativeTtlMs(kickoffMs: number | null, now: number): number`
  - `kickoffMs == null` 或非有限数 → `TTL_NEGATIVE_MS`（6h）
  - `now < endedAt`（开球+2h，赛前/赛中）→ 6h（**下界**：不提前进入 1h 档）
  - `endedAt <= now <= endedAt + 24h` → `TTL_NEGATIVE_RECENT_MS`（1h）
  - 超过 24h 窗口 → 6h（恢复被动）
  - `cacheTtlMs()` 负分支改为调用它；`selectHighlightPollCandidates` 用同一 `endedAt` 公式，两边窗口判定一致。
- `selectHighlightPollCandidates(rows, now): HighlightPollRow[]` 逐条过滤，保持输入顺序：
  1. `payload` 能 `JSON.parse` 且 `isHighlightResult()` 为 true 且 `matched === false`；
  2. `homeName` / `awayName` trim 后非空；
  3. `parseQueryTimeMs(utcTime)` 得 kickoff（解析失败跳过）；
  4. `endedAt = kickoff + MATCH_END_APPROX_MS`；`now >= endedAt` 且 `now - endedAt <= HIGHLIGHT_POLL_WINDOW_MS`；
  5. `now - fetchedAt >= HIGHLIGHT_POLL_INTERVAL_MS`。

### 3.4 轮询入口（`lib/sources/hoofoot.ts: pollPendingHighlights`）

```ts
export async function pollPendingHighlights(opts?: {
  budgetMs?: number; // 默认 8_000
  limit?: number;    // 默认 40
}): Promise<{ scanned: number; polled: number; matchedNow: number; elapsedMs: number }>
```

- 流程：`listHighlightPollRows(floor, limit)` → `selectHighlightPollCandidates(rows, now)` → **串行 for**（不并发，天然无竞态）→ 预算检查 `Date.now() - started > budgetMs` 即 break → `await refreshMatchHighlights(query)`（`finished: true`）→ `readCachedEntry(matchId)` 读回最新结果统计 `matchedNow`。
- 日志：每场一行 `console.info("[hoofoot-poll] match=... matched=... fetchedAgeMs=... elapsedMs=...")`，供 pm2 日志验证。
- 异常：DB/网络异常全部 catch，返回 `{ scanned: rows?.length ?? 0, polled, matchedNow, elapsedMs }`，**永不 throw**（不能拖垮 cron 里的新闻预热）。
- 不引入任何模块级可变状态；`refreshMatchHighlights` 自身已有 `refreshInflight` 单飞，且 `getListEntries()` 内部 ≥20s 全局外网间隔 + 7min 列表缓存 + 5min fetch revalidate **原样保留、未放宽**。

### 3.5 触发点（现有 `*/20` prefetch cron，改动面最小）

`app/api/news/prefetch/route.ts` 在原有新闻预热 + Round 41-B 队名摘要预热之后追加：

```ts
let highlights: HighlightPollStats | null = null;
if (Date.now() - started <= 80_000) {
  highlights = await pollPendingHighlights({ budgetMs: 8_000, limit: 120 }).catch(() => null);
}
```

- **顺序**：轮询放在 Round 41-B 摘要预热**之前**，避免被较慢的预热（实测 14.2s）挤掉；两者门禁同为 ≤80s，轮询预算更小（8s），改后先跑更稳。
- 本机 crontab 每 20 分钟 127.0.0.1 调一次已有（Round 41 起），**不新增 cron、不改部署脚本**。
- 每次轮询预算 8s，`limit=120`：cron 每 20 分钟一轮 → 稳态覆盖 360 场/小时；生产实测 24h 窗口内候选 **4 场**（见 §6 核实记录），余量充足；仍受 8s 预算截断保护。
- 返回 JSON 增加 `highlights: { scanned, polled, matchedNow, elapsedMs } | null`；**`null` 表示门禁跳过**（新闻段已用掉 ≥80s），`scanned=0` 表示正常执行但无候选，验证时注意区分。

### 3.6 正常 / 异常路径

- **正常**：`matches.status` 终态 + 窗口内负缓存 → 入选 → `refreshMatchHighlights` 查到视频 → 写正缓存 → 下一轮 `matched: true` 被过滤、停止轮询；用户访问直接命中正缓存。
- **24h 内始终 false**：每 1h 重查，写回负缓存并刷新 `fetched_at`；到 `endedAt + 24h` 后 `selectHighlightPollCandidates` 过滤掉、`negativeTtlMs` 自动回 6h。
- **DB 异常**：`listHighlightPollRows` throw → `pollPendingHighlights` catch → 返回 scanned=0，cron 继续。
- **网络/hoofoot 异常**：`refreshMatchHighlights` 内部已 catch 且不写缓存（既有语义），该场保持负缓存、下一轮再试。
- **比赛中**：`status` 未到终态 / `now < endedAt` → 不进候选，`HighlightSection` 的「比赛进行中不查询」逻辑零改动。
- **多进程/重启**：候选来自 DB，无内存队列，重启后下一轮 cron 自动继续。

### 3.7 回滚方式

本次改动集中在 4 个文件 + 1 个测试 + 本文件，**无 schema 变更**：

- 回滚只需还原 `app/api/news/prefetch/route.ts` 里新增的 `pollPendingHighlights` 调用块（删除 import 与 `highlights` 字段），轮询即彻底停用；
- 或还原 `lib/sources/hoofoot.ts` 的 `cacheTtlMs` 负分支为固定 `TTL_NEGATIVE_MS`，恢复原 6h 被动缓存；
- `lib/db.ts` 的只读 helper 与测试脚本可保留（无副作用）。
- 不需要 DB 迁移，回滚后现有缓存行继续可用。

## 4. 单测清单

`scripts/test-highlight-poll.mjs`（`node --experimental-strip-types scripts/test-highlight-poll.mjs`，16 组 / 40 断言，全过）：

`scripts/test-highlight-poll-e2e.mjs`（同样命令，10 组 / 28 断言，全过）：真实 `lib/db.ts` + 真实 `lib/sources/hoofoot.ts` + 真实 SQLite 临时库，只把 hoofoot 列表页网络换成本地 fixture HTML；用**子进程**模拟服务器重启。覆盖：①查到视频即停（A/B 翻 matched:true 后二次轮询 polled=0 且无新外网请求）②3 个候选只发 1 次列表请求 ③24h 窗口边界与负缓存 TTL（24h 整/24h+1ms、开球后 26h 边界）④重启后从 DB 派生候选继续（C 迟到视频在新进程翻 true、D 负缓存刷新 fetched_at、E 超窗口不轮询）⑤列表请求失败不写缓存、`fetched_at` 不变、函数不抛错、F 下一轮仍是候选。

1. ① 正常候选：已结束 3h、上次查询 2h 前、负缓存 → 入选；30min 前 → 不入选；整 1h 边界含、1h−1ms 不含。
2. ② 查到视频立即停止：`matched: true` 不论缓存年龄都不再入选。
3. ③ 24h 到期停轮询：`endedAt` 后 24h 整仍入选、24h+1min 不入选；同一时刻 `negativeTtlMs` 窗口内 1h、窗口后 6h。
4. ④ 重启恢复：同一批 rows 重复调用结果稳定、保序、不丢不重（无内存队列的直接证据）。
5. ⑤ 边界：payload 非法 JSON / 结构不对、队名空/空白、开球时间解析失败、`now < endedAt`、空输入 → 不入选。
6. ⑥ `negativeTtlMs`：null→6h；开球瞬间/开球后 1h（赛中）→6h；到开球+2h 边界 →1h；26h 边界→1h、26h+1ms / 27h→6h。

## 5. 对抗式 Review 结论（`hl-poll-review`，只读）

- **结论：ALLOW BUILD**，无代码级阻塞缺陷。
- 已确认语义正确：26h=2h+24h 边界、`fetched_at` 只在查询完成后写入、matched:true 从候选中移除；轮询只调 `refreshMatchHighlights()`（无第二套抓取/写缓存路径）、无内存队列、`MIN_REQUEST_GAP_MS`/`LIST_CACHE_TTL_MS`/revalidate 均未放宽；红线文件未动（仅 3 个 M + 新测试/文档）。
- 审查提出并已修复的 P1/P2：
  - **P1 容量**：默认 `limit=40` 在极端日可能达不到每小时要求 → 已改为 route 显式 `limit=120`（稳态 360 场/小时）+ 生产候选量实测 4 场；
  - **P1 被预热挤掉**：轮询原在 prewarm 之后、门禁 90s → 已前移到 prewarm 之前、门禁 80s；
  - **P2 TTL 下界**：赛前/赛中也可能拿到 1h → 已补 `now < endedAt → 6h`；
  - **P2 SQL 名额**：正缓存/坏 payload 行会占 limit 名额 → SQL 已加 `json_valid(h.payload) AND json_extract(...,'$.matched')=0`；
  - **P2 覆盖盲区（保留为已知限制）**：经 `/api/highlights`（正午锚点时间）或孤儿/非终态行产生的负缓存不会被轮询；`Ab` 状态不在终态集合内；
  - **P3（保留）**：`polled` 计数在「refresh 未真正写缓存」时也会 +1，验证以 `fetched_at` 是否推进为准；无候选时不打日志，需看响应 JSON。

## 6. 生产候选量核实（只读，2026-12-03 15:47Z）

- SQL：`SELECT COUNT(*) FROM match_highlights h JOIN matches m ON CAST(h.match_id AS INTEGER)=m.id WHERE json_valid(h.payload) AND json_extract(h.payload,'$.matched')=0 AND m.status IN ('FT','AET','Pen','AW') AND m.utc_time >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-26 hours')`
- 结果：**4 场**（24h 窗口内负缓存候选）。全库终态负缓存 11,984 行，但 95% 已超 24h，不进入主动轮询（按需求回被动 6h）。
- 结论：`limit=120` 远超当前候选量；如遇大赛日候选激增，8s 预算会先截断，下一轮（20 分钟后）继续。

## 7. 门禁与上线验证记录

### 7.1 本地（2026-12-03）

| 项目 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | **0 错误** |
| `npx eslint lib/db.ts lib/sources/hoofoot.ts app/api/news/prefetch/route.ts` | **0 error**（仅既有无关 warning） |
| `scripts/test-highlight-poll.mjs` | **16 组 / 40 断言全过** |
| `scripts/test-highlight-poll-e2e.mjs` | **10 组 / 28 断言全过**（真实 SQLite + 子进程模拟重启） |
| 全量既有单测（fm-cached 16 / live-sync 27 / match-ttl 28 / site-match-date 12 / scrape-next-data 21 / summary-batch 8 / glossary 8 / hot-teams 10 / proper-nouns / tg-swipe 87 / fm-snapshot 12 / xmas 32） | **全绿** |
| `NODE_OPTIONS=--max-old-space-size=3000 npx next build` | **exit 0，BUILD_ID=`sgjl5zFBGZZm8clpsYljm`**（`.next` 107M） |
| 本地 38/38 门禁 | **PASS（130.1s）** `ACCEPT_BASE=http://127.0.0.1:3101 QA_SHOT_ENGINE=/tmp/qa-engine/qa-engine node scripts/accept.mjs` |

> 门禁基线同步：B8b 期望 chips 由 7 → 6。已用生产旧构建（Round 42 `hHCInam46s3kEcED04rga`）对同一 `/players/1071179/matches` 只读探针核对，旧构建同样渲染 6 项（全部/德甲/法甲/友谊赛/世界杯/俱乐部友谊赛）→ 上游 `playerData` 数据变化，非页面回归。

### 7.2 部署与生产门禁

- commit：**`99818de`**（7 files, +1234/−3）；GitHub 精简镜像同步至 **`37b12b1`**（`lib/sources/hoofoot.ts` 已含 `pollPendingHighlights`、本文件已在 GitHub main 可见）。
- 部署方式：`bash scripts/release.sh --local-build`（先 GitHub 镜像、再服务器；本地构建产物同步，服务器不构建）。
- 远端 BUILD_ID = **`sgjl5zFBGZZm8clpsYljm`**（与本地一致），hook 检出 `99818de`，pm2 online，首页 200。
- 线上 38/38 门禁：**PASS（139.9s）**（`ACCEPT_BASE=https://kantai.bwin369.fun ... node scripts/accept.mjs`）。

### 7.3 上线验证（4 项，真实证据 2026-12-03 16:04–16:20 北京时间）

- **① 轮询在跑**：手动触发 `curl http://127.0.0.1:3100/api/news/prefetch`，响应
  `highlights: {"scanned":4,"polled":3,"matchedNow":1,"elapsedMs":998}`；
  pm2 日志：
  ```
  [hoofoot-poll] match=5795543 matched=true  fetchedAgeMs=0 elapsedMs=996
  [hoofoot-poll] match=6833996 matched=false fetchedAgeMs=0 elapsedMs=997
  [hoofoot-poll] match=6833997 matched=false fetchedAgeMs=0 elapsedMs=998
  ```
- **② 查到即停**：`5795543` 翻为 `matched:true` 后，再次触发 prefetch → `scanned:3, polled:0`（该场已从候选集消失），且其 `fetched_at` 冻结在 `2026-12-03 08:04:34Z`；同批 `6833996/6833997` 因未满 1h 间隔也不重查。
- **③ 服务器重启不丢**：`pm2 restart onefootball`（restarts 114）后触发 prefetch → 仍返回 `highlights: {scanned:3, polled:0}`（非 null）——候选完全由 `match_highlights + matches` 派生，进程内无队列。重启后首个 20 分钟 cron（16:20:02）继续轮询 `6833998` 并刷新其 `fetched_at`（`08:20:02Z`），日志：
  ```
  [hoofoot-poll] match=6833998 matched=false fetchedAgeMs=1 elapsedMs=40
  ```
  → 重启前后进度未丢、继续执行。
- **④ 案件 5795543**：负缓存（`matched:false`，`2026-12-03T01:12:26Z` 写入）经第一轮主动轮询翻为：
  ```json
  {"matched":true,"title":"Newcastle United vs Manchester United 集锦",
   "pageUrl":"https://hoofoot.net/full-matches/premier-league/newcastle-united-vs-manchester-united-highlights-december-02-2026/",
   "thumbnailUrl":"…png","source":"hoofoot"}
  ```
  线上 `/match/5795543` HTML 出现「比赛集锦」区块；真实 Chrome（1280×900）DOM 探针：`hasSection=true`、文本「比赛集锦 来源：Hoofoot」、`scrollWidth == innerWidth`（截图 `r43-match-highlights.png`）。
- 已知限制（Review 记录，非阻塞）：经 `/api/highlights`（正午锚点）或孤儿/非终态行产生的负缓存不在主动轮询覆盖内；`polled` 计数不区分「是否真正写缓存」，以 `fetched_at` 是否推进为准；无候选时不打日志，需看响应 JSON。

### 7.4 回滚演练

- 回滚方式评估（未在线上实际演练）：删除 `app/api/news/prefetch/route.ts` 的 `pollPendingHighlights` 调用块 → 下一轮 cron 起彻底停用；或还原 `cacheTtlMs` 负分支为固定 6h。无 schema 变更、无需迁移；已写入库的 `matched:true` 缓存继续可用。
