# 本地镜像：联赛榜单 / 赛季列表 / 球员生涯（2026-11-19）

用户 m10543：「不要自算，把数据爬到本地，把上游源头确认好」。
本文档记录这三类数据的镜像方案、表结构、回填方式与兜底验证结果。
（上游端点与其余模块的镜像清单见 `docs/round-13/08-upstream-sources.md`。）

## 1. 联赛榜单 + 赛季列表（task-13 / mirror-leaders）

### 上游
- `GET /api/fm/data/leagues?id=<leagueId>`（fotmob `api/data/leagues`）
  - `allAvailableSeasons: string[]` — 可选赛季
  - `stats.seasonStatLinks[] = {Name, RelativePath, TournamentId, ...}` — `TournamentId` 即数字 `seasonId`
  - `seasons[] = {seasonName, winner, loser}` — 历届冠亚军
  - `stats.players[]` — 当前赛季 46 张球员榜（联赛页即时用）
- `GET https://data.fotmob.com/<RelativePath>`（如 `stats/47/season/36781/topstats.json`）
  - 需浏览器 UA + `Accept-Encoding: gzip`（或 curl `--compressed`），否则拿到压缩字节
  - 返回 `{TopLists:[{StatName, Title, LocalizedTitleId, StatList:[...]}]}`，**76 张榜单 / 约 10 KB**
  - 一个「联赛-赛季」只需 1 个请求 → 1200 个季 = 约 12 MB 流量

### 本地表
```sql
CREATE TABLE league_season_index(
  league_id TEXT PRIMARY KEY,
  seasons   TEXT NOT NULL,   -- {available:[], links:[{name,seasonId}], winners:[{seasonName,winner,loser}]}
  updated_at INTEGER NOT NULL
);
CREATE TABLE league_leaders(
  league_id TEXT NOT NULL,
  season    TEXT NOT NULL,
  season_id INTEGER,
  payload   TEXT NOT NULL,   -- {leagueName, lists:[{stat,title,localizedTitleId,rows:[…≤30]}]}
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(league_id, season)
);
```
单赛季瘦身 payload 约 30–36 KB（原始 JSON 约 130 KB，压缩 4 倍）。

### 回填与兜底
- 后端：`app/api/db/seed-leaders/route.ts`（仅 127.0.0.1/localhost 或 `INGEST_SECRET`；`cursor/limit/maxSeasons/leagues/leagueIds/refresh`）
- 脚本：`scripts/seed-leaders.mjs`（node:sqlite 直连、1 req/s、断点 `seedld:*`、403/429 退避、`--onlyTop=N --maxSeasons=N`）
- 服务器批量：`setsid nohup /usr/local/node24/bin/node scripts/seed-leaders.mjs --onlyTop=60 --maxSeasons=20 > .data/seed-leaders.log 2>&1 &`
- 兜底渲染：`app/leagues/[id]/[[...tab]]/page.tsx` 的 `loadLeague()` 在 fotmob 失败或 `stats.players` 为空时用 `mirrorPayload()` / `mirroredBoards()` 渲染，赛季选择器取 `allAvailableSeasons` 与镜像 `listLeagueLeaderSeasons()` 的并集，页面顶部提示「本地存档」。
- 演练（`FM_FORCE_FAIL=1`）：`/leagues/47/overview` 200 / 57 KB，命中「本地存档 / 球员榜 / 射手榜 / 助攻榜 / 哈兰德」；`/leagues/47/stats` 200 / 207 KB。恢复后 274 KB 正常页。


