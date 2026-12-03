# 历史赛季回填：league_seasons（瘦身积分榜）+ 夜间任务（2026-11-18）

这一轮给主要联赛回填历史赛季**积分榜**，夜里在服务器限速跑，结果存进本地 SQLite，作为离线兜底：fotmob 被限流/挂掉、或用户切到历史赛季时，页面还能从本地库拿到积分榜。

> 首版存的是上游整份响应（0.8–3 MB/条），服务器实测 `--leagues=3 --maxSeasons=20` 就跑出 53 条、DB 从 66 MB 涨到 217 MB（≈2.85 MB/条），100 联赛 × 20 赛季要 ≈6 GB，磁盘吃不消。**本版已改为「只存积分榜」的瘦身格式：单条约 31–33 KB，同样 2000 条约 50–65 MB。**

结论先说：

- **不用爬 HTML**：`https://www.fotmob.com/api/data/leagues?id=<leagueId>&season=<season>` 直接返回整季 JSON（积分榜 + 全部赛程 + 赛季概览），一次请求拿一季。
- **只留积分榜**：`payload` 只存 `{season, table, legend, selectedSeason}`；去掉 `fixtures`（赛程本来就在 `matches` 表）、`overview`、`stats`、`seasons`，以及只对当季有意义的 `teamForm`。实测 raw 814–871 KB → slim 31–33 KB（**3.75%、26.7× 压缩**）。
- 新增表 `league_seasons` + 两条等价入口：本机脚本 `scripts/seed-history.mjs`、服务器 HTTP 路由 `/api/db/seed-history`（配 `scripts/seed-history-night.sh` 夜间循环）。
- 默认量级 **100 联赛 × 20 赛季 ≈ 2000 个赛季**，约 1 小时、**≈50–65 MB**；60 联赛（1200 季）约 35 分钟。本地已用 2 联赛 × 3 赛季验证过（见第 7 节）。

---

## 1. 数据源（实测）

```bash
curl -s -H 'User-Agent: Mozilla/5.0 ... Chrome/131' \
     -H 'Referer: https://www.fotmob.com/' \
     'https://www.fotmob.com/api/data/leagues?id=47&season=2010/2011'
```

| 项目 | 结论 |
|---|---|
| season 参数 | 斜杠格式 `2010/2011`；自然年联赛（MLS/巴西/北欧）用纯年份 `2025` |
| 请求头 | 必须浏览器 UA + `Referer: https://www.fotmob.com/`（与 `lib/fotmob.ts` 的 `UA`/`FM_ORIGIN` 一致） |
| 单季 raw 大小 | 主流联赛 0.8–0.9 MB；`id=47 2010/2011` 实测 759,688 字节 |
| 内容 | `table[0].data.table.all` 20 行积分榜、`fixtures.allMatches` 380 场赛程，`details.selectedSeason` 回显请求的赛季 |
| 上游建议 | 响应里的 `allAvailableSeasons` 列出该联赛所有可回填赛季（本轮没用它裁剪任务表，按年份从新到旧生成） |

主流联赛单季大字段占比（英超 2025/26，raw 总计约 871 KB）——**本轮只存 `table` 的一部分**：

| 字段 | 大小 | 本轮是否入库 |
|---|---|---|
| `overview` | 471 KB | ❌ 赛季概览（射手榜、赛程卡片），历史兜底不需要 |
| `fixtures` | 181 KB | ❌ 380 场赛程，`matches` 表已有 |
| `stats` | 103 KB | ❌ 球队/球员赛季统计 |
| `table` | 91 KB（其中 `teamForm` 60.8 KB） | ✅ 保留；按 block 去掉 `teamForm` 后 ≈31–33 KB |
| `seasons` | 24 KB | ❌ 赛季结构 |
| `details` | 1 KB | 只取 `details.selectedSeason` |

