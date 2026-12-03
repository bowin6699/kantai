# 上游数据源头与本地镜像清单（2026-11-19）

用户要求（m10543）：热区不做、不要自算，**把数据爬到本地**，并把上游源头确认成文档。
本文档记录：每类数据的主源端点、备用源、本地镜像表、刷新节奏与兜底规则。

## 0. 三条原则

1. **主源是 FotMob**（`https://www.fotmob.com/api/data/*`，经本站 BFF `/api/fm/*` 代理）。
2. **备源是 ESPN**（`site.api.espn.com`），只覆盖它确实有的字段；映射不上就返回 502，**绝不造假**。
3. **本地镜像只做「已经发生过、不会再变」的数据**：比分、事件、赛季积分榜、历史榜单、球员生涯。
   实时态（今天/进行中的比分、事件流）仍走上游。

## 1. 端点 → 镜像对照表

| 数据模块 | 主源端点 | 备源（ESPN 等） | 本地镜像表 | 缓存 |
|---|---|---|---|---|
| 当日赛程比分 | `data/matches?date=` | ESPN `all/scoreboard?dates=` | `matches` | 30s |
| 联赛概览/积分榜 | `data/leagues?id=` | ESPN `soccer/{slug}/standings` | `league_seasons`（历史赛季积分榜）、`leagues` | 5min |
| 联赛完整榜单（76 张） | `data.fotmob.com/stats/{id}/season/{sid}/topstats.json` | 无 | `league_leaders` | 30min |
| 赛季列表/历届冠军 | `data/leagues?id=` 的 `allAvailableSeasons`/`seasons`/`stats.seasonStatLinks` | 无 | `league_season_index` | 30min |
| 球队资料/阵容 | `data/teams?id=` | ESPN `teams/{id}/roster` + `teams/{id}/schedule` | `teams`、`players` | 5min |
| 球员资料/赛季统计 | `data/playerData?id=` | ESPN `athletes/{id}`（无评分/xG） | `players`（基本字段） | 5min |
| 球员生涯/转会/荣誉 | `data/playerData?id=` | 无 | `player_career` | 5min |
| 教练履历 | `data/teams?id=` 的 `overview.coachHistory` | 无 | `coaches`、`coach_seasons` | 5min |
| 比赛详情/事件 | `data/matchDetails?matchId=` | ESPN `summary?event=` | `match_events`、`match_meta` | 20s |
| 球场 | `data/matchDetails` 的 `matchFacts.infoBox.Stadium` | 无 | `venues` | — |
| 主裁判 | `data/matchDetails` 的 `matchFacts.infoBox.Referee` | 无 | `referees` | — |
| 新闻列表/正文 | `worldnews`、`topnews`、`/embed/news/` | ESPN `{league}/news` | `articles`、`news_zh`、`spawn` 缓存 | 5min |
| 中文资讯 | 新浪体育栏目页（`sports.sina.com.cn/global|china`，SEO `<ul>`） | 无（懂球帝 403、虎扑 302） | 不落库（10min 内存缓存） | 10min |
| 转会 | `data/transfers` | 无（ESPN 无转会接口） | 不落库 | 5min |
| 传闻 | `data/rumours` | 无 | 不落库 | 5min |
| 电视转播 | `data/tvguide?country=<alpha-2>` | 无 | 不落库 | 5min（上游 1h） |
| FIFA 排名 | `data/fifaranking` | 无 | 不落库 | 24h |
| 天气 | `data/matchDetails` 的 `weather` | wttr.in `{city}?format=j1` | 不落库 | 30min |
| 赔率 | 无（FotMob 2026-11 起返回 204） | ESPN `scoreboard` 的 `odds[0]`（DraftKings） | 不落库 | 5min |
| 赛前预测 | 无 | 自建 Elo+泊松（`lib/predict.ts`，用本地 6.3 万场） | 不落库 | 内存 |
| 搜索建议 | `search/suggest` | 本地 `search/local`（355 万字符中文库） | 本地库 | 5min |
| 头像/队徽/球场图 | `images.fotmob.com/*`、`images.performgroup.com/*` | 无 | `.data/img`（磁盘缓存） | 7 天 |

