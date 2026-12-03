# Round 7 · 球队页 / 比赛页内容块

> 范围：只复用现有 `/api/fm/data/teams?id=`、`/api/fm/data/matchDetails?matchId=` 代理，未新增上游接口；所有数据均来自真实 payload，无占位/造数。
>
> 文件边界：`components/team/*`、`app/teams/[id]/[[...tab]]/page.tsx`、`components/match/*`、`app/match/[matchId]/[[...tab]]/page.tsx`、本文件。

## 1. 结论

| 内容块 | 页面 | 数据来源 | 状态 |
| --- | --- | --- | --- |
| 评分最高（Top rated） | 球队页 overview | `overview.topPlayers.byRating.players` | ✅ 已实现 |
| 教练历史 | 球队页 overview | `overview.coachHistory` | ✅ 已实现（替换原「主教练」单条） |
| 关于比赛（About the Match） | 比赛页 summary 底部 | `content.matchFacts.infoBox` + `content.weather` | ✅ 已实现（升级原「比赛信息」InfoBox） |
| 赛事文字简介 | 比赛页 | 无对应字段 | ⏭ 跳过 |

`matchDetails` 里没有独立的赛事简介文本；`preReview` / `postReview` 是英文新闻列表（各 8 条），不属于「关于比赛」聚合信息，故未采用。其余场地、裁判、观众、天气字段均存在，已进入信息卡。

## 2. 真实 payload 探测

探测命令（本地 dev，全部 200）：

```bash
curl -s 'http://localhost:3000/api/fm/data/teams?id=10260'
curl -s 'http://localhost:3000/api/fm/data/teams?id=10176'
curl -s 'http://localhost:3000/api/fm/data/matchDetails?matchId=5868129'
curl -s 'http://localhost:3000/api/fm/data/matchDetails?matchId=5868138'
```

### 2.1 球队页（曼联 10260，payload 约 866 KB）

`overview.topPlayers`：

```jsonc
{
  "byRating": {
    "players": [
      { "id": 422685, "name": "Bruno Fernandes", "rank": 9,  "value": 7.59,
        "stat": { "name": "rating", "value": 7.59, "format": "fraction", "fractions": 2 } },
      { "id": 1292810, "name": "Kobbie Mainoo", "rank": 30, "value": 7.41 },
      { "id": 696365, "name": "Marcus Rashford", "rank": 54, "value": 7.29 }
    ]
  },
  "byGoals": { "...": "..." },
  "byAssists": { "...": "..." }
}
```

- 每个子榜固定 3 人，`value` 即评分；`rank` 是**联赛内**总排名（9 / 30 / 54），不是队内排名，因此在队内榜单里不展示，仅按 `value` 降序。
- `coachHistory` 共 20 条（2013/2014 → 2026/2027，上游升序）；条目字段：`id / name / season / leagueId / leagueName / win / draw / loss / pointsPerGame / winPercentage`。同一赛季可能有多名教练（如 2025/2026 的 Amorim 与 Carrick），所以 key 不能只用 season。
- `venue` 另有 `widget`、`statPairs`，已由原有「球队信息」块消费，本轮未改。

### 2.2 比赛页（Valencia 0-3 Real Madrid，5868129，约 290 KB）

`content.matchFacts.infoBox`：

```jsonc
{
  "Match Date": { "utcTime": "2026-11-07T20:00:00.000Z" },
  "Tournament": { "id": 87, "leagueName": "LaLiga", "roundName": "12" },
  "Stadium": { "name": "Estadio de Mestalla", "city": "Valencia", "country": "Spain",
               "capacity": 49430, "surface": "grass" },
  "Referee": { "text": "Francisco José Hernández Maeso", "countryCode": "ESP" },
  "Attendance": 47914
}
```

`content.weather`：

```jsonc
{ "temperature": 16, "windSpeed": 4, "windDirectionCardinal": "NNW",
  "relativeHumidity": 89, "cloudCover": 71, "precipitation": 0,
  "description": "Partly Cloudy", "localizedKey": "weather_condition_partly_cloudy",
  "apiUsed": "current" }
```

### 2.3 缺失数据边界

- 未来场 5868138（Rayo vs Valencia）：`weather` 为预报（14°C / 局部多云 / 湿度 63），`Referee.text` 为空串、`Attendance` 为 `null`；已逐项 guard，空字段不会生成空单元格。
- Baden（团队 id 10176）：`overview.coachHistory` 不存在（`None`），但 `topPlayers.byRating` 仍有 3 人；用于验证「教练历史整块不渲染、Top rated 正常显示」。

## 3. 实现内容

### 3.1 球队页「评分最高」

- 新增 `components/team/TopRated.tsx`：
  - `pickTopRated(players, limit = 5)`：过滤缺 `id / name / value` 的条目，按 `value` 降序，最多 5 人。
  - `TopRated({ players })`：`rounded-[8px]` 边框卡片，行高 34px，头像 22px，`zhPlayer(name)`，右侧评分徽标（`toFixed(2)`；≥7.5 用 `--color-brand`，≥7 用 `--color-brand-mid`，其余 `--fm-ink-4`）。
  - 组件本身不渲染标题；数据为空时返回 `null`。
- `components/team/types.ts` 补充 `TeamTopPlayer` / `TeamTopPlayers`，`TeamPayloadData.overview.topPlayers`。
- `app/teams/[id]/[[...tab]]/page.tsx`：在「队内射手」之后、空赛程提示之前渲染 `<Head>评分最高</Head>` + `<TopRated>`；无数据时标题与卡片都不出现。

### 3.2 球队页「教练历史」