`table` 内部：`data.table.all / home / away / form / xg` 各 20 行（分别 5.1 / 5.4 / 5.4 / 5.5 / 10.1 KB）全部保留——联赛页的主客场 / 近况 / xG 过滤器要用；group 级 `teamForm`（60.8 KB，只描述当季近期战绩）去掉。

---

## 2. 瘦身 payload 格式（本轮核心）

```json
{
  "season": "2025/2026",
  "table": [
    {
      "data": {
        "table": {
          "all":  [ /* 20 行总积分榜 */ ],
          "home": [ /* 20 行主场榜 */ ],
          "away": [ /* 20 行客场榜 */ ],
          "form": [ /* 20 行近期状态 */ ],
          "xg":   [ /* 20 行 xG 榜 */ ]
        },
        "legend": { /* 颜色 + 晋级/降级说明 */ }
      },
      "tableFilterTypes": [],
      "nextOpponent": {},
      "tableHeader": {}
    }
  ],
  "legend": { /* 同上，方便直接取 */ },
  "selectedSeason": "2025/2026"
}
```

| 字段 | 来源 | 说明 |
|---|---|---|
| `season` | 任务里的赛季（`2025/2026` / `2025`） | 顶层标记，用来识别「这条是瘦身格式」；旧版整份 payload 没有这个字段 |
| `table` | 上游 `payload.table`，每个 block 去掉 `teamForm` 键 | 数组，通常 1 个 block；分组赛（如苏超）保留多个 block，`data.tables` 原样保留 |
| `legend` | `table[0].data.legend` → `data.tables[0].legend` → `payload.legend` 兜底 | 颜色 + 晋级/降级说明 |
| `selectedSeason` | `details.selectedSeason`（字符串） | 上游回显的赛季 id，用于核对 |

实测单条大小：

| 联赛 | 赛季 | slim payload |
|---|---|---|
| 英超 47 | 2025/2026 | 33,062 B |
| 英超 47 | 2024/2025 | 33,157 B |
| 英超 47 | 2023/2024 | 33,068 B |
| 意甲 55 | 2025/2026 | 31,414 B |
| 意甲 55 | 2024/2025 | 31,359 B |
| 意甲 55 | 2023/2024 | 31,540 B |

6 条合计 `193,600 B`（≈189 KB），对应 raw 合计 `5,160,608 B`——压缩到 **3.75%**。

---

## 3. 表结构与 `lib/db.ts` API

### 3.1 表

```sql
CREATE TABLE IF NOT EXISTS league_seasons (
  league_id  INTEGER NOT NULL,
  season     TEXT    NOT NULL,
  payload    TEXT    NOT NULL,          -- 瘦身 JSON 字符串（约 10–35 KB）
  updated_at INTEGER NOT NULL,          -- Date.now()，毫秒
  PRIMARY KEY (league_id, season)
);
```

- 建表是**惰性**的（第一次调用 `upsertLeagueSeason` / `getLeagueSeason` 时才 `CREATE TABLE IF NOT EXISTS`），因此本轮不用改 `db/schema.sql`、也不用写迁移。DDL 常量在 `lib/db.ts` 的 `SQL_CREATE_LEAGUE_SEASONS`。
- 既有表和函数没有动。

### 3.2 `lib/db.ts` 新增导出

```ts
export interface LeagueSeasonSlim {
  season: string;
  table: unknown;
  legend: unknown;
  selectedSeason: string | null;
}

export function upsertLeagueSeason(leagueId: number, season: string, payload: string): void;
export function getLeagueSeason(leagueId: number, season: string): LeagueSeasonSlim | null;
export function countLeagueSeasons(): number;
export function deleteLeagueSeasons(leagueId: number): void;
export function deleteAllLeagueSeasons(): void;
```

