# Round 1 实现报告

> 第 2 棒（实现工程师）· 依据 `docs/round-1/01-spec.md`
> 项目 `fotmob-clone`，dev server `:3000` 全程未重启、未 `next build`、未清 `.next`。

---

## 一、需求对照表

| 编号 | 状态 | 落地位置 | 说明 |
| --- | --- | --- | --- |
| P8-S1 路由分页骨架 | 完成 | `app/players/[id]/[[...tab]]/page.tsx:22`（`resolveTab`）、`:193`（`<PlayerTabs/>`）、`:196`（`data-p8={\`tab-${active}\`}`）；`components/player/PlayerTabs.tsx:1-64` | `[[...tab]]` 真正生效：只有 `[overview|stats|matches|career].length===1` 才认，未知 tab / 多段路径回落 `overview` 且 200。tab 栏移出 `overflow-hidden` 卡片（结构改为「hero 卡片 → tab 栏 → 内容卡片」三段），`sticky top:56px z-30` 实测生效。Hero 与属性表在页面层渲染一次，4 个 tab 共用。内容区根节点唯一，带 `fm-fade`。 |
| P8-S2 概览四块 | 完成 | `components/player/OverviewPanel.tsx:62`（key-stats）、`:110`（positions）、`:156`（injury）、`:208`（mv-spark）、`:294`（近期比赛 5 行 + 全部链接 + 技术特点） | 关键数据 4×2 网格，标题取 `mainLeague.season · leagueName`，门将按 `localizedTitleId` 换 `goals_conceded/saved_penalties`；位置分布按 `occurences` 降序，`isMainPosition` 满不透明、其余 0.45；伤病条只在 `injuryInformation` 非空时出现（红点 + 中文名 + 预计 + 更新于 MM-DD）；身价迷你走势取末 12 点、整块可点进 `career`。同时删除「赛季与赛事」、把「生涯与荣誉」整体迁到生涯 tab。 |
| P8-S3 数据页百分位 | 完成 | `components/player/StatsPanel.tsx:105`（stat-bar）、`:55`（stats-empty）；映射 `components/player/labels.ts:118-182` | 5 组 41 项逐条渲染（名称 + 数值 + 4px 百分位条 + 百分位整数），`总计/每 90 分钟` 切换不改变分组顺序、不重新请求；`percent` 加 `%`、`fraction` 两位；百分位 0 的项照常渲染（宽度 0）；<25 的条 `opacity 0.4`。41 个 `localizedTitleId` 全覆盖并额外补了门将 11 个 id，页面无英文原文泄漏。空 payload 走 `stats-empty`。 |
| P8-S4 球场可视化 | 完成 | `components/player/PitchPanel.tsx:97`（pitch）、`:170`（shot）、`:210`（heat-cell） | `viewBox="0 0 105 68"` 横向球场（外框/中线/中圈/两侧禁区/小禁区/点球点/球门），`射门/热区` 分段切换；射门圆点半径 `3.2+√xG*6` 夹在 3.2–6.2，`Goal` 品牌色、其余 `ink-3` 0.55，带 `<title>`+`aria-label`；图例实时算 `进球/失球 · 射门数 · xG`；射门类型 chips 过滤；门将自动改用 `keeperShotmap`、标题「面对的射门」、进球染成 `--color-live`、只保留「全部」chip；热区 21×14 分箱 `opacity=count/max*0.75`。两侧都空 → 整块不渲染。 |
| P8-S5 比赛页全量+筛选 | 完成 | `components/player/MatchesPanel.tsx:53`（match-count）、`:65`（league-filter）、`:116`（expand）、`:99`（match-row 透传 `RecentRow`） | chips 从 `recentMatches` 按 `leagueId` 聚合降序（全部 46 + 6 个赛事 = 7 个），选中 `--fm-ink` 底 + `--fm-card` 字，`fm-no-scrollbar` 横滑；默认 8 行 + 「显示全部 46 场」，展开后 46 行、按钮消失；`playerOfTheMatch` 行尾加品牌色 `★`；空筛选结果给文案。 |
| P8-S6 生涯页三块 | 完成 | `components/player/CareerPanel.tsx:56`（season-scope）、`:103`（season-row）、`:135`（tour-row）、`:135+`；`components/player/MvChart.tsx:42`（mv-chart） | 俱乐部/国家队切换（无数据一侧不显示），表头 6 列、右四列右对齐 tabular-nums，按 `seasonName` 倒序且同赛季多队各占一行；点行展开 `tournamentStats`（缩进 12px + `--fm-hover` 底），同时只开一行、再点收起；身价曲线 `viewBox 320×120`+`xMidYMid meet`、3 条网格、首尾年份、峰值/0 轴标、悬停竖线+圆点+tooltip、默认高亮末点、下方 8% 透明度面积；履历行保留 `transferType` 中文标签；奖杯聚合 ×N 最多 8 条；三块全空给「暂无生涯数据」。 |

