# Round 1 需求书 · P8 球员深化

> 项目：`/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone`（Next.js 16 / React 19 / Tailwind 4）
> 品牌：一个足球 OneFootball，中文界面。dev server 已在 `:3000` 运行，**不要重启**。
> 本文所有结论均来自本轮实测（2026-11-11，样本 `1071179 Giovanni Reyna` / `1200984 Filip Jørgensen` 门将 / `1408580 Joaquín Panichelli` / `2141047 Timeo Raffourt` 无数据球员）。

---

## 一、现状（实测）

### 1.1 已有能力

| 区块 | 现状 |
| --- | --- |
| Hero | 头像 `PlayerAvatar`（403 → 首字母降级，实测显示「G」）、姓名、队徽+球队、位置、队长标 |
| 属性表 | `playerInformation` 两列网格，7 行（身高/号码/年龄/惯用脚/国籍/身价/合同到期） |
| 近期比赛 | `recentMatches.slice(0, 10)`，10 行，日期+主客+对手+联赛+比分+评分，可点进 `/match/{id}` |
| 技术特点 | `traits.items` 6 个百分位胶囊 |
| 生涯与荣誉 | `trophies.playerTrophies` 聚合 ×N + `careerHistory.careerItems.senior.teamEntries` 球队履历 |
| 赛季与赛事 | `statSeasons` 只渲染「赛季 → 赛事名胶囊」，**无任何数字** |

### 1.2 缺什么（本轮要解决的）

1. **`[[...tab]]` 是摆设**：`PlayerPage` 只解构 `{ id }`，`/players/1071179/stats`、`/matches`、`/bogus` 全部返回 200 且渲染完全相同的页面；`tab` 参数被丢弃。
2. **「赛季与赛事」是空壳**：只有赛事名，没有任何场次/进球/评分；而真实数据 `careerHistory.careerItems.senior.seasonEntries` 里每个赛季都有 `appearances/goals/assists/rating.rating` 和逐赛事 `tournamentStats`，**完全没被使用**。
3. **身价只用了一个数字**：属性行写死「身价 €10.4m」，而 `marketValues.values` 有 **66 个时间点**（2019-12 → 2026-11，峰值 €5025 万），零使用。
4. **深度统计全丢**：`firstSeasonStats.statsSection` 有 **5 组 41 项**统计，每项带 `statValue`/`per90`/`percentileRank`/`percentileRankPer90`（同位置百分位），零使用。
5. **射门图 / 热区图全丢**：`firstSeasonStats.shotmap`（13 次射门，含 `x/y/expectedGoals/eventType`）、`heatmap.coordinates`（466 个点，坐标系 105×68）零使用。
6. **比赛列表被硬切到 10 场**：真实有 46 场，且没有按赛事筛选。
7. **伤病信息零使用**：`injuryInformation` 有值时不展示。
8. **位置分布零使用**：`positionDescription.positions[].occurences`（AM 11 / CM 5 / DM 1 / LM 1 / RW 1）未展示。

### 1.3 数据结构摘要（只记字段名，勿凭猜测写代码）

```
playerData?id=1071179            (200, 111 KB)
  id name birthDate.utcTime contractEnd.utcTime isCoach isCaptain gender status
  primaryTeam{teamId,teamName}
  positionDescription.primaryPosition{label,key}
  positionDescription.positions[]{strPos{label,key}, strPosShort{label,key},
                                  occurences(注意拼写), position, isMainPosition, pitchPositionData}
  injuryInformation{ name, key, expectedReturn{expectedReturnFallback,...}, lastUpdated.utcTime } | null
  playerInformation[]{title, value{fallback|numberValue|dateValue}}
  mainLeague{ leagueId, leagueName, season, stats[]{title, localizedTitleId, value} }
  statSeasons[]{ seasonName, tournaments[]{name, tournamentId, entryId, hasDeepStats} }   ← 无数字
  recentMatches[]{ id, teamId/teamName, opponentTeamId/opponentTeamName, isHomeTeam,
                   matchDate.utcTime, leagueId, leagueName, homeScore, awayScore,
                   minutesPlayed, goals, assists, yellowCards, redCards,
                   ratingProps.rating(string), playerOfTheMatch, onBench, playedInMatch }
  matchFilters{ teams[]{teamId,name,leagueIds[]}, leagues[]{leagueId,name,teamIds[]} }
  careerHistory.careerItems{
     "senior"|"national team"|"national team youth"|"youth": {
        teamEntries[]{ teamId, team, startDate, endDate, active, appearances, goals, assists, transferType{text,localizationKey} },
        seasonEntries[]{ seasonName, teamId, team, appearances, goals, assists,
                         rating{rating}, tournamentStats[]{ leagueId, leagueName, seasonName,
                         tournamentId, isFriendly, appearances, goals, assists, rating{rating} } }
     }}
  traits{ key, title, items[]{ key, title, value(0..1) } }
  trophies{ playerTrophies[]{teamId,teamName,tournaments[]{leagueName,seasonsWon[]}}, coachTrophies }
  marketValues.values[]{ date, value, currency:"EUR", lowerBound, upperBound,
                         teamId, teamName, isPeriodStart }        ← 66 点
  nextMatch{ matchId, homeName, awayName, matchDate, leagueName, venue }
  firstSeasonStats{                     ← 部分球员为 {}（见 2141047）
     topStatCard.items[]{ localizedTitleId, title, statValue, per90, percentileRank, percentileRankPer90, statFormat }
     statsSection.items[]{            ← 5 组
        display:"stats-group", title, localizedTitleId,
        items[]{ localizedTitleId, title, statValue, per90, percentileRank, percentileRankPer90, statFormat }
     }
     shotmap[]{ x, y, expectedGoals, eventType(Goal|Miss|AttemptSaved|Post), shotType(Header|RightFoot|LeftFoot),
                situation, box, min, matchId, matchDate, homeTeamName, awayTeamName, homeScore, awayScore }
     keeperShotmap[]{ 同上，但语义是「该门将面对的射门」，playerName 为对方球员 }
     heatmap.coordinates[]{ x, y }     ← 105×68 坐标系
  }
```