- `components/team/TeamInfoPanels.tsx` 的 `CoachStats` 改为 `CoachHistory`：
  - 标题「教练历史」，右侧「N 季」；表头「赛季 / 教练 / 场次 / 胜率」。
  - 全量按 season 降序；场次 = 胜 + 平 + 负；胜率优先用 `winPercentage`，否则用胜场/场次计算。
  - 同赛季多教练用 `season + id/name + index` 作 key；最新一行胜率用品牌色。
  - `zhPlayer(name)` 处理教练名（`zhPlayers` 目前只收录球员译名，教练名会回退为上游拉丁名；不硬编码英文，且文件边界不允许改 `lib/zhPlayers.ts`）。
  - 无 `coachHistory` 或全为空名时整块返回 `null`。
- 页面把原 `<CoachStats>` 调用替换为 `<CoachHistory>`。

### 3.3 比赛页「关于比赛」

- 新增 `components/match/AboutMatch.tsx`，导出 `MatchWeather` 与 `AboutMatch({ info, weather })`：
  - 单元格：赛事（`zhLeague` + 第 N 轮）、开球（固定北京时间）、球场（name · city）、场地（grass→天然草等）、容量、主裁判（仅非空）、上座（仅非 null）、天气（描述中文化 + °C）。
  - 2 列栅格 `grid-cols-1 sm:grid-cols-2`，每格 `rounded-[8px]` + `--fm-hover` 背景；移动端单列。
  - `apiUsed === "forecast"` 时标签为「天气预报」，否则「天气」；表头右侧展示湿度（有值时）。
  - 天气描述支持 `description` 与 `localizedKey` 两种来源；未知英文描述不会硬塞进中文卡片，只保留温度。
  - 所有字段都缺失时整块返回 `null`。
- `app/match/[matchId]/[[...tab]]/page.tsx`：用 `<AboutMatch>` 替换原 `<InfoBox>`；`content` 类型不含 `weather`，在页面局部转型为 `{ weather?: MatchWeather }`，未改 `lib/`。
- `components/match/EventTimeline.tsx`：删除迁移后的 `InfoBox` 及其 `MatchInfoBox` 类型 import；时间线组件本身不变。
- 说明：原「比赛信息」块已覆盖球场/裁判/上座/赛事/开球，本轮不是重复堆叠，而是把它迁到独立组件并补充**场地 + 天气**、更名「关于比赛」；旧块没有天气字段。

## 4. 验证结果

### 4.1 静态检查

```text
$ env -u NODE_OPTIONS npx tsc --noEmit
（无输出，0 错误）

$ env -u NODE_OPTIONS npx eslint \
    components/team/TopRated.tsx components/team/TeamInfoPanels.tsx \
    components/team/types.ts components/match/AboutMatch.tsx \
    components/match/EventTimeline.tsx \
    'app/match/[matchId]/[[...tab]]/page.tsx' \
    'app/teams/[id]/[[...tab]]/page.tsx'
✖ 1 problem (0 errors, 1 warning)
```

唯一 warning 是球队页原有的 `<img>`（`@next/next/no-img-element`），非本次新增。另：球队页原有的 `Date.now()` 会被 `react-hooks/purity` 判错（仓库其他页面同样如此），已在该行加定向 `eslint-disable-next-line`（服务端组件，按请求取一次时间），保证改动文件 0 error。

### 4.2 HTTP 与 SSR 内容

```text
/teams/10260/overview  -> 200
/teams/10260           -> 200
/match/5868129         -> 200
```

HTML 命中（服务端渲染，非客户端水合后才出现）：

```text
teams/10260/overview:  评分最高 ×2   教练历史 ×2   「20 季」
                       布鲁诺·费尔南德斯、梅努、拉什福德、7.59 / 7.41 / 7.29
teams/10260:           评分最高 ×2   教练历史 ×2   「20 季」
match/5868129:         关于比赛 ×2   西甲 · 第 12 轮   11月8日 04:00
                       Estadio de Mestalla · Valencia   天然草
                       49,430 人   47,914 人   Francisco José Hernández Maeso
                       局部多云 · 16°C   湿度 89%
```

边界验证：

```text
/teams/10176/overview -> 200；评分最高 ×2，教练历史 ×0（Baden 无 coachHistory）
/match/5868138        -> 200；关于比赛 ×2，「天气预报」+ 14°C，无主裁判/上座单元格
```

### 4.3 dev 日志

- 本轮开始时 dev 日志 36 行；包含 `/teams/10260`、`/match/5868129`、Baden、未来场在内的页面请求均返回 200，未产生新的 ERROR 栈，新增内容仅为既有模式的图片代理 warning（`[api/img] 502 ... upstream responded 403`）。
- 日志中另有并行 Agent 改动引起的 `LeaguePanels.tsx` 重复 import 报错、历史 `TypeError: fetch failed`，均不来自本轮文件；本轮改动的球队页/比赛页请求无新异常栈。

### 4.4 截图

桌面 1280×900、dsf 2、全页：

![球队页：评分最高 + 教练历史](./team-overview.png)

![比赛页：关于比赛](./match-about.png)

## 5. 未做 / 后续

- **未做赛事文字简介**：payload 无该字段；`preReview` / `postReview` 为英文新闻列表，不纳入聚合卡。
- **未做按进球/助攻的 Top rated**：`byGoals` / `byAssists` 有数据，但本轮需求是「评分最高」；如后续要扩，可复用 `TopRated` 的卡片样式。
- **教练名未强制中文化**：受 `lib/zhPlayers.ts` 边界限制，且该文件只维护球员译名；教练名走 `zhPlayer` 回退，保持上游姓名，不伪造译名。
- 未新增上游接口、未改 `db/`、`app/api/`、`components/league/*`、`components/home/*`。