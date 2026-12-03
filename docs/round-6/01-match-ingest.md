# Round 6 · 比赛/事件入库（Agent E）

**结论先说：比赛 + 事件是“便宜”数据，不是 30 GB 的来源。**

实测英超 100 场已结束比赛（2026/2027 赛季）：

| 指标 | 实测 |
|---|---|
| 已结束比赛数 | 100（联赛 47 共 380 场，其中 100 场已完赛） |
| 写入 `matches` | 100 行 |
| 写入 `match_events` | 1 598 行（场均 15.98，最少 10、最多 21） |
| 上游 `matchDetails` 原始 JSON | 31 953 161 B ≈ **31.95 MB**（场均 319 KB） |
| SQLite 文件 | 282 624 B → **434 176 B**，净增 151 552 B |
| 单场数据库成本 | **≈ 1.53 KB / 场**（含事件与索引，按 99 场边际增量） |
| 单行成本 | ≈ **90 B / 行**（1 683 行边际增量） |
| 抓取耗时 | 50.1 s（并发 2 + 每批间隔 100 ms，约 2 场/s） |

按五大联赛每季 5 × 380 = 1 900 场外推：**约 2.9 MB/赛季**，10 个赛季约 **29 MB**。
即使把原始 JSON 全存下来，一个赛季也只有 **~606 MB**（10 年 ~6 GB，约为 30 GB 的 1/5）。
`docs/round-5/05-ingest.md` 里“全量比赛 + 事件（一年）1–3 GB”的旧估算，对本表结构而言
高估了约三个数量级——按本轮的实测行宽，一年五大联赛的事件只有约 3 万行，不是百万级。

## 1. 表结构映射

`db/schema.sql:50-76` 已有两张表，**本轮不需要改 schema**。

### `matches`

| 上游字段 | 列 | 处理 |
|---|---|---|
| `general.matchId`（字符串） | `id` | 转正整数；缺失/非法则整包返回 0 |
| `general.leagueId`，退回 `general.parentLeagueId` | `league_id` | `id()` 守卫 |
| `general.matchTimeUTCDate` → `header.status.utcTime` → `general.matchTimeUTC` | `utc_time` | `Date.parse` 后统一成 `toISOString()`（UTC，带毫秒） |
| `general.homeTeam.id` / `general.awayTeam.id` | `home_id` / `away_id` | 只认正整数 |
| `header.teams[]` 中 `id` 与主客队 id 相同的项的 `score` | `home_score` / `away_score` | **按 id 匹配，不信任数组顺序** |
| `header.status.reason.short`，缺失时按 `cancelled/finished/started` 回退 | `status` | `CANCELLED` / `FT` / `LIVE` / `NS` |
| `general.matchRound`，退回 `general.leagueRoundName` | `round` | 保留上游原样（如 `"1"`） |
| — | `updated_at` | `upsertMatch` 写入 `Date.now()` |

### `match_events`

| 上游事件 | `type` | `player_id` | `detail` | `team_id` |
|---|---|---|---|---|
| `Goal` | `Goal` | `playerId`（退回 `player.id`） | 乌龙 → `"own goal"`；否则 `goalDescription`；否则 `"assist: <name>"` | 按 `isHome` 映射主/客队 id |
| `Card` + `card` 颜色 | `YellowCard` / `RedCard` / `YellowRedCard` | `playerId`（可空 → `0`） | 上游 `card` 原文（`"Yellow"` / `"Red"` …） | 同上 |
| `Substitution` | `Substitution` | **换上球员** `swap[0].id` | `"out: <换下球员名>"`（无下场名则 `"in: <上场名>"`） | 同上 |
| `AddedTime` / `Half` / 其他节次标记 | — | — | 不写入（不是真实事件） | — |
| `minute` | `minute` = `time`，退回 `timeStr`，再退回 `0` | | | |

`match_events` 没有代理键，主键是 `(match_id, minute, type, player_id)`。SQLite 的唯一索引
把 NULL 视为互不相等，所以**纯球队事件（如无球员的替补席红牌）统一写 `player_id = 0`**，
否则每次重跑都会插一条新行。`0` 不会被误认为真实球员：上游 id 均为正整数。

## 2. 幂等策略

1. **行级 upsert**：`lib/db.ts` 的 `upsertMatch` / `upsertEvent` 都是
   `INSERT … ON CONFLICT(...) DO UPDATE SET … COALESCE(excluded.x, old.x)`。
   - `matches` 冲突键 `id`；
   - `match_events` 冲突键 `(match_id, minute, type, player_id)`。