---

## 二、数据可用性结论

| 数据 | 接口/字段 | 可用性 | 备注 |
| --- | --- | --- | --- |
| 球员基础属性 | `playerData.playerInformation[]` | ✅ 可用 | 7 项；无数据球员只有 4 项 |
| 关键数据（本赛季） | `playerData.mainLeague.stats[]` | ✅ 可用 | 8 项（门将 7 项，标题不同：`goals_conceded`/`saved_penalties`） |
| 关键数据的赛季标签 | `mainLeague.season` + `mainLeague.leagueName` | ✅ 可用 | **不要硬写「本赛季」**：`1408580` 的 `season` 是 `2025/2026` |
| 深度统计百分位 | `firstSeasonStats.statsSection.items[]` | ✅ 可用 | 5 组 41 项，`percentileRank` 0–100；只覆盖主联赛最近有数据赛季 |
| 深度统计顶卡 | `firstSeasonStats.topStatCard.items[]` | ✅ 可用 | 6 项，与 key stats 重叠，**不单独做模块** |
| 射门图 | `firstSeasonStats.shotmap[]` | ✅ 可用 | 13 次（`1071179`）；含 `expectedGoals` |
| 门将面对射门 | `firstSeasonStats.keeperShotmap[]` | ✅ 可用 | 56 次（`1200984`）；`playerName` 是**对方**球员 |
| 球员热区 | `firstSeasonStats.heatmap.coordinates[]` | ✅ 可用 | 466 点；`x` 0–105、`y` 0–68 |
| 赛季数据表 | `careerHistory.careerItems.<组>.seasonEntries[]` | ✅ 可用 | 俱乐部 9 行、国家队 12 行；**同一赛季可有多行**（2023/2024 有 Forest + Dortmund 两支） |
| 逐赛事明细 | `seasonEntries[].tournamentStats[]` | ✅ 可用 | 场次/进球/助攻/评分 |
| 球队履历 | `careerItems.senior.teamEntries[]` | ✅ 可用 | 含 `transferType.text`（on loan / back from loan） |
| 奖杯 | `trophies.playerTrophies[]` | ✅ 可用 | 现有实现已用，迁移即可 |
| 身价曲线 | `marketValues.values[]` | ✅ 可用 | 66 点，`currency` 全 EUR |
| 位置分布 | `positionDescription.positions[].occurences` | ✅ 可用 | **字段名是 `occurences`（上游拼写错误），不是 `occurrences`** |
| 当前伤病 | `injuryInformation` | ✅ 可用（仅当前） | 单对象，`name` + `expectedReturn.expectedReturnFallback` + `lastUpdated.utcTime` |
| **伤病史（历史时间线）** | — | ❌ **不可用** | 上游只给一条当前伤病，无历史数组；`teamData.squad[].injury` 也只有 `{id, expectedReturn}` |
| **逐赛季联赛深度数据** | `data/leagueseasondeepstats?id=..&season=..&type=players&stat=..` | ❌ **不可用** | 实测 4 次（47/53 × 2026/2027、2025/2026）均 `statsData: []`，只回 `seasons[]`/`statsList[]` 元数据 |
| **逐赛季球员统计** | `data/playerStats?playerId=&seasonId=` | ❌ **不可用** | 返回字面量 `null`（试过 `seasonId=2025/2026`、`2026/2027`、数字 `37298`、`isFirstSeason=true/false`）；`data/playerSeasonStats` 直接 404 |
| 其它赛季的深度统计 | — | ❌ **不可用** | `firstSeasonStats` 只给主联赛最近一季，没有按 season 的入口 |
| 球员照片 | `images.fotmob.com/pictures/players/100x100/{id}.png` | ❌ 403 | 实测 `1071179` → 403；必须首字母降级 |

**结论**：本轮「赛季数据表」只能用 `seasonEntries` 的 4 个指标（出场/进球/助攻/评分），**拿不到**每赛季的 xG、传球等深度数据；「伤病史」只能做**当前伤病提示**，不做历史时间线。

---

## 三、需求清单

### 3.0 全局硬性约束（第 2 棒必须遵守）

**允许改动的文件（白名单，超出即返工）**

- 修改：`app/players/[id]/[[...tab]]/page.tsx`
- 新建：`components/player/**`（本轮新建该目录）
- 禁止改：`lib/**`、`app/layout.tsx`、`components/layout/**`、`app/globals.css`、`app/api/**`、`components/team/**`、`components/match/**`、`components/ui/**`、其它任何页面或脚本
- 可以 `import` 现有模块：`@/lib/fotmob`（`fm` / `teamLogo`）、`@/components/team/PlayerAvatar`、`@/components/team/types`（只读复用类型）

**编码与技术约束**