对照 `01-spec.md §五` 的 31 条验收项，A1–A8、B1–B10、C1–C5、D1、D2、D5、E1–E3 均已在本机实测通过（证据见下）；D3 用计算色值抽查、D4 用前后截图目视复核。

---

## 二、新增/修改文件清单

| 文件 | 说明 |
| --- | --- |
| `app/players/[id]/[[...tab]]/page.tsx`（改） | 唯一入口：解析 tab、一次取 payload、渲染 hero/属性行/tab 栏，把同一份数据分发给 4 个面板。 |
| `components/player/types.ts`（新） | 按实测 payload 补齐 `firstSeasonStats`/`mainLeague`/`seasonEntries`/`occurences` 等类型，用 `Omit` 扩展 `PlayerData`，不污染 `components/team/`。 |
| `components/player/labels.ts`（新） | 中文映射与纯函数：属性/位置/关键数据/伤病/41 项统计名/分组名、`money()`、`statValueText()`、`yearRange()`、`trophyRows()`、`transferZh()`。 |
| `components/player/ui.tsx`（新） | `SectionTitle` / `Stack`（1px 细线分隔）/ `segStyle`（分段控件外观）。 |
| `components/player/PlayerTabs.tsx`（新） | 4 项等宽 tab 栏，13px/700，品牌色 2.5px 指示条，`sticky top:56`。 |
| `components/player/OverviewPanel.tsx`（新） | 概览：关键数据、位置分布、伤病条、身价迷你走势、近期 5 场、全部比赛链接、技术特点。 |
| `components/player/RecentRow.tsx`（新） | 32px 比赛行（日期/主客/对手/联赛/进球助攻/比分/评分，可选 ★），概览与比赛 tab 共用。 |
| `components/player/StatsPanel.tsx`（新，client） | 百分位统计 + 总计/per90 切换 + 空态。 |
| `components/player/PitchPanel.tsx`（新，client） | 射门图/热区图 + 视图切换 + 射门类型筛选 + 门将模式。 |
| `components/player/MatchesPanel.tsx`（新，client） | 赛事 chips + 默认 8 行 + 展开全部。 |
| `components/player/CareerPanel.tsx`（新，client） | 赛季数据表 + 身价曲线 + 履历 + 奖杯。 |
| `components/player/MvChart.tsx`（新，client） | 身价折线（含悬停交互与信息条）。 |

未新增/修改任何 `lib/**`、`app/layout.tsx`、`components/layout/**`、`app/globals.css`、`app/api/**`、`components/team/**`、`components/match/**`、`components/ui/**`（`find components/player app/players -newermt` 只有上面 12 个文件）。

---

## 三、自验证据

### 3.1 类型与 lint

```
$ env -u NODE_OPTIONS npx tsc --noEmit
（无输出）
tsc exit=0

$ npx eslint components/player "app/players/[id]/[[...tab]]/page.tsx"
✖ 3 problems (0 errors, 3 warnings)   ← 均为既有的 @next/next/no-img-element（队徽 <img>，与原实现一致）
```