- `upsertLeagueSeason`：`INSERT ... ON CONFLICT(league_id, season) DO UPDATE`，同时刷新 `updated_at`（重复回填同一季直接覆盖，幂等）。**会校验瘦身格式**：payload 必须是 JSON 对象、`season` 与入参一致、含 `table` 键，否则抛 `TypeError`——防止旧版整份 payload 再被写回来；写库前还会把对象重新规范化为 `{season, table, legend, selectedSeason}`。
- `getLeagueSeason`：返回**解析后的对象**（不是字符串）；查不到、JSON 坏了、或是旧版胖 payload（没有顶层 `season`）都返回 `null`。
- `countLeagueSeasons`：`SELECT COUNT(*)`。
- `deleteLeagueSeasons(leagueId)` / `deleteAllLeagueSeasons()`：删数据行，同时清 `meta` 里对应的 `seedhs:{leagueId}:%` / `seedhs:err:{leagueId}:%`（全量版清全部 `seedhs:%`）。删除后重跑会重新抓取。**删除不会立刻缩小 db 文件**，回收空间要 `VACUUM`（见 6.3）。

用法示例（读一条历史积分榜）：

```ts
import { getLeagueSeason } from "@/lib/db";

const slim = getLeagueSeason(47, "2010/2011");
if (slim) {
  const block = Array.isArray(slim.table) ? slim.table[0] : null;
  const tables = block?.data?.table;          // {all, home, away, form, xg}
  const rows = tables?.all ?? [];             // 20 行积分榜
}

// 清理某个联赛 / 全部（清理后重跑即可重新抓取）
// deleteLeagueSeasons(47);
// deleteAllLeagueSeasons();
```

---

## 4. 两条入口（逻辑相同）

### 4.1 本机脚本 `scripts/seed-history.mjs`

用 Node 内置 `node:sqlite` 直连 `.data/onefootball.db`，适合在 Mac 上先把数据拿下来，再把 db rsync 回服务器（不占服务器出口 IP）。

```bash
# 默认小样本：按赛程数降序的前 60 个联赛 × 2 个赛季（120 季，约 3.5 分钟）
node scripts/seed-history.mjs

# 正式回填（60 联赛 × 20 赛季 = 1200 季，约 35 分钟）
node scripts/seed-history.mjs --onlyTop=60 --maxSeasons=20

# --leagues 是 --onlyTop 的老写法别名
node scripts/seed-history.mjs --leagues=3 --maxSeasons=20

# 开发时指定联赛（跳过选择逻辑，不按 matches 排序）
node scripts/seed-history.mjs --leagueIds=47,55 --maxSeasons=3

# 先写到副本库验证，不动主库
node scripts/seed-history.mjs --db=.data/history-trial.db --onlyTop=2 --maxSeasons=2
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `--db=` | `.data/onefootball.db` | 目标 SQLite 路径 |
| `--onlyTop=`（别名 `--leagues=`） | `60` | 按 `matches` 数量降序取前 N 个联赛（上限 1000；`0` 不是特殊值） |
| `--maxSeasons=` | `2` | 每个联赛回填几个已完赛赛季（从近到远，上限 30） |
| `--leagueIds=` | 无 | 逗号分隔的联赛 id，给了就忽略排序选择 |

行为：1 req/s 串行；单赛季重试 3 次（403/429 退避 15s、30s、45s）；抓到整份响应后先构造瘦身 JSON 再入库；成功写 meta `seedhs:{leagueId}:{season}`；失败记 meta `seedhs:err:*` 后继续下一个。**断点续跑以「库里是不是瘦身行」为准**——旧版胖行会被当成未回填重新抓取并覆盖。日志示例：

```text
db=.data/onefootball.db leagues=2 maxSeasons=3 pairs=6
[1/6] 47 Premier League 2025/2026 · raw 871 KB → slim 32 KB · saved=1 skipped=0 failed=0 1s
...
[6/6] 55 Serie A 2023/2024 · raw 816 KB → slim 31 KB · saved=6 skipped=0 failed=0 10s
```

结束时打印一行 JSON 汇总（`payloadBytes` = `sum(length(payload))`，`rawBytes`/`slimBytes` 是本次运行抓取的原始/入库字节）：

```json
{"db":".data/onefootball.db","leagues":2,"maxSeasons":3,"pairs":6,"saved":6,"skipped":0,
 "failed":0,"leagueSeasons":6,"payloadBytes":193600,"rawBytes":5160608,"slimBytes":193600,"elapsedSec":11}