1. 颜色只能用 CSS 变量：`var(--fm-ink)` `var(--fm-ink-2)` `var(--fm-ink-3)` `var(--fm-ink-4)` `var(--fm-card)` `var(--fm-line)` `var(--fm-line-soft)` `var(--fm-hover)` `var(--color-brand)` `var(--color-live)`。
   不使用 `--color-brand-mid`、不使用任意 hex/rgb 字面量；图形透明度用 SVG `opacity` 属性或 Tailwind `opacity-*`，不要新建颜色。
2. 服务端组件不得出现 `onClick/onChange/useState/useEffect`；任何交互（筛选、切换、展开、hover tooltip）必须落到 `"use client"` 子组件，`page.tsx` 保持纯服务端。
3. `page.tsx` 只调用一次 `fm<PlayerData>('data/playerData?id=' + id)`（`revalidate: 3600`），四个 tab 共用同一份 payload，**不许按 tab 额外请求接口**。
4. 类型：`components/team/types.ts` 的 `PlayerData` 缺 `firstSeasonStats`/`mainLeague`/`seasonEntries`/`occurences`。在 `components/player/types.ts` 内重新声明扩展类型（不要把新类型塞进 `components/team/`），`page.tsx` 处用一次类型断言接入。
5. 所有球员图片一律经 `PlayerAvatar`（内部已做 403 → 首字母降级），**不得**直接 `<img src={playerImage(...)}>`。
6. 校验：`env -u NODE_OPTIONS npx tsc --noEmit` 必须 0 报错；`npx eslint` 对新增文件 0 error。
7. 禁止 `next build`、禁止删除 `.next`、禁止重启 dev server。
8. 每个新模块根节点必须带 `data-p8="<id>"`，可量化元素带 `data-p8-item`（用于第 3/4/5 棒探针验收）。约定见 §五。

---

### P8-S1 · 路由分页骨架

**要做什么**：让 `[[...tab]]` 真正生效。球员页拆成 4 个 tab：`overview` 概览 / `stats` 数据 / `matches` 比赛 / `career` 生涯。

**数据来源**：无（纯路由）；tab 内容来自同一份 `playerData` payload。

**交互与样式要求**

- 路由：`/players/{id}` 与 `/players/{id}/overview` 等价；`/players/{id}/stats|matches|career` 各自渲染；**未知 tab（含多段路径）回落到 `overview` 且返回 200**（保持现有 200 行为，不要新增 404）。
- tab 栏：4 项等宽或自然宽度，字号 13px / 700，选中 `var(--color-brand)`，未选中 `var(--fm-ink-3)`，底部 2.5px 品牌色指示条（不做滑动动画也可以，但选中态必须明显）。
- **sticky 必须在滚动时生效**：tab 栏 `position: sticky; top: 56px; z-index: 30`，且**不得**放在任何 `overflow-hidden` 容器内（现有 `overflow-hidden` 卡片包裹 sticky 的做法会让 sticky 失效，本轮必须把 tab 栏移到卡片外，或用独立容器包裹）。
- Hero（头像/姓名/球队/位置/队长）在 4 个 tab 都显示，且只渲染一次。
- 概览 → 数据/比赛/生涯 tab 切换必须有视觉过渡类 `fm-fade`（`app/globals.css` 已定义，可直接用 class 名）。
- 每个 tab 内容区根节点：`data-p8="tab-overview|tab-stats|tab-matches|tab-career"`。

**验收标准**

```bash
# 4 条路由都 200
for t in "" /overview /stats /matches /career /bogus; do
  curl -s -o /dev/null -w "%{http_code} " "http://localhost:3000/players/1071179$t"; done

# 每个 tab 只出现自己那一个内容根节点
node scripts/probe.mjs /players/1071179/stats \
  'JSON.stringify([...document.querySelectorAll("[data-p8^=tab-]")].map(e=>e.dataset.p8))'
# 期望：["tab-stats"]

# sticky 生效：滚 900px 后 tab 栏顶部仍在 56±2
node scripts/probe.mjs /players/1071179/career \
  '(window.scrollTo(0,900),new Promise(r=>setTimeout(()=>r(Math.round(document.querySelector("[data-p8=tabs]").getBoundingClientRect().top)),300)))'
# 期望：54 ~ 58
```

**降级**：tab 名未识别 → overview；payload 请求失败 → 保持现有 `notFound()`。

---

### P8-S2 · 概览：关键数据 / 位置分布 / 伤病 / 身价迷你走势

**要做什么**：在概览 tab 用真实数据替换掉空壳，并新增 3 个轻量信息块。同时**删除**「赛季与赛事」区块（被 P8-S6 赛季数据表取代），把「生涯与荣誉」整体迁到生涯 tab。

**数据来源**

- 关键数据：`mainLeague.{leagueName,season,stats[].localizedTitleId,stats[].value}`
- 位置分布：`positionDescription.positions[].{strPos.label, occurences, isMainPosition}`
- 伤病：`injuryInformation.{name, expectedReturn.expectedReturnFallback, lastUpdated.utcTime}`
- 迷你走势：`marketValues.values[]`（取末 12 点），当前值 `values.at(-1).value`
- 近期比赛：`recentMatches.slice(0,5)`（复用现有 `RecentRow` 逻辑）

**交互与样式要求**