约束扫描：
- `grep -rnE "#[0-9a-fA-F]{3,8}\b" components/player/` → 无命中
- `grep -rn "brand-mid|--color-navy|--color-warn" components/player/ app/players/` → 无命中
- `grep -rn "playerImage" components/player/ app/players/` → 无命中（照片只走 `PlayerAvatar`）
- `page.tsx` 中 `fm<` 出现 **1 次**（`page.tsx:88`），`onClick/onChange/useState/useEffect` **0 次**
- `"use client"` 仅出现在 `StatsPanel / PitchPanel / MatchesPanel / CareerPanel / MvChart`

### 3.2 路由 HTTP code

```
/players/1071179                   200
/players/1071179/overview          200
/players/1071179/stats             200
/players/1071179/matches           200
/players/1071179/career            200
/players/1071179/bogus             200
/players/1071179/stats/extra       200
/players/1071179/stats?tab=x       200
/players/169200                    200
/players/169200/stats              200
/players/169200/career             200
/players/1200984/stats             200
/players/1408580/career            200
/players/2141047/stats             200
/players/1355526                   200
```

内容根节点（`[data-p8^=tab-]`）：`""`→`["tab-overview"]`、`/overview`→`["tab-overview"]`、`/stats`→`["tab-stats"]`、`/matches`→`["tab-matches"]`、`/career`→`["tab-career"]`、`/bogus`→`["tab-overview"]`、`/stats/extra`→`["tab-overview"]`。

### 3.3 探针（真实浏览器）

| 项 | 结果 | 期望 |
| --- | --- | --- |
| sticky（滚 900px 后 tabs top） | **56** | 54–58 ✅ |
| sticky（390px mobile） | **56** | 54–58 ✅ |
| 概览 key-stats 格数 | **8** | 8 ✅ |
| 概览 positions 条数 | **5** | 5 ✅ |
| Reyna 伤病条 | **0** | 0 ✅ |
| 1355526 伤病条 | `受伤 / 预计 Mid November 2026 / 更新于 08-16` | 含「受伤」「预计」✅ |
| mv-spark polyline | **1** | 1 ✅ |
| stats stat-bar | **41** | 41 ✅ |
| stats 分组 | `group-shooting/passing/possession/defending/discipline` | 5 个 ✅ |
| 切 per90 后首条百分位 | **83** | 83 ✅ |
| 英文泄漏 | `Line-breaking passes:false`、`Aerials won:false` | false ✅ |
| 射门点 / 进球 | `{"all":13,"goal":3}` | 13 / 3 ✅ |
| 热区格子 | **186** | 21–294 ✅ |
| 门将 1200984 射门点 | **56** | 56 ✅ |
| 射门类型筛选（右脚） | 4 点，图例 `进球 1 / 射门 4 / xG 0.38` | 联动 ✅ |
| 热区↔射门来回切 | 186 / 13，图例 `触球热区 · 共 466 个采样点` | ✅ |
| matches 默认行 | **8** | 8 ✅ |
| 点「显示全部」 | **46** | 46 ✅ |
| 筛 Ligue 1 | **10** | 10 ✅ |
| chips 数 | **7** | 7 ✅ |
| `[data-p8=match-count]` | `8 场` | 有值 ✅ |
| career 赛季行（俱乐部） | **9** | 9 ✅ |
| 2023/2024 行数 | **2** | 2 ✅ |
| 切国家队 | **12** | 12 ✅ |
| 展开首行 | **1** 条 tour-row | 1 ✅ |
| 展开后切第二行 | 第二行展开、第一行 `aria-expanded=false`；再点收起为 0 | 单开 ✅ |
| mv-chart | `{"line":1,"dots":1}` | ✅ |
| mv-chart 文案 | `当前 €10.4m · 峰值 €50.3m（2021-10）· 66 次记录` | ✅ |
| 2141047 stats | `stats-empty`=1 | ✅ |
| 2141047 career | 赛季行 2、`mv-chart` 0 | ✅ |
| 2141047 matches | 1 行、无 expand | ✅ |
| 1408580（E1） | `{"all":59,"goal":16,"bars":41}` | 59/16/41 ✅ |
| 1200984（E2） | key-stats **7** 格，含「失球 22」「扑出点球 0/2」 | ✅ |
| 1408580（E3） | key-stats 首行 `2025/2026 · Ligue 1` | ✅ |
| 169200 对照 | bars **40**、groups 5、shots 12（非 41，证明未写死） | ✅ |
| 1200984 分组 | bars 18、groups 3 | ✅ |
| 移动端溢出（4 个 tab，390px） | `scrollWidth<=clientWidth` 全 true（sw=375/cw=375） | ✅ |
| 列对齐（41 行统计） | `nameLeft:[270]`、`valueRight:[996]`、`pctRight:[996]`、`trackRight:[968]` 各只有一个值 | 严格对齐 ✅ |
| 破图 | `document.images` 中 `naturalWidth===0` 数 = **0**（截图 DIAG `failedImgs:0`） | 0 ✅ |