2. **同一 payload 内先去重**：`lib/matchIngest.ts:204-215` 用
   `minute|type|player_id` 的 `Set` 折叠重复事件，再写库。
3. **单场一个事务**：`lib/matchIngest.ts:217-231` 把 1 条 match + N 条 event 包在
   `transaction()` 里（`BEGIN IMMEDIATE`）。中途抛错整场回滚，不会留下“有比赛没事件”的半场数据。
4. **重复调用返回相同计数**：函数返回的是“本 payload 映射出的行数”，不是 SQLite 的
   `changes()`；因此同一场调用两次都返回 `{ matches: 1, events: 14 }`，而表里仍只有一行。

实测幂等：

- smoke 对同一 fixture 连调 3 次，`matches` 仍 2 行、`match_events` 仍 5 行；
- 真实路由先跑 `limit=10`（库中 10 场 / 156 事件），再跑 `limit=100`
  （100 场 / 1 598 事件），最后又跑一次 `limit=10`：响应仍是
  `{"matches":10,"events":156,...}`，`dbSize` 保持 `434176`，表行数仍是 100 / 1 598。

已知取舍：

- 同一位球员在同一分钟、同一类型出现两次（例如 1 分钟内梅开二度）会被主键折叠成一条。
  这是 schema 的自然键限制，发生概率极低；要完全保真需要给 `match_events` 加代理键，本轮不改。
- `COALESCE(excluded.x, old.x)` 意味着上游某字段变成 `NULL` 时**不会清空**本地旧值。
  对比赛/事件这是期望行为（补数据而不是抹数据），但比分从有到无的场景不会反映。

## 3. 代码与入口

### `lib/matchIngest.ts`（新建，232 行）

```ts
export function ingestMatchDetails(data: unknown): { matches: number; events: number }
```

- 纯同步；只依赖 `lib/db.ts` 的 `transaction` / `upsertMatch` / `upsertEvent`。
- 全部用类型守卫（`rec` / `str` / `int` / `id` / `arr` / `isoUtc` / `truthy`）+ 可选链，
  无 `any`、无 `as any`。
- 没有可用 `general.matchId`、或 payload 不是对象时返回 `{ matches: 0, events: 0 }`，不抛错。
- 事件字段缺失（没有 `time`、没有 `swap`、没有 `card`）都不会中断整场，只是该字段为 `null`/`0`。

### `app/api/db/backfill/route.ts`（新建，198 行）

```
GET /api/db/backfill?league=47&season=2026/2027&limit=20
→ { matches, events, bytes, elapsedMs, dbSize }
```

- `NODE_ENV === "production"` 直接 404；`runtime = "nodejs"`、`dynamic = "force-dynamic"`。
- `league` 必填正整数；`limit` 默认 20，夹在 1–100；`season` 可选。
- 先拉 `data/leagues?id=47&season=…`，兼容 `fixtures.allMatches`（2026 现行）与
  `matches.allMatches`（旧响应），只保留 `status.finished === true && status.cancelled !== true`。
- 按 `status.utcTime` 升序，取前 `limit` 场，**并发 2**（≤3），每批之间 `sleep(100)`。
- 每场用原生 `fetch(..., { cache: "no-store" })` 取 `data/matchDetails?matchId=…`，
  `bytes` 取 `arrayBuffer().byteLength`（真实下载字节，不是重新序列化后的长度）。
- 单场失败只 `console.warn` 并跳过，不拖垮整批。
- `dbSize`：先尽力 `PRAGMA wal_checkpoint(TRUNCATE)`，再 `statSync(getDbPath()).size`。

### `scripts/match-ingest-smoke.mjs`（新建）

```bash
env -u NODE_OPTIONS node scripts/match-ingest-smoke.mjs
# match db: /var/folders/.../onefootball.db
# stats: {"teams":0,"players":0,"leagues":0,"matches":2,"events":5}
# MATCH_INGEST_OK
```

Node 24 的 type stripping 不会改写 import 说明符，而 `lib/matchIngest.ts` 里写的是
`from "./db"`（无扩展名，由 bundler 解析）。脚本因此把 **真实的** `lib/db.ts` 和
`lib/matchIngest.ts` 复制到临时目录的 `.mts` 文件，只把临时副本里的
`from "./db"` 替换成 `from "./db.mts"`，再 `import()`；被测逻辑本身零改动。
临时库通过 `ONEFOOTBALL_DB` 指向 `/tmp`，不会污染 `.data/onefootball.db`。