```

### 4.2 服务器 HTTP 路由 `/api/db/seed-history` + 夜间 shell

`app/api/db/seed-history/route.ts`，由 Next.js 进程执行抓取和入库（内部与脚本同款瘦身逻辑）；夜间 shell 只负责循环 curl。

```bash
# 本机手动验证（服务器上同样可用）
curl -s 'http://127.0.0.1:3100/api/db/seed-history?cursor=0&limit=2&maxSeasons=2&leagues=2'

# 带 secret 的远程调用（非本机 Host 时）
curl -s -H "x-ingest-secret: $INGEST_SECRET" \
  'http://your-host:3100/api/db/seed-history?cursor=0&limit=1&maxSeasons=2&leagues=2'
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `cursor` | `0` | 从任务表第几个 `(league, season)` 开始；把响应里的 `cursor` 原样传回即可续跑 |
| `limit` | `2` | 本次最多抓几个赛季（1–10，1 req/s 建议 1–2） |
| `maxSeasons` | `20` | 每个联赛回填几个赛季（1–30） |
| `leagues` | `0` | 只处理按 `matches` 数排序的前 N 个联赛；`0` = 全部 318 个。**默认夜间 shell 传 100**，控制总量在 2000 个赛季 |

响应（`NextResponse.json`，紧凑无空格）：

```json
{"done":false,"cursor":2,"nextCursor":2,"processed":2,"saved":2,"total":1200,
 "blocked":false,"partial":true,"rawBytes":1742000,"slimBytes":65700,
 "failures":[],"elapsedMs":3400}
```

- `done:true` = 整张任务表跑完；`cursor` 永远是下一次要传的值（`nextCursor` 是别名）。
- `blocked:true` = 撞上上游限流（403/429/5xx/超时），**cursor 没有前进**，歇几分钟后从同一季重试。
- `failures` 里是本次永久失败（404 等）的赛季，已记 `seedhs:err:*` 并跳过。
- `rawBytes` / `slimBytes` 是本轮上游原始字节 / 实际入库字节，可用来核对瘦身比例。

鉴权与 `app/api/db/seed-all/route.ts` 一致：只有 Host 为 `127.0.0.1` / `localhost` / `::1`，或带 `x-ingest-secret` 头（兼容 `?secret=`）且等于 `INGEST_SECRET` 才放行，否则 403。

夜间脚本 `scripts/seed-history-night.sh`（flock 防重入 + nohup）：

```bash
# 服务器上（前提：3100 端口的 Next.js 服务已在跑）
setsid nohup ./scripts/seed-history-night.sh >/dev/null 2>&1 &
tail -f .data/seed-history.log
```

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `BASE` | `http://127.0.0.1:3100` | 本机服务地址 |
| `LEAGUES` | `100` | 前 100 个联赛（≈2000 个赛季，≈55–65 MB） |
| `MAX_SEASONS` | `20` | 每个联赛 20 个赛季（2005 起，跳过当前赛季） |
| `LIMIT` | `2` | 每次 HTTP 调用抓 2 个赛季 |

日志行示例：

```text
=== 2026-11-19 01:03:11 开始 cursor=0 leagues=100 maxSeasons=20 ===
2026-11-19 01:03:15 {"done":false,"cursor":2,"saved":2,...}
...
2026-11-19 01:59:40 ALL-DONE cursor=2000 elapsed=3580s
```

---

## 5. 限速 / 重试 / 断点续跑（夜间稳定性）

