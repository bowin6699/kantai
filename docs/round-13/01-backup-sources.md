# 备用数据源：ESPN + 本地镜像（2026-11-18）

## 1. 结论先说

ESPN **不能**覆盖我们现在用到的全部接口。

| 我们的接口 | 用途 | ESPN | 说明 |
|---|---|---|---|
| `data/matches?date=` | 首页/赛程列表 | ✅ | `all/scoreboard?dates=YYYYMMDD`，一次拿到当天全部联赛 |
| `data/matchDetails` | 比赛页（阵容/事件/统计/xG/射门图/热区） | ⚠️ 部分 | 有 boxscore、rosters、scoringPlays、odds、lastFiveGames；**没有 xG、射门图、热区、球员评分、动量、天气** |
| `data/leagues` | 联赛页（积分榜/赛程/射手/转会） | ⚠️ 部分 | 积分榜有；转会、球员榜、赛季列表没有 |
| `data/teams` | 球队页（阵容/赛程/荣誉/教练） | ⚠️ 部分 | roster 有 `athletes` + `coach`；荣誉、教练履历、转会没有 |
| `data/playerData` | 球员页（生涯/赛季统计） | ⚠️ 部分 | `common/v3/.../athletes/{id}` 有基本资料；生涯逐年、评分、热区没有 |
| `data/tvguide` | 电视转播（全球 43 个地区） | ❌ | ESPN 的 `broadcasts` 只覆盖美国少量场次，没有按国家列表 |
| 天气（比赛页） | 温度/天气 | ❌ | ESPN 的 summary 没有天气字段 |
| `data/fifarankings/*` | FIFA 排名 | ❌ | 用 FIFA 官方 `api.fifa.com/v3/calendar/matches` 或自算，不能靠 ESPN |
| `worldnews` / `topnews` | 新闻列表 | ✅ | 每个联赛固定 6 条，合并 7 个 feed 后 24 条，标题走我们的翻译管线 |
| `data/transfers` / `data/rumours` | 转会/传闻 | ❌ | ESPN 的 transfers API 是 404 |
| `data/search/suggest` | 搜索 | ❌ | 我们已有本地中文库，不依赖上游 |

**能靠 ESPN 撑住的**：比分、赛程、积分榜、球队名单+教练、新闻、赔率、部分交锋。
**必须另找源的**：xG/射门图/热区/评分（只有 Opta 系才有）、电视转播、天气、FIFA 排名、转会传闻、球员生涯数据。

## 2. 已经实现了什么

兜底链路（`/api/fm/*` 代理层，组件零改动）：

```
fotmob  →  ESPN  →  本地 SQLite 镜像（6.3 万场赛程 / 44 万条事件）
```

### 新增文件

- `lib/sources/espn.ts` —— ESPN 适配器，产出**与 fotmob 同构**的 JSON：
  - `espnMatchesByDate(date)`：`all/scoreboard` → `FmMatchesResponse`；联赛 id 从 `event.uid`（`s:600~l:19483~e:...`）解析；球队按名字匹配我们库里的 fotmob id，匹配不上给负数 id 并附 `/search?q=` 链接。
  - `espnNews()`：合并 `all/eng.1/esp.1/uefa.champions/ger.1/ita.1/fra.1` 七个 feed，按时间排序去重，默认 24 条。
  - `espnStandings(slug)`：`apis/v2/.../standings` → `FmTableRow[]`（**已写好，还没接到路由**）。
  - `espnMatchSummary(eventId)`、`espnLeagueByName(name)`。
- `lib/sources/health.ts` —— 每个源的健康状态 + 熔断：连续 3 次失败 → 熔断 10 分钟，期间直接走备用源；成功清零；状态写内存 + `meta` 表（`health:fotmob` / `health:espn`）。成功路径做了写入节流（只在状态变化或超过 5 分钟时落库）。
- `lib/sources/local.ts` —— 本地镜像兜底：`localMatchesByDate()` 按日期查 `matches`，`localMatchExists()` 判断比赛页能否降级。
- `components/match/BackupMatch.tsx` —— ESPN 比赛页（负数 id），只展示对阵/比分/场地 + 「备用数据源 · ESPN」提示。
- `components/match/LocalMatch.tsx` —— 本地镜像比赛页（正数 id 且 fotmob 失败时），展示比分、联赛、轮次、事件列表 + 「本地镜像 · 数据截至 …」。
- `app/api/health/sources/route.ts` —— `GET /api/health/sources`，`?probe=1` 真探一次 ESPN，`?reset=1`（仅本机）清熔断。