1. **关键数据块**（`data-p8="key-stats"`）：标题行「`{mainLeague.season} · {mainLeague.leagueName}`」，下面 4 列 × 2 行网格，每格 label 11px `var(--fm-ink-4)`、value 15px / 800 tabular-nums。
   排序固定：`matches_uppercase → started → goals → assists → rating → minutes_played → yellow_cards → red_cards`；
   门将用 `goals_conceded`、`saved_penalties` 顶替 `goals`、`assists`（按 `localizedTitleId` 判断，不是按 `title` 英文）。
   `rating` 保留 2 位小数；`minutes_played` 加 `′` 后缀或 `分钟`。
   `mainLeague.stats` 为空 → 整块不渲染（不显示空标题）。
2. **位置分布**（`data-p8="positions"`）：横向占比条，取 `occurences` 降序，最多 4 行 + 其余合并为「其他」。每条：位置中文名（复用 page 内 `POSITION_ZH` 风格映射）、`occurences` 数字、按占比宽度的 4px 高圆角条（`var(--color-brand)`；`isMainPosition` 的条用 100% 不透明度，其余 `opacity` 0.45）。总数 ≤1 或字段缺失 → 不渲染。
3. **伤病条**（`data-p8="injury"`）：仅当 `injuryInformation` 非空时渲染。一行：左侧 `var(--color-live)` 圆点 + `injuryInformation.name`（中文映射：`Injured`→`受伤`、`Cruciate ligament injury`→`十字韧带损伤`，未命中保留原文）+ 右侧 `预计 {expectedReturn.expectedReturnFallback}`（中文前缀）与 `更新于 MM-DD`。背景 `var(--fm-hover)`。
4. **身价迷你走势**（`data-p8="mv-spark"`）：高 40px 的 polyline（`stroke: var(--color-brand)`，`stroke-width: 1.6`，`fill: none`），无坐标轴；右侧显示当前身价（`€10.4m` 风格）与峰值对比「峰值 €50.3m」。整块可点击 → `/players/{id}/career`。少于 2 个点 → 不渲染。
5. 概览底部加一行「全部 46 场比赛 →」文字链接（真实条数来自 `recentMatches.length`），href `/players/{id}/matches`。

**验收标准**

```bash
# 关键数据 8 格（Reyna）
node scripts/probe.mjs /players/1071179 'document.querySelectorAll("[data-p8=key-stats] [data-p8-item]").length'
# 期望：8

# 位置分布 5 条（AM11/CM5/DM1/LM1/RW1，全部展开）
node scripts/probe.mjs /players/1071179 'document.querySelectorAll("[data-p8=positions] [data-p8-item]").length'
# 期望：5

# Reyna 未受伤 → 无伤病条
node scripts/probe.mjs /players/1071179 'document.querySelectorAll("[data-p8=injury]").length'
# 期望：0

# 受伤球员 → 有伤病条且含「预计」
node scripts/probe.mjs /players/1355526 'document.querySelector("[data-p8=injury]").innerText'
# 期望含：「受伤」「预计」「Mid November 2026」之一的中文/原文片段

# 迷你走势存在
node scripts/probe.mjs /players/1071179 'document.querySelectorAll("[data-p8=mv-spark] polyline").length'
# 期望：1
```

**降级**：`mainLeague.stats` 空 → 不渲染关键数据块；`positions` 缺 `occurences` → 不渲染；`injuryInformation` 为 null → 不渲染；`marketValues.values` <2 点 → 不渲染 sparkline。

---

### P8-S3 · 数据页：同位置百分位统计（核心价值项）

**要做什么**：把 `firstSeasonStats.statsSection` 的 5 组 41 项渲染成「数值 + 0–100 百分位条」，并支持「总计 / 每 90 分钟」切换。这是本轮最能体现真实数据价值的模块。

**数据来源**：`firstSeasonStats.statsSection.items[]`（`title`、`localizedTitleId`、`statsSection.items[].items[]` 的 `localizedTitleId / statValue / per90 / percentileRank / percentileRankPer90 / statFormat`）。

**交互与样式要求**

1. 页头一行说明：「`{mainLeague.season} · {mainLeague.leagueName}` · 与同位置球员对比」。
2. 右上角分段控件（client）：`总计` / `每 90 分钟`。
   - `总计`：数值 = `statValue`（`statFormat: "percent"` 加 `%`，`"fraction"` 保留 2 位），条宽 = `percentileRank`；
   - `每 90 分钟`：数值 = `per90` 保留 2 位（`percent` 同样加 `%`），条宽 = `percentileRankPer90`。
   - 切换不改变分组顺序、不重新请求。
3. 分组标题用中文映射：`Shooting→射门`、`Passing→传球`、`Possession→控球`、`Defending→防守`、`Discipline→纪律`。
4. 每一行（`data-p8="stat-bar"`）：左侧名称（中文映射，未命中回退 `title` 原文）最多 16 字截断；右侧数值 12.5px / 700 tabular-nums；下方 4px 高条，底槽 `var(--fm-line-soft)`，填充 `var(--color-brand)`，宽度 = `${pct}%`；条右端标百分位整数（11px `var(--fm-ink-4)`）。
   百分位 ≥ 85 的条使用满强度，< 25 的条 `opacity: 0.4`，中间 1.0（只用 opacity，不加色）。
5. `percentileRank` 为 0 的项照常渲染（宽度 0，仍显示数字），**不要过滤**——「助攻 0 百分位」本身就是信息。
6. 移动端（≤390px）名称与数值不得重叠，条不触发横向滚动。
7. `statsSection` 缺失/为空 → 空态（`data-p8="stats-empty"`）：「本赛季暂无深度数据」，并给出返回 `/players/{id}/overview` 的链接。