| 机制 | 实现 |
|---|---|
| 速率 | 串行，赛季之间 `sleep 1000ms`（脚本/路由内部），shell 一次只发一个请求 |
| 403/429 | 退避 `15s × 重试次数`（15/30/45s），单赛季最多 3 次 |
| 5xx/超时 | 小退避 1.5–2s × 重试次数，同样 3 次；超时 25s |
| 限流保护 | 3 次后仍失败且判定为「可重试」→ 路由返回 `blocked:true` 且 **cursor 不前进**；shell 睡 300s 从同一季重试。连等 24 次（2 小时）仍被限 → `BLOCKED-GIVEUP` 退出，明晚从同一 cursor 继续 |
| 永久失败 | 404 等（上游确实没有该赛季）→ 记 meta `seedhs:err:{id}:{season}` 跳过，不阻塞后面 |
| 断点续跑 | 以「表里有没有瘦身行」为准：`getLeagueSeason(...) !== null` 直接跳过并补 meta；旧版胖行返回 `null`，会被重新抓取覆盖。重跑幂等，中断后重跑只补缺的 |
| 防重复进程 | `flock -n .data/seed-history.lock`；SQLite `busy_timeout`，与其它写库任务短时冲突会等待 |

**参数一致性**：cursor 是基于当前 `leagues` / `maxSeasons` 生成的固定任务表的位置。如果中途改这两个参数，任务表会变，请从 `cursor=0` 重跑（已入库的会自动跳过，成本很低）。

**为什么夜间用 HTTP 路由而不是直接跑脚本**：进程随 Next.js 服务走，不用往服务器传 Node 脚本/改代码；脚本入口和 HTTP 入口写同一张表，随时可以互换。

---

## 6. 预计耗时与存储（实测）

### 6.1 耗时

按 1 req/s 串行 + 单请求 0.6–0.8s 网络延迟 + 写库，**实测约 1.7s / 赛季**（本地 2 联赛 × 3 赛季 6 条共 11 秒）。任务给的「2000 请求 ≈35 分钟」是纯 interval 的理论下限，实际按下面的表估计更准：

| 范围 | 赛季数 | 脚本耗时 | 路由耗时（limit=2）/ 夜间 shell |
|---|---|---|---|
| 本地验证 2 联赛 × 3 赛季 | 6 | 11 秒 | 3 次调用 ≈15 秒 |
| 默认脚本 60 联赛 × 2 赛季 | 120 | ≈3.5 分钟 | ≈4 分钟 |
| 60 联赛 × 20 赛季 | 1200 | **≈35 分钟** | **≈38 分钟** |
| **默认夜间 100 联赛 × 20 赛季** | **2000** | **≈55–60 分钟** | **≈60–65 分钟** |
| 全量 318 联赛 × 20 赛季 | ≈6360 | ≈3 小时 | ≈3.2 小时 |

### 6.2 存储

| 指标 | 实测 |
|---|---|
| raw 单季（英超/意甲） | 814–871 KB |
| 首版胖 payload 单条（本地） | 0.83–0.89 MB |
| 首版胖 payload 单条（服务器实测） | ≈2.85 MB（含 380–3800 场 `fixtures`） |
| **瘦身 payload 单条** | **31,359–33,157 B（大联赛 ≈32 KB；小联赛更小）** |
| 6 条合计 `sum(length(payload))` | 193,600 B（≈189 KiB） |
| 压缩率 | raw 的 3.75%（26.7×）；相对胖数据约 1% |
| 首版 100×20 估算 | ≈5.7 GB |
| **本版 100×20 估算** | **≈50–65 MB**（按平均 25–33 KB/条） |

| 范围 | 赛季数 | payload 估算 | DB 文件增量估算 |
|---|---|---|---|
| 60 × 20 | 1200 | 约 30–40 MB | 约 35–45 MB |
| **100 × 20（默认夜间）** | **2000** | **约 50–65 MB** | **约 55–70 MB** |
| 318 × 20 | ≈6360 | 约 160–210 MB | 约 180–230 MB |

> 实际写入字节会比 `sum(length(payload))` 大一点：SQLite 每行还有索引/页开销 + WAL。服务器 26 GB 余量跑默认夜间任务完全不紧张。