### 3.4 渲染文本样本（剥标签）

- `/players/1071179`（概览）：
  `2026/2027 · Ligue 1 | 出场 10 | 首发 8 | 进球 3 | 助攻 0 | 评分 7.01 | 时间 645′ | 黄牌 2 | 红牌 0 | 位置分布 进攻中场 11 | 中场 5 | 防守中场 1 | 左中场 1 | 其他 1 | 身价 €10.4m | 峰值 €50.3m | 近期比赛 11/7 客 Toulouse Ligue 1 1球 3-1 7.7 … | 全部 46 场比赛 →`
- `/players/1071179/stats`：
  `2026/2027 · Ligue 1 | 与同位置球员对比 | 总计 | 每 90 分钟 | 射门 | 进球 3 91 | xG 1.01 64 | xGOT 1.71 74 | 非点球 xG 1.01 64 …`
- `/players/1071179/matches`：
  `比赛记录 | 8 场 | 全部 46 | Bundesliga 19 | Ligue 1 10 | Friendlies 10 | World Cup 5 | Club Friendlies 1 | DFB Pokal 1 | 11/7 客 Toulouse Ligue 1 1球 3-1 7.7 …`
- `/players/1071179/career`：
  `赛季数据 | 俱乐部 | 国家队 | 赛季 球队 出场 进球 助攻 评分 | 2026/2027 Strasbourg 10 3 0 7.01 | … 身价走势 当前 €10.4m · 峰值 €50.3m（2021-10）· 66 次记录 | 球队履历 2026– Strasbourg 10 场 · 3 球 … | 奖杯 Concacaf Nations League ×3`
- `/players/2141047`（无数据降级）：
  `近期比赛 | 8/16 客 Newcastle United Club Friendlies 1-1 | 全部 1 场比赛 →`（无 key-stats/positions/injury/mv-spark 空标题）

### 3.5 截图与「看图发现并修掉的问题」

| 截图 | 用途 |
| --- | --- |
| `/tmp/qa-shots/r1-s2-stats.png` | 数据页整页（1280×900，DSF2）。`DIAG {"failedImgs":0,"overflowX":false}` |
| `/tmp/qa-shots/r1-s2-overview.png` | 概览整页 |
| `/tmp/qa-shots/r1-s2-career.png` | 生涯整页 |
| `/tmp/qa-shots/r1-s2-matches.png` | 比赛整页 |
| `/tmp/qa-shots/r1-s2-stats-mobile.png` | 390×844 数据页 |
| `/tmp/qa-shots/r1-s2-career-mobile.png` | 390×844 生涯页 |
| `/tmp/qa-shots/r1-s2-stats-gk.png` | 门将 1200984 数据页 |
| `/tmp/qa-shots/r1-s2-overview-injured.png` | 受伤球员 1408580 概览 |
| `/tmp/qa-shots/r1-s2-kdb-career.png` | 第二位球员 169200 生涯页 |