### 改动的文件

- `app/api/fm/[...path]/route.ts`：`data/matches` 与 `worldnews/topnews` 在 fotmob 失败时切 ESPN；`data/matches` 再失败切本地镜像；响应头加 `X-Data-Source: fotmob|espn|local`。
- `app/match/[matchId]/[[...tab]]/page.tsx`：负数 id → `BackupMatch`；fotmob 抛错且本地有这场 → `LocalMatch`；都没有才 404。
- `components/match/LeagueSection.tsx`：联赛 id ≤ 0（备用源）时链接不可点，避免 404。
- `lib/fotmob.ts`：新增 `FM_FORCE_FAIL=1` 运维开关（整体模拟主源故障）。

## 3. 实测记录（2026-11-18，服务器上跑的）

| 验证 | 结果 |
|---|---|
| `/api/health/sources?probe=1` | `ok:true, ms:1156, leagues:9, matches:28` |
| 强制 ESPN：`/api/fm/data/matches?date=20261118&__src=espn` | `X-Data-Source: espn`，9 个联赛 / 28 场，队名已尽量映射（`Portugalete → 4701`） |
| 强制 ESPN 新闻：`worldnews?lang=zh&__src=espn` | 24 条，标题已中文化（如「美国国家男子足球队球员评分：普利西奇获9分…」） |
| 备用比赛页 `/match/-401928518` | 200，显示「备用数据源 · ESPN」+ 比分 + 场地 |
| `FM_FORCE_FAIL=1` 全站演练 | matches/news 自动切 ESPN（`X-Data-Source: espn`），首页 200，比赛页降级到「本地镜像」，熔断状态 `trips:1` |
| 恢复后 | 清 `health:*` + 重启，`X-Data-Source` 回到 `fotmob`，`fails:0` |

## 4. 运维手册

```bash
# 看两个源的健康状态（?probe=1 会真的探一次 ESPN）
curl -s http://127.0.0.1:3100/api/health/sources?probe=1 | jq

# 清熔断（只允许本机来源）
curl -s "http://127.0.0.1:3100/api/health/sources?reset=1" | jq

# 本机强制走备用源（排查用；外网不生效）
curl -s "http://127.0.0.1:3100/api/fm/data/matches?date=20261118&__src=espn"

# 整体模拟主源故障（验证兜底是否真的接管，测完记得设回 0）
export FM_FORCE_FAIL=1 && pm2 restart onefootball --update-env
# 注意：--update-env 会把变量写进 pm2 进程环境，恢复时必须显式设回 0 再 restart
export FM_FORCE_FAIL=0 && pm2 restart onefootball --update-env
```

## 5. 还没做的（下一步）

优先级从高到低：

1. **联赛页兜底**：`espnStandings` 已写好，还差「fotmob 联赛 id → 联赛英文名（本地 `leagues` 表）→ ESPN slug（220 个联赛的 dropdown）」这条映射接到 `data/leagues` 上。
2. **球队页兜底**：ESPN `teams/{id}/roster` 有 `athletes` + `coach`，映射到 `data/teams` 的阵容结构。
3. **天气**：fotmob 没有备用，改用 `wttr.in`（阿里云实测 200 / 1.8s，`format=j1` 有温度/描述/湿度/风速；英文描述需映射中文），按球场城市取。
4. **中文新闻/转播**：`zhibo8.cc`（实测 200，页面含 35 处 CCTV5、19 处咪咕）可做「中国区哪个平台播」的备用；`dongqiudi/hupu/sina` 可做中文新闻源——但要注意版权，只做摘要+跳转。
5. **赔率**：ESPN 的 odds 接口可用（`sports.core.api.espn.com/.../odds`，33KB）。
6. **历史数据**：`football-data.co.uk`（CSV，含赔率）、`openfootball`（jsDelivr 镜像）、`FIFA api` 作为历史/排名补充。

**不打算做的**：xG、射门图、热区、球员评分。这些只有 Opta 系（Stats Perform）能出，没有免费源；硬造就是假数据。