## 2. 明确不做的（上游无可用数据）

| 项 | 原因 |
|---|---|
| 球员热区图 | 上游 `heatmap` 返回的 `players` 键是第三方 person id（如 `p108416`），与本地球员 id / 同场出场球员 id **重合 0**，无法归属到人 |
| 自算积分榜/射手榜/生涯 | 用户 m10543：有主源就直接爬，不自算 |
| xG/xGOT/xA、射门图、球员评分 | FotMob 独占（来自 Opta / Stats Perform），无公开替代源 |

## 3. 本地库现状（服务器 `.data/onefootball.db`，2026-11-19）

| 表 | 行数 | 说明 |
|---|---|---|
| `matches` | 63,759 | 2023-01 起全部赛事赛程比分 |
| `match_events` | 440,142 | 进球/黄红牌/换人等，覆盖 93% 已完赛 |
| `teams` | 5,619 | 含中文名 |
| `players` | 71,804 | 含中文名（全量 71,804/71,804） |
| `leagues` | 336 | 含中文名、国家码 |
| `league_seasons` | 1,086 | 60 个联赛的历史赛季积分榜（瘦身 37.7MB） |
| `league_season_index` | 60 个联赛 | 赛季列表 + 历届冠亚军 |
| `league_leaders` | 520 行 / 8.5 MB | 76 张榜单 × 1086 个联赛-赛季（每榜 Top3） |
| `player_career` | 回填中 | 生涯/转会/荣誉瘦身镜像（平均约 2.7KB/人） |
| `coaches` / `coach_seasons` | 641 / 2,331 | 顶级 5 联赛 121 队 |
| `venues` / `referees` / `match_meta` | 142 / 105 / 210 | 比赛页点开过的场次 |
| `articles` / `news_zh` | 317 / 5,886 | 新闻正文与中文标题缓存 |
| `meta` | 43,166 | 各回填任务的断点与计数 |

## 4. 兜底链路（BFF）

```
请求 /api/fm/*
  → fotmob（主源，成功即返回，X-Data-Source: fotmob）
  → ESPN（熔断未跳闸时，X-Data-Source: espn）
  → 本地镜像（data/matches 用 localMatchesByDate；联赛历史赛季用 seasonMirror；榜单用 league_leaders；生涯用 player_career）
  → 页面降级（比赛页 LocalMatch「本地镜像 · 数据截至 …」/ 联赛页「本地存档」/ 球员页「本地存档」）
```

熔断规则（`lib/sources/health.ts`）：连续 3 次真实失败 → 10 分钟内跳过该源。
**只有 403/429/网络异常算失败**；404/5xx 属「上游对不存在资源的正常回应」，记 ok（2026-11-18 曾因此误熔断全站）。
`GET /api/health/sources` 查状态，`?probe=1` 探 ESPN，`?reset=1`（仅本机）清熔断；`FM_FORCE_FAIL=1` 可演练全站降级。

## 5. 回填脚本

| 脚本 | 用途 | 限速 | 断点 |
|---|---|---|---|
| `scripts/seed-fixtures-local.mjs` | 赛程比分 | 1.2 req/s | `seedfx:*` |
| `scripts/seed-rosters-local.mjs` | 球队阵容 | 3 worker × 600ms | `seedroster:*` |
| `scripts/seed-events-local.mjs` | 比赛事件 | 3 worker | `seedev:*` |
| `scripts/seed-history.mjs` | 历史赛季积分榜 | 1 req/s | `seedhs:*` |
| `scripts/seed-leaders.mjs` | 联赛 76 张榜单 | 1–2 req/s | `seedld:*` |
| `scripts/seed-careers.mjs` | 球员生涯 | 1–2 req/s | `seedpc:*` |
| `scripts/seed-coaches.mjs` | 教练履历 | 1 req/s | `seedcoach:*` |
| `scripts/seed-venues.mjs` | 球场/裁判 | 1 req/s | `seedvenue:*` |

**限速红线**：持续 >3 req/s 或集中下载大文件（`data/leagues` 0.6–1.1MB）会触发 CloudFront/WAF 403，实测停 5 分钟自动恢复。