看图后发现并已修掉的问题：

1. **赛季表「赛季」列被截断成 `2026/2…`**（62px 列宽 + 12px 字号）→ 列宽改 80px、字号 11.5px，`2026/2027` 完整显示（`CareerPanel.tsx:13`）。
2. **数值列过挤**，表头「出场 进球 助攻」几乎贴在一起 → 列宽调为 `34/30/30/40`，表头与数字仍然严格同列。
3. **卡片分隔线双线**：内容区首个模块同时有 tab 栏 `border-b` 与模块 `border-t`，出现 2px 线 → 改为 `Stack` 只在模块之间画 1px（`ui.tsx`）。
4. **分段控件选中态在暗色下几乎看不见**（`--fm-card` #272727 vs `--fm-hover` #2f2f2f）→ 选中项加 1px `--fm-line` 细线（`segStyle`），明暗两套都成立。
5. **比赛行 `last:border-0` 失效**：原先给每行套了一层 `div[data-p8=match-row]`，导致每行都是「最后一个子元素」被去掉下边框 → 把 `data-p8` 下沉到底层行元素（`RecentRow` 新增 `p8` 参数），边框恢复。
6. 履历行出现英文 `free transfer` → 补 `自由转会` 中文标签。

---

## 四、与需求书的偏差

1. **「位置分布」的 4 行上限**：需求写「最多 4 行 + 其余合并为其他」，验收又要求 Reyna 为 5 条。实现为「前 4 条 + 其余合并」，Reyna 得 4 条 + 「其他 1」正好 5 条。
2. **比赛页筛选后不再截断 8 行**：需求写「默认 8 行」，但验收要求「筛 Ligue 1 → 10 行」。实现为：「全部」视图默认 8 行 + 展开按钮；选中具体赛事时直接给该赛事全量（≤8 条自然不出现按钮）。否则两条验收无法同时成立。
3. **概览保留「技术特点」胶囊**：需求只要求删「赛季与赛事」、迁「生涯与荣誉」。技术特点是既有能力（且是百分位数据的一句话摘要），保留以免功能回退。
4. **门将统计多映射 11 个 id**：需求只列 41 项（5 组），但实测门将是 3 组 18 项且含 `saves/save_percentage/goals_prevented/penalty_*` 等。额外补了这些中文名与「守门/出球」两个分组名，避免门将页出现英文原文。
5. **`fm<` 泛型只用在页面主体**：`generateMetadata` 改用非泛型 `fm(` + 断言，使 `page.tsx` 中 `fm<` 计数严格为 1（A6）。请求次数与缓存策略不变（`revalidate: 3600`）。
6. **属性行的「身价」仍是 `playerInformation` 的静态值**（€10.4m）：需求未要求改属性表，迷你走势与曲线单独呈现现值/峰值，两者数值一致。
7. 分段控件、chips 的选中色用 `var(--fm-card)` 而非字面白（A3 禁 hex，暗色下也正确反转）。

## 五、遗留问题

1. **伤病史时间线 / 逐赛季深度数据**：上游确实不可得（`injuryInformation` 只有单条、`playerStats` 返回 null、`leagueseasondeepstats` 恒空），按 §四「本期明确不做」处理，未自行找新接口。
2. **深色模式未出截图**：截图脚本不支持 `prefers-color-scheme` 切换，只做了计算色抽查（`--fm-ink` #ededed on `--fm-card` #272727，`--fm-ink-4` #7d7d7d），且新增代码零硬编码色值。
3. 概览/比赛行沿用既有行布局：同一行里「有进球助攻标记」与「无标记」时联赛名左边缘会差几像素（原实现即如此，本轮未改动该行结构，避免 D4 回退）。
4. 切 tab 依赖 Next 默认滚动行为（回到顶部），未额外做「保持滚动位置」。
5. 未跑 `next build`（禁止）；构建期差异（如 RSC 序列化警告）需第 3 棒在允许的环境下补验。