fixture 覆盖：进球 + 助攻、黄牌、换人（含 `swap`）、乌龙、无球员的红牌、
`AddedTime`/`Half` 跳过、`header.teams` 倒序仍按 id 取比分、未开赛比赛回退 `NS`、
8 种坏 payload（null/undefined/字符串/数组/空对象/无 general/非法 id/0）全部返回 0；
并断言 `player_id = 0` 的球队事件重跑不重复。

## 4. 实测方法与原始数字

环境：macOS，Node **v24.22.2**，dev server `http://localhost:3000`（未重启），
联赛 **47（英超）**，赛季 **2026/2027**，只取已结束比赛。全部命令带
`env -u NODE_OPTIONS`。

```bash
curl -s "http://localhost:3000/api/db/backfill?league=47&season=2026%2F2027&limit=1"
curl -s "http://localhost:3000/api/db/backfill?league=47&season=2026%2F2027&limit=10"
curl -s "http://localhost:3000/api/db/backfill?league=47&season=2026%2F2027&limit=100"
```

### 4.1 三次回填

| 运行 | `matches` | `events` | `bytes` | `elapsedMs` | `dbSize` |
|---|---:|---:|---:|---:|---:|
| `limit=1` | 1 | 14 | 298 725 | 2 229 | 282 624 |
| `limit=10` | 10 | 156 | 3 190 949 | 5 798 | 299 008 |
| `limit=100` | 100 | 1 598 | 31 953 161 | 50 062 | 434 176 |
| 再跑 `limit=10` | 10 | 156 | 3 190 949 | 10 127* | 434 176 |

\* 第二次 `limit=10` 变慢是上游或 dev server 抖动，不影响计数与幂等结论。

100 场后：`page_size = 4096`、`page_count = 106`、`freelist_count = 0`、
`-wal = 0 B`（checkpoint 后）。106 × 4096 = 434 176，与 `dbSize` 完全一致。
文件里同时包含前几轮 seed 的约 260 KB 球员/球队数据；**判断比赛数据的成本要看增量，
不要看 `dbSize` 绝对值**。

### 4.2 单场 payload

前 10 场的原始 `matchDetails` 字节数：

| matchId | bytes |
|---|---:|
| 5795363 | 298 725 |
| 5795364 | 314 975 |
| 5795365 | 321 686 |
| 5795366 | 297 849 |
| 5795367 | 291 394 |
| 5795368 | 341 808 |
| 5795369 | 323 980 |
| 5795370 | 287 466 |
| 5795371 | 369 535 |
| 5795372 | 343 531 |

最小 287 466 B，最大 369 535 B，平均 319 095 B。100 场总计 31 953 161 B，
平均 319 532 B——样本均值与全量均值差 0.14%，可认为稳定在 **~300–370 KB/场**。

### 4.3 事件构成与完整性

100 场共 1 598 条事件：

| type | 条数 | 占比 |
|---|---:|---:|
| Substitution | 884 | 55.3% |
| YellowCard | 422 | 26.4% |
| Goal | 273 | 17.1% |
| RedCard | 11 | 0.7% |
| YellowRedCard | 8 | 0.5% |

场均 15.98 条，最少 10、最多 21。每场行数 = 1 + 事件数，即 **11–22 行/场**。

字段完整性（100 场）：

```
league_id 100/100 · utc_time 100/100 · home_id+away_id 100/100
home_score+away_score 100/100 · round 100/100 · status='FT' 100/100
```

### 4.4 库增长

| 区间 | 新增比赛 | 新增事件 | 新增行 | DB 增量 | 边际成本 |
|---|---:|---:|---:|---:|---:|
| 1 → 10 场 | 9 | 142 | 151 | 16 384 B | 108.5 B/行 |
| 10 → 100 场 | 90 | 1 442 | 1 532 | 135 168 B | 88.2 B/行 |
| **1 → 100 场** | **99** | **1 584** | **1 683** | **151 552 B** | **90.0 B/行** |

SQLite 按 4 KB 页分配，所以 1 → 10 场的 16 384 B 正好是 4 页；10 → 100 场是 33 页。
按 90 B/行、16.98 行/场算，**单场 ≈ 1.53 KB**（含主键与查询索引）。

100 场时用 `dbstat` 看两张表及其索引的实际页占用：