### 6.3 已经存在的胖 payload 怎么办

服务器上那 53 条旧胖数据（DB 66 → 217 MB）不用重新联网抓，三种处理任选：

**A. 直接重跑回填（最简单，推荐）**

旧胖行没有顶层 `season`，`getLeagueSeason()` 会返回 `null`，脚本/路由会把它当成「未回填」重新抓取并覆盖成瘦身格式（日志里能看到 `raw 2.8 MB → slim 32 KB`），每条约 1 秒网络。跑完再 `VACUUM` 回收旧页（6.3 末尾）。

**B. 不联网，原地迁移（省流量、省时间）**

一次性 Node 脚本（Node 24 自带 `node:sqlite`，不需要额外依赖），把旧整份 payload 读出来构造成瘦身格式再 update：

```js
// 用法：node /tmp/migrate-slim.mjs   （或保存成任意临时文件后 node 执行）
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const db = new DatabaseSync(path.resolve(process.env.DB ?? ".data/onefootball.db"));
db.exec("PRAGMA busy_timeout = 8000");

function buildSlim(season, payload) {
  const rawTable = payload?.table;
  const groups = Array.isArray(rawTable) ? rawTable : rawTable ? [rawTable] : [];
  const dropTeamForm = (group) => {
    if (!group || typeof group !== "object" || Array.isArray(group)) return group;
    const out = {};
    for (const [k, v] of Object.entries(group)) if (k !== "teamForm") out[k] = v;
    return out;
  };
  const table = Array.isArray(rawTable)
    ? rawTable.map(dropTeamForm)
    : rawTable
      ? dropTeamForm(rawTable)
      : null;
  const first = groups[0] ?? {};
  const legend = first.data?.legend ?? first.data?.tables?.[0]?.legend ?? payload?.legend ?? null;
  const selectedSeason =
    typeof payload?.details?.selectedSeason === "string" ? payload.details.selectedSeason : null;
  return JSON.stringify({ season, table, legend, selectedSeason });
}

const rows = db.prepare("select league_id, season, payload from league_seasons").all();
const update = db.prepare(
  "update league_seasons set payload = ?, updated_at = ? where league_id = ? and season = ?",
);
let migrated = 0;
let skipped = 0;
db.exec("begin");
try {
  for (const row of rows) {
    let parsed;
    try {
      parsed = JSON.parse(row.payload);
    } catch {
      skipped += 1;
      continue;
    }
    // 已经是瘦身格式（有顶层 season + table）就跳过
    if (parsed && typeof parsed === "object" && typeof parsed.season === "string" && "table" in parsed) {
      skipped += 1;
      continue;
    }
    update.run(buildSlim(row.season, parsed), Date.now(), row.league_id, row.season);
    migrated += 1;
  }
  db.exec("commit");
} catch (error) {
  db.exec("rollback");
  throw error;
}
console.log({ migrated, skipped, rows: rows.length });

db.exec("VACUUM"); // 回收旧胖行释放的页（VACUUM 不能放在事务里）
```

本地实测：造一条 245,081 B 的旧格式（带 `fixtures`/`overview`、无顶层 `season`）迁移后变成 33,062 B，`VACUUM` 后副本库从 21,405,696 字节降到 16,371,712 字节。迁移后元数据 meta 不用动（`seedhs:*` 仍然有效）。

**C. 清空重来**

```bash
sqlite3 .data/onefootball.db "delete from league_seasons; delete from meta where key like 'seedhs:%';"
# 或代码里调用 deleteAllLeagueSeasons()
```

**回收空间（A/B/C 之后）**：覆盖/删除只是把旧页放进 SQLite 的 freelist，**db 文件不会自动变小**（本地实测：4 条胖行覆盖成 6 条瘦身后，文件 21,372,928 → 21,405,696 B，其中 freelist 801 页 ≈3.28 MB）。确认没有写库任务在跑以后：