**中文映射必须覆盖全部 41 个 `localizedTitleId`**（写在 `components/player/labels.ts`，未命中回退英文 `title`）：

```
goals 进球 / expected_goals xG / expected_goals_on_target xGOT / non_penalty_xg 非点球 xG
shots 射门 / ShotsOnTarget 射正 / headed_shots 头球射门
assists 助攻 / expected_assists xA / successful_passes 准确传球 / successful_passes_accuracy 传球成功率
long_balls_accurate 精准长传 / long_ball_succeeeded_accuracy 长传成功率 / line_breaking_passes 穿透性传球
chances_created 创造机会 / big_chance_created_team_title 创造绝佳机会 / crosses_succeeeded 成功传中
crosses_succeeeded_accuracy 传中成功率
dribbles_succeeded 成功过人 / won_contest_subtitle 过人成功率 / duel_won 赢得对抗 / duel_won_percent 对抗成功率
aerials_won 赢得争顶 / aerials_won_percent 争顶成功率 / touches 触球 / touches_opp_box 对方禁区触球
dispossessed 被断球 / fouls_won 被犯规
defensive_actions 防守动作 / matchstats.headers.tackles 抢断 / interceptions 拦截 / fouls 犯规
recoveries 夺回球权 / poss_won_att_3rd_team_title 前场夺回球权 / dribbled_past 被过人
clearances 解围 / clean_sheet_team_title 零封 / goals_conceded_while_on_pitch 在场失球
expected_goals_against_while_on_pitch 在场 xGA
yellow_cards 黄牌 / red_cards 红牌
```

**验收标准**

```bash
# 总计视图：41 条
node scripts/probe.mjs /players/1071179/stats 'document.querySelectorAll("[data-p8=stat-bar]").length'
# 期望：41

# 5 个分组
node scripts/probe.mjs /players/1071179/stats \
  'JSON.stringify([...document.querySelectorAll("[data-p8^=group-]")].map(e=>e.dataset.p8))'
# 期望长度 5，含 group-shooting/group-passing/group-possession/group-defending/group-discipline

# 切到 per90 后，第一条「进球」的百分位数字变化：总计 91 → per90 83
node scripts/probe.mjs /players/1071179/stats \
  '(document.querySelector("[data-p8=toggle-per90]").click(),new Promise(r=>setTimeout(()=>r(document.querySelector("[data-p8=stat-bar] [data-p8-pct]").textContent),200)))'
# 期望：83

# 未命中映射不得出现（抽查）
node scripts/probe.mjs /players/1071179/stats 'document.body.innerText.includes("Line-breaking passes")'
# 期望：false

# 移动端无横向溢出
node scripts/probe.mjs /players/1071179/stats \
  'document.documentElement.scrollWidth<=document.documentElement.clientWidth' --mobile
# 期望：true
```

**降级**：`firstSeasonStats` 为 `{}`（实测 `2141047`）→ 显示空态文案，无异常、无空标题；不得回落去调 `leagueseasondeepstats`（该接口恒空）。

---

### P8-S4 · 数据页：球场可视化（射门图 / 热区图）

**要做什么**：同一块球场 SVG，两个视图可切换：`射门` 与 `热区`。

**数据来源**

- 射门：`firstSeasonStats.shotmap[]`（`x` 0–105 进攻方向、`y` 0–68、`expectedGoals`、`eventType`、`shotType`）
- 门将：`firstSeasonStats.keeperShotmap[]`（语义为「面对的射门」，`playerName` 为对方球员）
- 热区：`firstSeasonStats.heatmap.coordinates[]`

**交互与样式要求**

1. 球场：`viewBox="0 0 105 68"`，横向，进攻向右；草皮 `var(--fm-hover)` 填充，线条 `var(--fm-line)`，线宽 0.4（viewBox 单位）。必须画：外框、中线、中圈、两侧禁区（16.5×40.3）、小禁区（5.5×18.3）、点球点、球门。SVG 宽度 100%，高度自适应，最大高度 320px。
2. 视图切换（client，`data-p8="view-shots"` / `data-p8="view-heat"`）：两个分段按钮，默认「射门」。
3. **射门视图**
   - 每个射门一个圆点（`data-p8="shot"`）：圆心 `(x, 68-y)`（映射到 `viewBox`）；半径 `3.2 + Math.sqrt(xG)*6`，范围 3.2–6.2；
   - `eventType === "Goal"` → `fill: var(--color-brand)` 且 `opacity: 1`；其余 → `fill: var(--fm-ink-3)`、`opacity: 0.55`；
   - 每个圆点带原生 `<title>`：`{min}′ {射门类型中文} · xG {0.00}`，另给 `aria-label`；
   - 图例一行：`进球 3 / 射门 13 / xG 0.92`（数字由数据实时计算，不写死）；
   - 射门类型筛选 chips（client）：`全部 / 左脚 / 右脚 / 头球`，按 `shotType` 过滤（`LeftFoot/RightFoot/Header`；`OtherBodyPart` 并入「全部」不计入任一 chip）。
   - 门将球员：自动改用 `keeperShotmap`，标题改为「面对的射门」，图例把 `Goal` 标为「失球」（`var(--color-live)` 填充），且不显示射门类型筛选（保留「全部」）。
