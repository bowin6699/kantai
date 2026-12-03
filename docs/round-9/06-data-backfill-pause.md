# 数据回填暂停记录（2026-11-13 10:20）

用户要求：白天不要后台跑数据（占用本机/服务器资源），晚上再跑。当前抓取已全部停止。

## 已停的进程

- 服务器 `seed-rosters-local.mjs`：已 `pkill`，日志停在 100 队 / +805 人。
- 本机与服务器均无常驻抓取进程；`pm2 onefootball` 正常（线上 200）。

## 线上数据快照（服务器 `.data/onefootball.db`）

| 表 | 行数 |
|---|---|
| leagues | 318 |
| teams | 5 619 |
| players | 35 006 |
| 有阵容的球队 | 1 139 / 5 619 |
| matches | 63 738 |
| match_events | 64 644 |
| FT 但无事件 | 36 303 |

## 剩余工作（晚上继续）

1. **阵容**：4 480 支球队还没有球员名单。
   ```bash
   # 服务器上（晚上、单进程）
   cd /www/wwwroot/onefootball
   export PATH=/usr/local/node24/bin:$PATH
   nohup nice -n 10 node scripts/seed-rosters-local.mjs > .data/seed-rosters.log 2>&1 &
   ```
2. **比赛事件**：36 303 场已完赛比赛还没有事件。
   ```bash
   nohup nice -n 10 node scripts/seed-events-local.mjs --workers=1 > .data/seed-events.log 2>&1 &
   ```
   脚本按 `utc_time desc` 排序，先补最近的比赛。
3. 两个脚本都支持断点续跑（meta 表 `seedroster:{teamId}` / `seedev:{matchId}`），中断后重跑即可。

## 限速与 403 教训

- 2026-11-12 深夜在服务器高并发抓取，fotmob 对阿里云出口 IP 返回 403，未缓存页面短暂 502；停止约 5 分钟后自行恢复（已确认当前 200）。
- 因此：**单进程、串行、间隔 0.7–0.9s**，不要开多 worker；一旦日志连续出现 `fetch failed` 或 `403`，立刻停 10 分钟再继续。
- 本机也可以跑（`scripts/seed-*.mjs --db=.data/onefootball.db`），跑完同步数据库即可；但用户要求晚上统一处理。

## 与本次数据无关、但仍未完成的项

- 球员深度数据（percentile 条形图）：上游 `data/playerStats` 从 11-12 16:00 起持续 500，`playerData` 不再返回 `statsSection`，门禁 B5a/B5b/KG1–KG4 与 B2 因此失败（31/38）；上游恢复后重跑门禁即可。
- 联赛页新闻区：fotmob 联赛 payload 无 news 字段，`data/leagueNews` 404，无数据源。
- 球队 History tab、比赛页 About 之外的剩余块、杯赛 `roundName` 英文、EN 模式下少量固定中文文案。
- 5 个音译不理想的球员名（Teddy Sharman-Lowe 等）。
---

# 2026-11-16 复查

## 上游已恢复（本周变化）

- `data/playerData` **重新带上了 `firstSeasonStats.statsSection`**（5 组 40 项百分位统计），球员页深度条形图恢复，门禁从 31 → **35/38**。
- 同时**上游移除了 `firstSeasonStats.heatmap`**：抽查 Haaland(292462)/Reyna(1071179)/门将(1200984) 三名球员，payload 与页面 HTML 里都没有热区数据，也没有独立热区接口（`data/playerHeatmap` 等均 404）。
  - 处理：`components/player/PitchPanel.tsx` 改为「有热区数据才显示『热区』开关」，避免点开是空球场。
- `data/playerStats?id=` 仍 500（不影响，页面已不走它）。

## 门禁剩余 3 项（均为上游数据漂移，非本站 bug）

| 项 | 基线 | 现值 | 原因 |
|---|---|---|---|
| B5a | 41 条统计条 | 40 | 上游统计项少了一项（id 列表已核对，共 40） |
| B7c | 186 个热区格 | 无 | 上游不再下发 `heatmap` |
| B9a | 9 个赛季行 | 10 | 2026/27 赛季开始，生涯多一行 |

建议：把 B7c 改为「无数据时跳过」，B5a/B9a 基线更新为 40/10，并在门禁里记录核对依据。

## 数据回填仍未开始（等晚上）

- teams 5 619 / players 35 008 / 有阵容 1 140 队 / matches 63 745 / events 64 708。
- 待补：4 479 支球队阵容、36 303 场已完赛比赛事件。

---

# 2026-11-16 夜：恢复并跑完（服务器直跑）

用户 m05065：「晚上到了，开始吧，把数据爬下来，跑下来，保存在服务器啊，别保存到mac」。
本次全部在服务器上跑，未下载到本机。

## 怎么跑

新脚本 `scripts/backfill-night.sh`：串行跑「阵容 → 比赛事件」，带 `flock` 防重入，
日志 `.data/backfill.log` / `seed-rosters.log` / `seed-events.log`。

```bash
cd /www/wwwroot/onefootball
setsid nohup ./scripts/backfill-night.sh >/dev/null 2>&1 < /dev/null &
```

为什么串行：两个脚本都写同一个 SQLite，并发写会锁；且 fotmob 对同一出口 IP 的并发敏感
（11-12 的 403 事故）。`seed-rosters-local.mjs` 本次新增 `--workers=N` 并行抓取（写库仍是事务串行）。
两个脚本都加了 `PRAGMA busy_timeout = 8000`。

## 结果（2026-11-17 03:36 跑完）

| 表 | 11-13 暂停时 | 11-17 跑完 |
|---|---|---|
| teams | 5 619 | 5 619 |
| players | 35 006 | **71 804** |
| players 有中文名 | 33 962 | **71 804**（跑完补的，见下） |
| 有阵容的球队 | 1 139 | **2 536** |
| matches | 63 738 | 63 746 |
| match_events | 64 644 | **440 074** |
| FT 但无事件 | 36 303 | **2 712**（覆盖率 92.5%） |
| 数据库文件 | 21 MB | 63 MB |

- 阵容：4 467 支无阵容球队全部尝试完，1 396 支拿到名单、+36 796 人。其余球队上游 `data/teams`
  本身没有 `squad` 字段（低级别联赛普遍如此），不是抓取失败。
- 比赛事件：约 3.1 小时跑完 36 303 场，新增 375 430 条事件。剩余 2 712 场是上游 `matchDetails`
  没有 eventList 的（低级别/极早期比赛），反复重试也拿不到。
- 全程只有 3 次 `fetch failed`，**没有触发 403**（3 worker + `--workers` 并发写事务串行）。

## 中文名回填（新增）

`scripts/seed-rosters-local.mjs` 是纯 Node 脚本，导不进 TS 词典，所以新球员的 `zh_name` 是空的，
会让本地搜索（按 `zh_name LIKE`）搜不到人。新增 `app/api/db/fix-names/route.ts`（仅本机/`INGEST_SECRET`）：

```bash
for i in $(seq 1 10); do
  curl -s "http://127.0.0.1:3100/api/db/fix-names?limit=5000"; echo
done
```

它用 `zhPlayer/zhTeam/zhLeague` 回填空 `zh_name`，8 次调用把 37 840 个空名全部补上（71 804/71 804）。