```bash
sqlite3 .data/onefootball.db "PRAGMA wal_checkpoint(TRUNCATE);"
sqlite3 .data/onefootball.db "VACUUM;"
```

> `VACUUM` 需要额外 ≈1 倍 db 大小的临时空间，且会持有写锁，**别在夜间回填任务运行时做**（服务器 26 GB 余量足够）。

---

## 7. 本地验证（2026-11-18）

```bash
$ node scripts/seed-history.mjs --leagueIds=47,55 --maxSeasons=3
db=.data/onefootball.db leagues=2 maxSeasons=3 pairs=6
[1/6] 47 Premier League 2025/2026 · raw 871 KB → slim 32 KB · saved=1 skipped=0 failed=0 1s
[2/6] 47 Premier League 2024/2025 · raw 862 KB → slim 32 KB · saved=2 skipped=0 failed=0 3s
[3/6] 47 Premier League 2023/2024 · raw 862 KB → slim 32 KB · saved=3 skipped=0 failed=0 5s
[4/6] 55 Serie A 2025/2026 · raw 815 KB → slim 31 KB · saved=4 skipped=0 failed=0 7s
[5/6] 55 Serie A 2024/2025 · raw 814 KB → slim 31 KB · saved=5 skipped=0 failed=0 9s
[6/6] 55 Serie A 2023/2024 · raw 816 KB → slim 31 KB · saved=6 skipped=0 failed=0 10s
{"db":".data/onefootball.db","leagues":2,"maxSeasons":3,"pairs":6,"saved":6,"skipped":0,
 "failed":0,"leagueSeasons":6,"payloadBytes":193600,"rawBytes":5160608,"slimBytes":193600,"elapsedSec":11}
```

这次运行同时覆盖了旧版 4 条胖数据（前 4 季），日志里 raw 814–871 KB → slim 31–32 KB。

校验（`.data/onefootball.db`）：

| 检查 | 结果 |
|---|---|
| `SELECT count(*) FROM league_seasons` | **6** |
| 每条 payload 大小 | 31,359–33,157 B（平均 ≈32.3 KB） |
| `SELECT sum(length(payload))` | **193,600 B** |
| 6 条 `JSON.parse` | 全部通过，顶层字段 = `season / table / legend / selectedSeason` |
| 每条 `table[0].data.table.all / home / away / form / xg` | 各 **20 行** |
| 每条 block 的 keys | `[data, tableFilterTypes, nextOpponent, tableHeader]`，`teamForm` 已去掉 |
| `legend` | 6 条都有 |
| `getLeagueSeason(47, "2025/2026")` | 返回对象：`season`/`selectedSeason` 一致、`tableRows=20`、`xg=20`、`teamForm=false` |
| 旧胖 payload 传给 `upsertLeagueSeason` | 抛 `TypeError`（拒绝写回胖数据） |
| `deleteLeagueSeasons(47)` | 6 行 → 3 行，meta `seedhs:%` 6 → 3 |
| `deleteAllLeagueSeasons()` | 0 行，meta 0 |
| 二次运行（断点续跑） | `saved=0, skipped=6`，0 秒（不重复抓） |
| `npx tsc --noEmit` | **0 错误** |
| `node --check scripts/seed-history.mjs` / `bash -n scripts/seed-history-night.sh` | 通过 |
| DB 文件 | 21,405,696 B，freelist 801 页 ≈3.28 MB（旧胖行释放的空闲页，`VACUUM` 可回收） |

> 说明：按任务要求本轮没有在本地启动 dev server，`/api/db/seed-history` 只过了 `tsc`（其 `buildSlimPayload` / 任务生成逻辑与脚本同源，且脚本已验证同一上游与入库格式）。服务器上第一次跑时先手动 curl 小样本确认：

```bash
curl -s 'http://127.0.0.1:3100/api/db/seed-history?cursor=0&limit=1&maxSeasons=2&leagues=2'
# 期望 saved:2、cursor:2、done:false、rawBytes≈1.7e6、slimBytes≈6.5e4
```