### 全量回填结果（2026-11-19 00:54）
- `league_leaders`：**520 行 / 8,903,682 B（≈8.5 MiB）**，覆盖 top60 联赛的 1086 个「联赛-赛季」
- `league_season_index`：**60 个联赛 / 0 坏行**（56 个有 `seasonStatLinks` 的联赛全部灌到榜单；4 个联赛上游本就没给链接：FA Cup Qualification 10626、Coupe de France 134、Danmarksserien 241、Stars League 524）
- 永久缺失：3 个赛季对象返回 HTTP 403（S3 AccessDenied）——`9116 K League 2 2020/2021`、`9125 Primera B 2020`，已记 `seedld:err:*` 跳过
- 总耗时 1122s（≈18.7 分钟，`--gap=2000`），无 429、无 5xx
- **已知限制**：`topstats.json` 上游每张榜只给 Top3（完整榜要逐榜抓 `fetchAllUrl`，一个赛季 76 个请求），因此兜底榜单每榜显示 3 行；当季的实时榜单仍走 `data/leagues` 的 `stats.players`（完整）。

## 2. 球员生涯（task-14 / mirror-careers）

### 上游
`GET /api/fm/data/playerData?id=<playerId>`（约 100 KB）：`careerHistory.careerItems.senior.teamEntries[]`、`statSeasons[]`、`transfers[]`、`trophies`。

### 本地表
```sql
CREATE TABLE player_career(
  player_id  INTEGER PRIMARY KEY,
  name       TEXT,
  payload    TEXT NOT NULL,   -- 瘦身：{careerHistory, statSeasons, transfers, trophies}
  updated_at INTEGER NOT NULL
);
```
瘦身后平均约 2.5 KB、最大 4.7 KB（原始 100 KB，压缩约 40 倍）；编码见 `lib/careerPayload.mjs`。

### 写入与兜底
- 缓存穿透：球员页成功拿到 `playerData` 后异步 `upsertPlayerCareer()`（不阻塞渲染，失败静默）。
- 兜底渲染：`fm()` 抛错时读 `getPlayerCareer(id)`，渲染生涯表 + 转会记录 + 顶部「本地存档 · 上游暂时取不到，以下数据来自我们缓存的存档」横幅（`data-p8="local-archive"`）。
- 后端：`app/api/db/seed-careers/route.ts`；脚本：`scripts/seed-careers.mjs`（`--onlyTop=5`、`--limit`、`--ids`、`--gap`、`--pause`，断点 `seedpc:*`）。
- 演练：`FM_FORCE_FAIL=1` 下 `/players/46469/career` 200 / 110 KB，banner + 生涯表 + 转会记录齐全；恢复后正常页无 banner。

### 全量回填结果（2026-11-19 01:59）
- `player_career`：**2,346 行 / 5,226,266 B（4.98 MB）**，覆盖顶级 5 联赛全部 2,273 名球员（含回填前页面浏览惰性写入的 205 条）
- 平均 2,178 B/人、最大 4,743 B（**全部 ≤8KB 预算**）；原始 payload 165.7 MB → 入库 4.6 MB，压缩约 35.8×
- 批量任务：processed=2106、skipped=167、**failed=0、403/429=0、5xx=0**；耗时 5,068s（≈84.5 分钟，单并发 1s gap）
- 核验：`/api/health/sources` fotomob `tripped=false`；`/players/46469/career` 正常 200 无 banner；`seedpc:err:*` 0 条

## 3. 运维要点

| 事项 | 命令 |
|---|---|
| 查兜底状态 | `curl 127.0.0.1:3100/api/health/sources` |
| 演练全站降级 | `export FM_FORCE_FAIL=1 && pm2 restart onefootball --update-env` |
| **恢复（必须显式写回）** | `export FM_FORCE_FAIL=0 && pm2 restart onefootball --update-env` |
| 清熔断 | `curl "127.0.0.1:3100/api/health/sources?reset=1"` |
| 榜单回填 | `node scripts/seed-leaders.mjs --onlyTop=60 --maxSeasons=20` |
| 生涯回填 | `node scripts/seed-careers.mjs --onlyTop=5` |
| 查库 | `node /tmp/dbstat.cjs`（各表行数快照脚本） |

**限速红线**：两条回填同时跑时合计 ≤1–2 req/s；`data.fotmob.com` 与 `www.fotmob.com` 分开计数，任一出现 403 立即停 10 分钟再续（断点会续）。
