# 镜像刷新机制（夜间定时 + 写穿）

> 目标：本地镜像（历史赛季积分榜、联赛榜单、球员生涯、赛季索引）不会「存下来就不动了」，
> 但也不为了刷新去高频打上游。全部刷新动作都发生在凌晨，白天用户访问走缓存 + 写穿。

## 1. 三类刷新路径

| 数据 | 路径 | 时机 | 额外上游请求 |
| --- | --- | --- | --- |
| 历史赛季积分榜 `league_seasons` | 手动/一次性回填 `scripts/seed-history.mjs` | 赛季结束时补一次 | 1 请求/联赛-赛季 |
| 联赛榜单 `league_leaders` | ①写穿（打开联赛页顺手写）②每天 04:10 夜间任务 | 每天 | 1 请求/联赛-赛季（仅当季） |
| 联赛赛季索引 `league_season_index` | 写穿（每次联赛页成功取数都写） | 实时 | 0（复用页面响应） |
| 球员生涯 `player_career` | ①写穿（球员页取数成功写，6h 内不重复）②每周六 03:00 夜间任务 | 每周 | 约 1 请求/人（top5 约 2100 人） |

写穿代码位置：

- 联赛页 `app/leagues/[id]/[[...tab]]/page.tsx`：`ingestLeaguePayload()` 之后调 `writeSeasonIndexMirror(id, data)`（`lib/leagueMirror.ts`）。写库节流用 `lib/ingestThrottle.ts` 的 `shouldIngest('league:<id>:<season>')`，同 key 60 秒内只写一次。
- 球员页 `app/players/[id]/[[...tab]]/page.tsx`：已有 `upsertPlayerCareer()` + `needsCareerRefresh()`（6 小时），无需改动。

## 2. 夜间任务

服务器 crontab（已安装）：

```cron
10 4 * * * /www/wwwroot/onefootball/scripts/mirror-nightly.sh leaders >> /www/wwwroot/onefootball/.data/cron-mirror.log 2>&1
0 3 * * 6 /www/wwwroot/onefootball/scripts/mirror-nightly.sh careers >> /www/wwwroot/onefootball/.data/cron-mirror.log 2>&1
```

脚本 `scripts/mirror-nightly.sh`：

- `flock` 防重入（`.data/.mirror-nightly.lock`），两个 cron 撞车时后者直接退出。
- `leaders` 模式：循环调本机 `GET /api/db/seed-leaders?cursor=N&limit=20&maxSeasons=1&refresh=1`，解析响应里的 `done` / `nextCursor` 推进；连续 3 次响应异常或 cursor 不前进才放弃。
- `careers` 模式：直接跑 `node scripts/seed-careers.mjs --onlyTop=5 --gap=1000`（1 req/s）。
- 日志：`.data/mirror-nightly.log`（cron 的 stdout 另存 `.data/cron-mirror.log`）。

**为什么夜里跑**：白天刷新会和真实用户抢上游额度，也占这台 2 vCPU 机器的 CPU；夜里 1 req/s 跑一小时完全无感。

**为什么不会被封**：`data.fotmob.com` 的 `topstats.json` 是静态 CDN 对象（不是 `api/data/*` 动态接口），按 1 req/s 长期实测无 403；而 BFF 的令牌桶（`lib/upstreamGuard.ts`，2.5 req/s + 突发 10）只限制 Next 服务端的动态接口请求，两者互不影响。

## 3. 监控

`GET /api/health/sources` 新增 `mirror` 字段：

```json
"mirror": {
  "seasons":     { "rows": 1086, "updatedAt": 1794994301343 },
  "leaders":     { "rows": 544,  "updatedAt": 1795144680015 },
  "seasonIndex": { "rows": 84,   "updatedAt": 1795144679733 },
  "careers":     { "rows": 2346, "updatedAt": 1795143604971 }
}
```

- `rows` 是镜像表行数；`updatedAt` 是最近写入的 unix 毫秒。
- 若 `leaders.updatedAt` 超过 36 小时没动 → 夜间任务没跑成功，先看 `.data/mirror-nightly.log`。
- 表还没建过时该栏为 `rows: 0, updatedAt: null`（不会报错）。

## 4. 已知限制

- `topstats.json` 每张榜只给 **Top3**，所以镜像兜底时每榜 3 行；当季实时榜单仍走 `data/leagues` 的 `stats.players`（真实榜单完整）。
- 历史赛季镜像不含赛程（只存积分榜），官方 `playoff` 对阵图不存。
- 镜像只在「上游失败」或「上游该赛季为空」时才展示，正常情况用户无感；冗余的 `写穿` 不会改变页面数据来源。

## 5. 常用命令

```bash
# 立刻刷一次当季榜单（约 2 分钟）
cd /www/wwwroot/onefootball && ./scripts/mirror-nightly.sh leaders

# 只跑某几个联赛（调试）
python3 - <<'PY'
import json,urllib.request
url="http://127.0.0.1:3100/api/db/seed-leaders?leagueIds=47,87&maxSeasons=1&refresh=1"
print(json.load(urllib.request.urlopen(url)))
PY

# 看镜像家底
curl -s http://127.0.0.1:3100/api/health/sources
```