---

## 8. 运维命令

```bash
DB=.data/onefootball.db

# 总条数 / 总字节 / 各联赛条数
sqlite3 "$DB" "select count(*), sum(length(payload)) from league_seasons;"
sqlite3 "$DB" "select league_id, count(*), sum(length(payload)) from league_seasons group by league_id order by 3 desc limit 10;"

# 还有没有旧版胖行（瘦身行以 {"season": 开头）
sqlite3 "$DB" "select count(*) from league_seasons where payload not like '{\"season\":%';"

# 失败标记（永久失败，跳过未入库）
sqlite3 "$DB" "select key, value from meta where key like 'seedhs:err:%';"

# 单季重抓：删行 + 删 meta，然后从 cursor=0 重跑（会自动跳过其它已入库的）
sqlite3 "$DB" "delete from league_seasons where league_id=47 and season='2010/2011';
               delete from meta where key='seedhs:47:2010/2011';"

# 某个联赛重抓（等价于 deleteLeagueSeasons(47)）
sqlite3 "$DB" "delete from league_seasons where league_id=47;
               delete from meta where key like 'seedhs:47:%' or key like 'seedhs:err:47:%';"

# 回收空间（确认没有写库任务在跑）
sqlite3 "$DB" "PRAGMA wal_checkpoint(TRUNCATE);"
sqlite3 "$DB" "VACUUM;"

# 备份前收敛 WAL
sqlite3 "$DB" "PRAGMA wal_checkpoint(TRUNCATE);"
```

日志与进度：

```bash
tail -f .data/seed-history.log
grep -c '"saved":' .data/seed-history.log     # 已跑多少轮
grep -E 'BLOCKED|GIVEUP|ALL-DONE' .data/seed-history.log
```

---

## 9. 后续接线（本轮未做）

1. `/api/fm/data/leagues`：请求历史赛季（`season !== latestSeason`）或上游请求失败/被限流时，先 `getLeagueSeason(leagueId, season)`。命中后需要**拼回与上游同构的响应**再返回（瘦身只有 table/legend）：

   ```ts
   const slim = getLeagueSeason(leagueId, season);
   if (slim) {
     return NextResponse.json({
       table: [{ data: { table: Array.isArray(slim.table) ? slim.table[0]?.data?.table : undefined,
                         legend: slim.legend } }],
       details: { selectedSeason: slim.selectedSeason },
       // fixtures/overview/stats 需要前端容忍缺失，或用 matches 表补赛程
     });
   }
   ```

2. 页面加历史赛季切换（联赛页/积分榜），走上面的兜底路径。
3. 历史赛季的赛程兜底：`league_seasons` 不存 fixtures，需要从 `matches` 表按 `league_id + season` 查（当前 `matches` 只覆盖已抓赛季）。

## 10. 已知限制

- **只存积分榜**：历史赛季的 fixtures / overview / stats / 球员数据不在 `league_seasons` 里（赛程本来就在 `matches` 表）；靠它只能兜底积分榜。
- **不存 teamForm**：只对当季有意义，历史赛季的「行内近况」列会缺失（积分榜的 `home/away/form/xg` 各类榜全保留）。
- 赛季年份按当天日期推断（跨年联赛 7 月起算新赛季、自然年联赛取去年）；上游如果提前/延后结束赛季，可能少/多一季。
- 新赛事/更名联赛的老赛季可能 404，会记 `seedhs:err:*` 跳过；下次夜里重跑会自动重试（因为表里没有该行）。
- 服务器出口 IP 抓久了会被 CloudFront 限流；夜间脚本靠 `blocked` + 5 分钟等待兜住，等满 2 小时会 GIVEUP 退出（不丢进度，明晚继续）。
- 本机脚本和 HTTP 路由写同一张表；**不要同时跑两个写库任务**（SQLite 会串行等待，虽然不坏但会互相拖慢）。`VACUUM` 尤其要和回填错开。
