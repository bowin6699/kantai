# 13-07 教练 / 球场 / 裁判 独立页

日期：2026-11-18　提交：`b32782b feat: 教练/球场/裁判独立页…`

用户清单第 12 项。上游**没有**教练/球场/裁判的独立接口（`data/coach?id=`、`data/referee?id=` → 404；`data/stadium?id=`、`data/team?id=` → 502），只能从已有的球队/比赛详情里攒档案，再用本地库聚合成页面。

## 1. 数据来源

| 实体 | 来源字段 | 主键 |
|---|---|---|
| 教练 | `data/teams?id=` 的 `overview.coachHistory[]`（`id/name/season/leagueId/leagueName/win/draw/loss/pointsPerGame/winPercentage`） | 上游教练 id |
| 球场 | `data/matchDetails` 的 `content.matchFacts.infoBox.Stadium`（`name/city/country/lat/long/capacity/surface`） | **上游无 id**，用 `slug(name)|slug(city)` 归一化 |
| 裁判 | 同上的 `content.matchFacts.infoBox.Referee`（`id/text/countryCode/country/imgUrl/leagueId/leagueName/stats[]`） | 上游裁判 id |

## 2. 新增

- `lib/coachDb.ts`：`coaches`、`coach_seasons`（惰性建表 + 索引，事务批量 upsert，幂等）；`upsertTeamCoachHistory / getCoach / listCoachSeasons / listCoachTeams / countCoaches`。
- `lib/venueDb.ts`：`venues`、`referees`、`match_meta`（复用 `lib/db.ts` 的 `getDb()/transaction()/getMeta()/setMeta()`，没有另开连接）；`upsertMatchMeta / getVenue / getReferee / listVenueMatches / listRefereeMatches / listVenueTeams / refereeStatsSummary`。裁判场均出牌由 `stats_json` 的 `matches/yellowCards/redCards` 现场换算。
- `app/coach/[id]/page.tsx`：hero（中文名 `zhPlayer`、国籍 `zhCountryOrCode`、最近执教球队）+ 6 格汇总（场次/胜/平/负/胜率/场均积分）+ 执教球队 + 赛季表。
- `app/stadium/[id]/page.tsx`：hero（`zhStadium`/`zhCity`/`zhCountryOrCode`）+ 信息卡（容量/草皮/城市/国家）+ 常驻主队 + 已完赛 12 场 / 未开始 8 场。
- `app/referee/[id]/page.tsx`：hero（`zhReferee`）+ 信息卡（国家/常驻联赛/执法场次/场均出牌/黄牌/红牌）+ 最近执法与未开始比赛。

## 3. 接线

- `app/teams/[id]/[[...tab]]/page.tsx`：拿到 payload 后 try/catch `upsertTeamCoachHistory`（`lastLineupStats.coach` 匹配时补国籍）。
- `components/team/TeamInfoPanels.tsx`：有 `id` 的教练名链到 `/coach/{id}`（无 id 保持纯文本）。
- `app/match/[matchId]/[[...tab]]/page.tsx`：try/catch `upsertMatchMeta(matchId, infoBox.Stadium, infoBox.Referee)`，把返回的 `venueId`/`refereeId` 传给 `components/match/AboutMatch.tsx`；球场名 → `/stadium/{venueId}`、主裁判 → `/referee/{refereeId}`。
- 回填脚本：`scripts/seed-coaches.mjs`（默认顶级联赛 5 个联赛 121 队）、`scripts/seed-venues.mjs`（按 `matches` 里还没有 `match_meta` 的已完赛比赛，1 req/s、403/429 退避、断点续跑）。

## 4. 验收

- `npx tsc --noEmit` → 0 错误；`eslint` → 0 error（warning 与既有代码同源）。
- 服务器回填：教练 `--onlyTop=5` → **121 队 / 641 位教练 / 2 331 条赛季记录**（292s，`rawBytes 69MB`）；球场裁判 `--limit=4` → `venues=4 referees=4 match_meta=4`，后台 `--limit=2000` 继续跑。
- 页面（生产）：`/coach/24011` 200（米克尔·阿尔特塔，258 场 158 胜 48 平 52 负，61% 胜率，2.06 场均积分，8 个赛季）；`/stadium/1` 200（阿诺斯韦尔体育中心，18,000 人 / 天然草 / 金斯托沃恩）；`/referee/1001078005` 200；`/match/6375172` 页内出现 4 个 `/stadium|/referee` 链接。
- 生产门禁 **38/38 exit=0（54.0s）**。
- 截图：`docs/round-13/coach.png`、`coach-m.png`、`stadium.png`、`referee.png`。

## 5. 已知限制

- 页面只读本地镜像：没被回填、也没被浏览过的教练/球场/裁判会 404 或空态；球场与裁判走「比赛页浏览即落库」+ 夜间脚本回填（1 req/s，4 万场约 11 小时）。
- 低级别联赛上游 `infoBox` 常整段缺失（Stadium/Referee 都没有），脚本仍写 `match_meta` 标记「已处理」，页面用空态兜底，不拿 0 冒充。
- 裁判 `stats` 是上游「联赛 + 赛季」口径，不是生涯累计；`img_url` 已入库但暂未展示。
- 历史教练没有国籍（上游只给现任），存 NULL 不显示；hero 用「最近执教 {season}」而不是「当前球队」，因为镜像可能落后于赛季进度。