4. **热区视图**
   - 把 `coordinates` 分箱成 21 列 × 14 行网格（每格 5×4.857 viewBox 单位），每格画一个 `<rect>`（`data-p8="heat-cell"`），`fill: var(--color-brand)`，`opacity = count/max * 0.75`（下限 0，`count=0` 不渲染）；
   - 不逐点渲染 466 个 `<circle>`（性能与视觉都不需要）；
   - 图例一行：`触球热区 · 共 466 个采样点`。
5. 两种视图都不得引入新颜色；不得使用 `<canvas>`（需要服务端可输出，且导出/截图稳定）。

**验收标准**

```bash
# 射门点 13 个，其中进球 3 个（Reyna）
node scripts/probe.mjs /players/1071179/stats \
  'JSON.stringify({all:document.querySelectorAll("[data-p8=shot]").length,goal:document.querySelectorAll("[data-p8=shot][data-goal=true]").length})'
# 期望：{"all":13,"goal":3}

# 切到热区：格子数 > 20 且 <= 294
node scripts/probe.mjs /players/1071179/stats \
  '(document.querySelector("[data-p8=view-heat]").click(),new Promise(r=>setTimeout(()=>r(document.querySelectorAll("[data-p8=heat-cell]").length),300)))'
# 期望：21~294 之间的整数

# 门将：面对射门 56 次
node scripts/probe.mjs /players/1200984/stats 'document.querySelectorAll("[data-p8=shot]").length'
# 期望：56

# 球场在 760px 卡片内不溢出
node scripts/probe.mjs /players/1071179/stats \
  'document.documentElement.scrollWidth<=document.documentElement.clientWidth'
# 期望：true
```

**降级**：`shotmap` 与 `keeperShotmap` 都为空 → 射门视图显示「暂无射门数据」，不渲染空球场；`heatmap.coordinates` 为空 → 热区视图同样空态；两个视图都空时整个模块（`data-p8="pitch"`）不渲染。

---

### P8-S5 · 比赛页：全量比赛 + 赛事筛选

**要做什么**：把被截到 10 场的近期比赛扩到全量（46 场），加赛事筛选与「展开更多」。

**数据来源**：`recentMatches[]`（全量，`leagueId/leagueName/isHomeTeam/goals/assists/ratingProps.rating/homeScore/awayScore/minutesPlayed/playerOfTheMatch`）。筛选 chip 的赛事集合**从 `recentMatches` 按 `leagueId` 聚合并降序**（不要用 `matchFilters.leagues`，它包含 `recentMatches` 里没有的联赛）。

**交互与样式要求**

1. 顶部筛选条（client，`data-p8="league-filter"`）：第一个 chip「全部 46」，其后按场次降序的赛事 chip（`Ligue 1 10` / `Bundesliga 19` / `Friendly 10` / `World Cup 5` / `Club Friendlies 1` / `DFB Pokal 1`）。选中 chip 用 `var(--fm-ink)` 底 + 白字；未选中 `var(--fm-hover)` 底 + `var(--fm-ink-2)` 字。横向可滚动，隐藏滚动条（`fm-no-scrollbar` 已存在）。
2. 列表（`data-p8="match-row"`）：沿用现有行式布局（日期 / 主客 / 对手 / 联赛 / 进球助攻 / 比分 / 评分），行高 32px，`border-bottom: 1px solid var(--fm-line-soft)`。
3. 默认渲染 8 行 + 底部按钮「显示全部 46 场」；点击后全量渲染，按钮消失。当筛选后条数 ≤8 时按钮不出现。
4. 无比赛进球/助攻的行沿用现状（不显示）；`playerOfTheMatch` 为 true 时在行尾加一个 `var(--color-brand)` 星标字符 `★`（12px），不加图标依赖。
5. 空筛选结果 → 文案「该赛事暂无出场记录」。
6. `data-p8="match-count"` 元素显示当前条数，用于探针读取。

**验收标准**

```bash
# 默认 8 行
node scripts/probe.mjs /players/1071179/matches 'document.querySelectorAll("[data-p8=match-row]").length'
# 期望：8

# 点「显示全部」后 46 行
node scripts/probe.mjs /players/1071179/matches \
  '(document.querySelector("[data-p8=expand]").click(),new Promise(r=>setTimeout(()=>r(document.querySelectorAll("[data-p8=match-row]").length),300)))'
# 期望：46

# 筛 Ligue 1 → 10 行
node scripts/probe.mjs /players/1071179/matches \
  '([...document.querySelectorAll("[data-p8=league-filter] [data-p8-item]")].find(e=>e.textContent.startsWith("Ligue 1")).click(),new Promise(r=>setTimeout(()=>r(document.querySelectorAll("[data-p8=match-row]").length),300)))'
# 期望：10

# chip 数量 = 1 + 6
node scripts/probe.mjs /players/1071179/matches 'document.querySelectorAll("[data-p8=league-filter] [data-p8-item]").length'
# 期望：7
```

**降级**：`recentMatches` 为空 → 空态「暂无比赛记录」，不渲染筛选条；只有 1 场（如 `2141047`）→ 筛选条仍显示「全部 1」，无「显示全部」按钮。

---

### P8-S6 · 生涯页：赛季数据表 + 身价曲线 + 履历

**要做什么**：生涯 tab 三块——可展开的赛季数据表、完整身价曲线、球队履历 + 奖杯。原概览中的「生涯与荣誉」「赛季与赛事」全部迁到这里。

**数据来源**