| 对象 | 字节 | 页 |
|---|---:|---:|
| `matches` | 12 288 | 3 |
| `idx_matches_time` | 4 096 | 1 |
| `idx_matches_league` | 4 096 | 1 |
| `match_events` | 77 824 | 19 |
| `sqlite_autoindex_match_events_1`（主键） | 53 248 | 13 |
| `idx_events_match` | 24 576 | 6 |
| **合计** | **176 128（172 KiB）** | 43 |

即 100 场时两表 + 索引共 172 KiB，**1.76 KB/场**；边际 1.53 KB/场更低，是因为部分
B-tree 根页在 0 行时就已分配。两者都远小于“每场 300 KB 上游 JSON”。

> 观察：`idx_events_match(match_id)` 与主键前缀 `(match_id, …)` 重复，占事件表 + 索引
> 总页的 16%（24 576 / 155 648）。若以后要抠空间，删掉这个冗余索引即可；本轮按边界不改 schema。

## 5. 容量结论（回答“值不值得存”）

外推假设：五大联赛每季各 380 场 = **1 900 场**；场均 15.98 条事件；1.53 KB/场。

| 规模 | 比赛 | 事件 | 规范化行数 | 数据库 |
|---|---:|---:|---:|---:|
| 1 赛季（五大联赛） | 1 900 | ≈30 400 | ≈32 300 | **≈2.9 MB** |
| 5 赛季 | 9 500 | ≈151 800 | ≈161 300 | ≈14.5 MB |
| 10 赛季 | 19 000 | ≈303 600 | ≈322 600 | **≈29 MB** |

作为对照，如果把 `matchDetails` 原始 JSON 也存下来（不做，仅比较）：

| 规模 | 原始 JSON |
|---|---:|
| 1 赛季 | 1 900 × 319 KB ≈ **606 MB** |
| 10 赛季 | ≈ **6.1 GB** |

结论：

1. **比赛 + 事件必须本地存，而且完全存得起。** 一个赛季不到 3 MB，十年不到 30 MB；
   相对球员/球队（260 KB）和头像（6 KB/张）只是零头。
2. **30 GB 不可能来自这两张表。** 按 2.9 MB/赛季，30 GB 需要约一万个赛季的规范化比赛数据。
   如果用户看到过“30 GB”，来源只能是原始 JSON 归档、头像/图片、或全站页面缓存，不是
   `matches` + `match_events`。
3. **不要存原始 `matchDetails` JSON。** 单场 300 KB、一季 600 MB，收益却只是“以后不用再请求”；
   真要做离线回放，压缩后的 JSON 也比规范化行大一个数量级以上。
4. 旧文档 `docs/round-5/05-ingest.md` 的“全量比赛 + 事件（一年）1–3 GB”应改为
   **“一年五大联赛约 3 MB；原始 JSON 约 600 MB”**。

## 6. 验收

```bash
env -u NODE_OPTIONS npx tsc --noEmit
# exit 0

env -u NODE_OPTIONS node scripts/match-ingest-smoke.mjs
# stats: {"teams":0,"players":0,"leagues":0,"matches":2,"events":5}
# MATCH_INGEST_OK   (exit 0)

curl -s "http://localhost:3000/api/db/backfill?league=47&season=2026%2F2027&limit=100"
# {"matches":100,"events":1598,"bytes":31953161,"elapsedMs":50062,"dbSize":434176}  HTTP 200
```

未运行 `next build`；未重启 dev server；未改 `globals.css`、`next.config.ts`、
`app/api/fm/[...path]/route.ts`、`lib/db.ts`、`db/schema.sql`。

## 7. 边界外，需要主 Agent 接手

1. **把 ingest 挂到比赛页**：`app/match/[matchId]/[[...tab]]/page.tsx` 已经在正文里
   `fm<MatchDetail>("data/matchDetails?matchId=…", { revalidate: 30 })`。在拿到 `data` 后加：
   ```ts
   try {
     ingestMatchDetails(data);
   } catch {
     // 落库失败不影响页面
   }
   ```
   `generateMetadata` 里也会 fetch 同一个接口，**不要在那里 ingest**（会重复写一次，
   虽然幂等但浪费 CPU/锁）。
2. 比赛页当前没有读本地库，仍走上游 + Next 缓存；如果要“断网也能看”，再把
   `fm()` 改成 “先读 `getMatch(id)` + `match_events`，miss 再回源”。
3. 若要把回填做成可恢复的全量任务：当前路由按 `utcTime` 取前缀，重复跑只会覆盖前 N 场；
   全量需要加 `offset` 或 `after` 参数（本轮按需求未做）。
4. `idx_events_match` 冗余索引的删除属于 schema 变更，留给主 Agent 决定。