- 赛季表：`careerHistory.careerItems["senior"|"national team"].seasonEntries[]`（`seasonName`、`team`、`appearances`、`goals`、`assists`、`rating.rating`、`tournamentStats[]`）
- 身价：`marketValues.values[]`
- 履历：`careerHistory.careerItems.senior.teamEntries[]`（含 `transferType.text`）
- 奖杯：`trophies.playerTrophies[]`

**交互与样式要求**

1. **赛季数据表**（`data-p8="season-table"`）
   - 顶部切换（client）：`俱乐部`（senior）/ `国家队`（national team）；无对应 `seasonEntries` 时该项不显示。
   - 表头：`赛季 / 球队 / 出场 / 进球 / 助攻 / 评分`，11px `var(--fm-ink-4)`，右三列右对齐 tabular-nums。
   - 行（`data-p8="season-row"`）按 `seasonName` 倒序；**同一赛季多支球队各占一行**（如 `2023/2024` 有 Forest 与 Dortmund 两行），不合并、不丢行。
   - `rating.rating` 为空 → 显示 `—`；`appearances` 作为字符串直接用。
   - 行可点（client）展开 `tournamentStats`（`data-p8="tour-row"`）：每行 `赛事名 · 出场 进球 助攻 评分`，缩进 12px，背景 `var(--fm-hover)`；再次点击收起；同一时刻只展开一行。
   - 出场列加一个极简强度条（可选但不强制）：按该行 `appearances` 相对最大值宽度，3px 高，`var(--fm-ink-4)` 20% 透明度。
2. **身价曲线**（`data-p8="mv-chart"`）
   - `viewBox="0 0 320 120"`，`preserveAspectRatio="none"` 会失真 → 用 `preserveAspectRatio="xMidYMid meet"` + 固定宽高比容器。
   - 折线：`stroke: var(--color-brand)`，`stroke-width: 1.8`，`fill: none`；折线下方渐变填充不允许用新颜色 → 用 `fill: var(--color-brand)` + `opacity 0.08` 的 `<path>` 闭合区域。
   - 横向网格 3 条 `var(--fm-line-soft)`；X 轴只标首尾年份；Y 轴标峰值与 0。
   - 悬停（client）：在折线图上移动时显示竖线 + 圆点 + tooltip（日期 `YYYY-MM` + 身价），tooltip 背景 `var(--fm-card)`、边框 `var(--fm-line)`、字号 11px；离开隐藏。
   - 顶部信息条：`当前 €10.4m · 峰值 €50.3m（2021-10）· 66 次记录`。
   - 金额格式（写进 `labels.ts`）：`>=1e9 → €X.XXb`、`>=1e6 → €X.Xm`、`>=1e3 → €Xk`、其余整数；保留一位小数时去掉 `.0`。
3. **履历 + 奖杯**
   - 复用现有 `teamEntries` 行式布局（年份区间 / 队徽 / 球队 / 出场 · 进球），`transferType.text` 为 `on loan` → 行尾中文标签「租借」，`back from loan` → 「租借回归」。
   - 奖杯按赛事聚合 ×N（沿用现有 `trophyRows` 逻辑，最多 8 条）。
4. 三块都为空 → 空态「暂无生涯数据」。

**验收标准**

```bash
# 赛季表 9 行（俱乐部）
node scripts/probe.mjs /players/1071179/career 'document.querySelectorAll("[data-p8=season-row]").length'
# 期望：9

# 2023/2024 两行（同一赛季两支球队不合并）
node scripts/probe.mjs /players/1071179/career \
  '[...document.querySelectorAll("[data-p8=season-row]")].filter(e=>e.textContent.includes("2023/2024")).length'
# 期望：2

# 切国家队 → 12 行
node scripts/probe.mjs /players/1071179/career \
  '([...document.querySelectorAll("[data-p8=season-scope] [data-p8-item]")].find(e=>e.textContent.includes("国家队")).click(),new Promise(r=>setTimeout(()=>r(document.querySelectorAll("[data-p8=season-row]").length),300)))'
# 期望：12

# 展开 2026/2027 → 1 条赛事明细（Ligue 1）
node scripts/probe.mjs /players/1071179/career \
  '(document.querySelector("[data-p8=season-row]").click(),new Promise(r=>setTimeout(()=>r(document.querySelectorAll("[data-p8=tour-row]").length),300)))'
# 期望：1

# 身价曲线：折线存在，且悬停后出现 1 个高亮点
node scripts/probe.mjs /players/1071179/career \
  'JSON.stringify({line:document.querySelectorAll("[data-p8=mv-chart] polyline").length, dots:document.querySelectorAll("[data-p8=mv-chart] [data-p8-dot]").length})'
# 期望：{"line":1,"dots":1}（未悬停时数据点不渲染，悬停/默认高亮末点均算通过；但不得渲染 66 个可见圆点）

# 峰值文案
node scripts/probe.mjs /players/1071179/career 'document.querySelector("[data-p8=mv-chart]").innerText'
# 期望含：€50.3m 与 2021-10
```

**降级**：`seasonEntries` 为空 → 赛季表空态，但身价曲线与履历独立渲染；`marketValues.values` <2 → 不渲染曲线；`trophies` 为空 → 不渲染奖杯块。

---

## 四、本期明确不做

1. **伤病史时间线**——上游只有一条当前伤病（`injuryInformation` 单对象），无历史数组，无法支撑。只做当前伤病提示（P8-S2）。
2. **逐赛季/逐赛事的深度统计（xG、传球、跑动）**——`playerStats` 返回 `null`、`leagueseasondeepstats` 返回空 `statsData`，确认不可得。赛季表只用 `seasonEntries` 的 4 个指标。
3. **多赛季身价对比 / 身价与表现相关性分析**——超出本轮范围。
4. **球员互相对比（Compare）**——需要相邻球员数据，未在本轮主题内。
5. **转会流言 / 新闻 / 相关球员推荐**——`relatedLinksData.teammates` 存在但不在本轮范围。
6. **收藏/关注球员**——`FavStar` 的 `kind` 由 `lib/favourites.ts` 定义，本轮禁止改 `lib/`，不做。
7. **SEO 结构化数据、sitemap、loading.tsx / error.tsx**——不改 `lib/` 与目录级特殊文件。
8. **任何 `next build`、重启 dev server、清理 `.next`**。
9. **不改动球队页 / 联赛页 / 比赛页的既有 tab 实现**（即使它们的 sticky 有同类问题）。

---

## 五、验收清单（第 3、4、5 棒逐条勾选）

### A. 约束类

- [ ] A1 `git status` 中新增/修改文件只落在 `app/players/[id]/[[...tab]]/page.tsx` 与 `components/player/**`
- [ ] A2 `env -u NODE_OPTIONS npx tsc --noEmit` 输出为空、退出码 0
- [ ] A3 `grep -rnE "#[0-9a-fA-F]{3,8}\b" components/player/` 零命中（无硬编码色值）
- [ ] A4 `grep -rn "brand-mid\|--color-navy\|--color-warn" components/player/` 零命中（只用允许的变量）
- [ ] A5 所有 `"use client"` 文件里才出现 `useState/useEffect/onClick/onChange`；`page.tsx` 零事件处理器
- [ ] A6 `page.tsx` 内 `fm<` 调用次数 = 1（四个 tab 不重复请求）
- [ ] A7 `grep -rn "playerImage" components/player/ app/players/` 零命中（照片一律走 `PlayerAvatar`）
- [ ] A8 未执行 `next build`、未删除 `.next`、dev server 未重启（`:3000` 仍是原进程）

### B. 功能类（对应 S1–S6）

- [ ] B1 `/players/1071179`、`/overview`、`/stats`、`/matches`、`/career`、`/bogus` 全部 200，且内容根节点分别为 `tab-overview/stats/matches/career/overview`
- [ ] B2 滚 900px 后 `[data-p8=tabs]` 顶部在 54–58px（sticky 真生效）
- [ ] B3 概览关键数据 8 格；标题含 `2026/2027` 与 `Ligue 1`
- [ ] B4 概览位置分布 5 条；`1355526` 有伤病条且含「预计」，`1071179` 无伤病条
- [ ] B5 数据页 41 条百分位条、5 个分组；切 per90 后首条百分位由 91 变 83
- [ ] B6 数据页无英文原始标题泄漏（`Line-breaking passes`、`Aerials won` 不得出现）
- [ ] B7 射门图 13 点 / 3 进球；热区格子 21–294；门将 `1200984` 为 56 点且标题为「面对的射门」
- [ ] B8 比赛页默认 8 行、展开 46 行、筛 Ligue 1 = 10 行、chip 7 个
- [ ] B9 生涯页赛季 9 行、国家队 12 行、2023/2024 占 2 行、展开首行出 1 条赛事明细
- [ ] B10 身价曲线存在且峰值文案含 `€50.3m` 与 `2021-10`；记录条数文案为 `66 次记录`；当前值 `€10.4m`（末点 2026-11 = 10362304）

### C. 降级类（必须实测，不许假设）

- [ ] C1 `/players/2141047/stats` → `data-p8="stats-empty"` 存在，无空标题、无报错
- [ ] C2 `/players/2141047/career` → 赛季表 2 行，身价图表不渲染，页面不崩
- [ ] C3 `/players/2141047/matches` → 1 行，无「显示全部」按钮
- [ ] C4 任一球员页 `document.images` 中无 `naturalWidth===0` 且未被降级的破图（`PlayerAvatar` 首字母块替代）
- [ ] C5 球员照片 403 场景下 hero 显示首字母圆块（字号 ≈ 68*0.42）

### D. 视觉/回归类

- [ ] D1 `node scripts/shot.mjs /players/1071179/stats /tmp/qa-shots/r1-stats.png` 的 `DIAG` 行 `overflowX:false`、`failedImgs:0`
- [ ] D2 `--mobile`（390×844）四个 tab 均 `scrollWidth <= clientWidth`
- [ ] D3 深色模式（`prefers-color-scheme: dark`）下所有新模块文字可读、线条可见（仅靠变量，不得出现白底白字）
- [ ] D4 四个 tab 截图与 `/tmp/qa-shots/r1-before.png` 对比：Hero 与属性表布局未回退（行高、两列对齐不变）
- [ ] D5 概览不再出现「赛季与赛事」空壳区块；「生涯与荣誉」只出现在生涯 tab

### E. 数据一致性抽查（防止写死）

- [ ] E1 把 `1071179` 换成 `1408580`（前锋，xG 更高）：射门点数应为 59、进球 16、分组为 5 组（Shooting/Passing/Possession/Defending/Discipline）
- [ ] E2 把 `1071179` 换成 `1200984`（门将）：关键数据 7 格且含「失球」「扑出点球」
- [ ] E3 概览/生涯里的赛季标签取自 `mainLeague.season`：`1408580` 页面显示 `2025/2026` 而非 `2026/2027`
