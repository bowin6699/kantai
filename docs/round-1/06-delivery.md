# Round 1 交付单

> 第 6 棒（交付官 · 独立复验）· 2026-11-11 14:15–14:45
> 口径：**不采信 02–05 任何报告的结论**，7 项门禁全部本机重跑；每条数字均为本次实测输出。
> 环境：dev server **未重启**（pid 15874，`Wed Nov 11 12:17:00 2026` 启动，早于本轮 12:49）；`.next` 只有 `dev`、无 `BUILD_ID`（未 build）；未删 `.next`。
> 截图与探针：`node scripts/shot.mjs` / `node scripts/probe.mjs`（Electron 内核真实 DOM）。

---

## 一、门禁结果

| 检查项 | 结果 | 实际输出 |
| --- | --- | --- |
| 1 类型 `env -u NODE_OPTIONS npx tsc --noEmit` | **通过** | 无任何输出，`TSC_EXIT=0` |
| 2 全站回归（30 条路由） | **通过** | **30/30 全部 200**（明细见 §1.1）。非球员页响应体 25 KB–426 KB，`grep -ci 'Unhandled Runtime Error\|Application error'` 全为 0；`components/player` 仅被 `app/players/[id]/[[...tab]]/page.tsx` 引用（`grep -rln` 只有 1 条），未污染其它页面 |
| 3 负向 4 条 | **通过** | `/players/999999999` **404**、`/players/abc` **404**、`/players/0` **404**、`/nope` **404**；4 个响应体均无 `TypeError` / 堆栈 / 开发错误浮层（`hasError=0`），并渲染站点 404 页 |
| 4 脏字符 `undefined\|NaN\|Invalid Date` | **通过** | 8 个球员 × 4 个 tab = **32 个 URL 全部 `[]`**（0 命中）。样本：1071179 / 1200984 门将 / 1355526 / 1408580 / 2141047 空数据 / 1681822 冷门 / 43009 教练 / 534670 |
| 5 视觉（5 张截图 + 自己看图） | **通过（2 项瑕疵，见 §3）** | 5 张截图（另补 1 张移动端生涯）`DIAG overflowX:false, failedImgs:0`。探针：桌面 4 个 tab 文字重叠 **0 处**、真实截断 **0 处**；移动端重叠 0、概览/数据/比赛截断 0。瑕疵：球场线条对比 **1.14:1**（近乎不可见）；亮色模式次级标签 52 处 **2.4–2.7:1**（站点级既有 token 问题，非本轮引入） |
| 6 移动端 390px | **通过** | `/players/1071179{,/stats,/matches,/career}` 四 tab 均 `scrollWidth=375 / clientWidth=375`（≤390），`document.body.scrollWidth=375`，无横向滚动 |
| 7 性能 | **通过** | 同 URL 5 连打：`/players/1071179/stats` **0.150 → 0.056 → 0.050 → 0.048 → 0.052 s**（第 2 次起 2.7× 快）；`/career` 0.053→0.037；本次会话未命中过的 `/players/169200` **0.151 → 0.052 → 0.043 → 0.041 → 0.058 s**。全站抽样最大 TTFB **0.196 s**（`/fifaranking`）≪ 2.5 s |

### 1.1 全站回归 30 条逐条实测

```
200  /                          200  /players/1071179
200  /match/5795511             200  /players/1071179/stats
200  /match/5795511/lineups     200  /players/1071179/matches
200  /match/5795511/stats       200  /players/1071179/career
200  /match/5795511/playbyplay  200  /players/1200984
200  /leagues/47/overview       200  /players/43009
200  /leagues/47/table          200  /news
200  /leagues/47/transfers      200  /topnews
200  /teams/8456/overview       200  /transfers
200  /teams/8456/squad          200  /rumours
200  /teams/8456/stats          200  /all-leagues
200  /search?q=arsenal          200  /fifaranking
200  /tv-guide                  200  /best-rated
200  /referees/1                200  /stadium/1
200  /favourites                200  /settings
```

球员页 tab 路由未回退：`""`→`tab-overview`、`/overview`→`tab-overview`、`/stats`→`tab-stats`、`/matches`→`tab-matches`、`/career`→`tab-career`、`/bogus`→`tab-overview`、`/stats/extra`→`tab-overview`（均 200，根节点唯一）。

### 1.2 截图与看图结论

| 文件 | 内容 | DIAG |
| --- | --- | --- |
| `/tmp/qa-shots/r6/overview.png` | 概览（1280×900 DSF2 全页） | `overflowX:false, failedImgs:0, scrollWidth 1265/1280` |
| `/tmp/qa-shots/r6/stats.png` | 数据（全页 3184 CSS px） | `overflowX:false, failedImgs:0` |
| `/tmp/qa-shots/r6/matches.png` | 比赛 | `overflowX:false, failedImgs:0` |
| `/tmp/qa-shots/r6/career.png` | 生涯 | `overflowX:false, failedImgs:0, 15 img` |
| `/tmp/qa-shots/r6/mobile-overview.png` | 390×844 概览 | `overflowX:false, failedImgs:0, scrollWidth 375` |

看图（逐张放大到原生 2× 局部核对）：Hero 头像/姓名/队徽同行对齐；属性表两列左缘一致、7 项无截断；关键数据 4×2 网格列对齐；位置分布 5 行「中文名—占比条—数字」三列左中右严格对齐；身价 sparkline 与右侧金额不重叠；近期比赛 5 行右三列（联赛/比分/评分）右对齐；数据页 41 行「名称—数值—条—百分位」右缘重合；球场外框/中线/中圈/两侧禁区/球门齐全，圆点全在场地内；赛季表表头与数字列**逐列坐标完全一致**（270-350 / 354-830 / 834-868 / 872-902 / 906-936 / 940-980 / 984-996）；展开指示 `⌄` 每行可见；履历「租借 / 租借回归」中文标签正确。

---

## 二、需求书 31 条验收项最终状态

**汇总：真通过 30 / 不通过 1（B8，系需求书自相矛盾所致，行为符合需求正文）/ 不适用 0。**

| # | 验收项 | 结论 | 我的实测输出 |
| --- | --- | --- | --- |
| A1 | 改动只落在白名单 | 真通过 | `find … -newermt "12:49"` 恰好 12 个：`page.tsx` + `components/player/*`（11） |
| A2 | `tsc --noEmit` 0 报错 | 真通过 | 无输出，exit 0 |
| A3 | 无硬编码色值 | 真通过 | `#hex` 0 命中；`text-white\|bg-white\|rgba(\|hsl(` 0 命中 |
| A4 | 不用 brand-mid/navy/warn | 真通过 | 0 命中 |
| A5 | 事件/状态只在 `"use client"` | 真通过 | `page.tsx` 内 `onClick\|onChange\|useState\|useEffect` = **0**；`"use client"` 仅 Stats/Pitch/Matches/Career/MvChart |
| A6 | `page.tsx` 内 `fm<` = 1 | 真通过 | 仅 `page.tsx:68` 一处；`const getPlayer = cache(...)`（`:67`）被 metadata（`:84`）与页面（`:106`）共用 |
| A7 | 无 `playerImage` 直链 | 真通过 | 0 命中 |
| A8 | 未 build / 未重启 / 未删 `.next` | 真通过 | pid 15874，lstart `12:17:00`；`.next` 无 `BUILD_ID` |
| B1 | 6 条路由 200 + 根节点正确 | 真通过 | 6/6 = 200；根节点依次 overview/overview/stats/matches/career/overview；`/stats/extra` 200 回落 overview |
| B2 | 滚 900px 后 tabs 顶部 54–58 | 真通过 | `top=56`，`position:sticky`，`z-index:30` |
| B3 | 关键数据 8 格 + 标题 | 真通过 | 8 格；标题 `2026/2027 · Ligue 1`；`645′`、`7.01` 格式正确 |
| B4 | 位置 5 条；伤病条有/无 | 真通过 | 1071179：位置 5 条、injury=0；1355526：`受伤 / 预计 Mid November 2026 / 更新于 08-16`，位置 4 条全中文（防守中场/右后卫/左后卫/中场），列截断 0 |
| B5 | 41 条 / 5 组 / 91→83 | 真通过 | bars=41；`group-shooting/passing/possession/defending/discipline`；首条百分位 `91` → per90 `83` |
| B6 | 无英文原文泄漏 | 真通过 | `Line-breaking passes`、`Aerials won`、`Top Speed`、`Sprinting`、`Sweeper actions` 全部 false |
| B7 | 13 点/3 球；热区 21–294；门将 56 点 | 真通过 | `{shots:13, goals:3}`；热区 **186** 格 + 图例 `触球热区 · 共 466 个采样点`；1200984：**56** 点、标题「面对的射门」、图例 `失球 22 / 面对射门 56 / xG 9.37`、chips=`["全部"]` |
| B8 | 8 行 / 展开 46 / 筛 Ligue 1 = 10 / chip 7 | **不通过（原断言）** | 8 ✅、展开 46 ✅、chips 7 ✅；**筛 Ligue 1 得 8 行**（`显示全部 10 场` → 点击后 10 行），断言「筛后 = 10」字面不成立。同规则下 Bundesliga：8 → 展开 19。**该行为符合需求正文 S5-3「筛选后 >8 条也应有展开按钮」**，是 §五 B8 与 §P8-S5-3 互相矛盾，需需求方改 B8 措辞 |
| B9 | 赛季 9 行 / 国家队 12 / 2023/2024 两行 / 展开 1 条 | 真通过 | 9 / 12 / 2 / 1（点击首行后 `tour-row=1`） |
| B10 | 曲线存在 + 峰值文案 | 真通过 | `{line:1, dots:1}`；`当前 €10.4m · 峰值 €50.3m（2021-10）· 66 次记录` |
| C1 | 2141047 `/stats` 空态 | 真通过 | `stats-empty=1`、`pitch=0`、文案 `本赛季暂无深度数据 / ← 返回概览`，返回链接存在 |
| C2 | 2141047 `/career` 2 行、无图、不崩 | 真通过 | 2 行、`mv-chart=0`、200；另测 1681822（`startDate` 为毫秒数字）`/career` = 200 |
| C3 | 2141047 `/matches` 1 行、无展开 | 真通过 | 1 行、`expand=0`、chips=2（`全部 1` + `Club Friendlies 1`） |
| C4 | 无未降级破图 | 真通过 | 概览/数据/生涯 `naturalWidth===0` 数 = **0** |
| C5 | 照片 403 → 首字母块 | 真通过 | 文本 `G`、`width 68px`、`font-size 29px`（≈68×0.42）、h1 18px |
| D1 | stats 截图 `overflowX:false`、`failedImgs:0` | 真通过 | `DIAG {"failedImgs":0,"overflowX":false,"offenders":[]}` |
| D2 | 390px 四 tab 无溢出 | 真通过 | 4/4 `sw=375, cw=375` |
| D3 | 深色可读、线条可见 | 真通过 | 暗色下四个 tab 共 406 个叶子文本，对比度 <3:1 数 = **0**（body bg `rgb(26,26,26)`）；分隔线/球场线用 `--fm-line` 可辨，但球场线仅 1.14:1（见 §3-2，属对比度偏弱而非不可见） |
| D4 | Hero/属性表未回退 | 真通过 | 与 `/tmp/qa-shots/r1-before.png` 对比：头像 68、h1 18px/23px 高、属性 7 项两列同序同位置；**注意两图主题不同**（基线亮色、本次 `html.dark`），属本地主题偏好，非代码回归 |
| D5 | 无「赛季与赛事」；「生涯与荣誉」只在生涯 | 真通过 | 四 tab 均 `赛季与赛事=false`、`生涯与荣誉=false`；`球队履历/奖杯` 仅 `/career` 为 true |
| E1 | 1408580：59 点/16 球/41 条/5 组 | 真通过 | `{shots:59, goals:16, bars:41, groups:5}` |
| E2 | 1200984：7 格含失球/扑点 | 真通过 | 7 格，文本含 `失球 22`、`扑出点球 0/2`；位置分布块已按 <2 条不渲染 |
| E3 | 赛季标签取 `mainLeague.season` | 真通过 | 1408580 标题 `2025/2026 · Ligue 1`（非 2026/2027） |

补充（非验收项，本次顺手复验）：`npx eslint components/player "app/players/…/page.tsx"` → **0 error / 3 warning**（3 个均为既有队徽 `<img>`）；教练 43009 hero 位置 = `教练`（中文，无 traits 数据故不渲染技术特点块）；`/players/1681822/career`、`/players/43009/career`、`/players/1160078` 均 200；1200984 技术特点 `出击解围 68 / 失球 9 / 扑救成功率 21 / 高空球拦截 49 / 零封 3 / 长传成功率 61` 全中文。

---

## 三、已知残留问题（含影响面与建议）

| # | 问题 | 影响面 | 证据（本次实测） | 建议 |
| --- | --- | --- | --- | --- |
| 1 | **深滚后顶栏滚走，tab 栏上方留 56px 内容带**（REV-14 未修） | `/players/{id}/stats`、`/career` 等长页；`/stats` 可滚 3184px，滚到 1200 时肉眼可见「正文裸奔带」 | `scrollY=1200 → header.top=-385、tabs.top=56`，`elementFromPoint(300,10)` 命中正文百分位数字 `80` | 根因 `app/globals.css:72-75` 的 `html,body{height:100%}`（白名单外）；改 `top:0` 会直接让 B2 判失败。**单独立项**（同时影响 teams/match/leagues 四个板块） |
| 2 | **球场线条对比 1.14:1（暗）/ 1.09:1（亮）**，边线近乎不可见 | 数据页 `[data-p8=pitch]` 两个视图；球员页唯一「图形化」卖点，弱机/强光下几乎只剩射门点 | `stroke rgb(56,56,56)` on `fill rgb(47,47,47)` = **1.14:1**（WCAG 非文本要求 3:1） | 根因是需求书指定「草皮 `--fm-hover` + 线条 `--fm-line`」，这两个 token 本为相邻层级。需需求方批准一个「图形线」语义变量（如 `--fm-graphic-line`），或改用 `--fm-ink-4` + `opacity .35` |
| 3 | **亮色模式次级标签 2.4–2.7:1**（分组标题、百分位数字、副标题、`每 90 分钟`） | 新球员页数据 tab 亮色下 140 个叶子中 52 个 <3:1；**站点级既有**：`/teams/8456/squad` 109/140、`/leagues/47/table` 78/303 同样低 | `--fm-ink-4 #9f9f9f` on `#fff` = 2.65:1；`每 90 分钟` 2.43:1 | 非本轮引入（token 与 spec 一致）。建议全站级统一把 `--fm-ink-4` 从 `#9f9f9f` 调到 `#767676`（4.5:1）或在亮色下改用 `--fm-ink-3` |
| 4 | **数据值仍是英文**：国名 `Faroe Islands`、对手 `Toulouse`、联赛 `Ligue 1` | 所有球员页；后卫/门将样本首屏可见 | 1681822 属性行 `国籍 | Faroe Islands`；比赛行 `Ligue 1 / Toulouse` | 标签级已全中文，剩数据值。建议下轮在 `labels.ts` 加 `COUNTRY_ZH`（约 200 条）与常用联赛名映射 |
| 5 | **身价曲线横轴按点序等距，非日期等比** | 生涯页 `mv-chart`：2019-12→2026-11 共 66 点，早期半年一点、后期一月一点，导致 2021-10 峰值落在 6% 处，视觉上「早期被压缩」 | `polyline` 66 点 x 均匀 34→314；峰值 idx=4 / x=51.23 | 文案（€50.3m / 2021-10 / 66 次）正确，仅几何失真。建议下轮改 `x = (date - t0)/(t1 - t0)` |
| 6 | **射门点重叠成一团**：13 球集中在右侧禁区，灰色点压在绿色进球点上（0.55 半透明叠加） | 数据页射门视图；进球与非进球不易区分 | 截图 `st-3.png`：3 个绿色进球点被 10 个灰点包围，中心几乎糊成一块 | 建议「非进球先画、进球后画 + 进球点描边」，或按 xG 排序绘制 |
| 7 | 移动端赛季表球队名省略号（`Borussia Mön…` 16 处） | 390px 生涯页 | 探针 `truncCount=16`，`Borussia Mön… / Nottingham F…` | 有 `text-overflow: ellipsis`，属可接受降级；若在意可移动端隐藏「球队」列或两行折行 |
| 8 | 「该赛事暂无出场记录」不可达（死代码） | 比赛页 | chip 集合由 `recentMatches` 聚合，任何 chip ≥1 场 | 保留为防御分支，但不应计入「已实现需求」（与 05 报告一致） |
| 9 | `/teams/999999999`、`/match/999999999`、`/leagues/999999/table` 仍 **500** | 全站（非本轮白名单） | 本次实测 500/500/500 | 下一轮把 `typeof id === "number"` 守卫推广到 teams/match/leagues 详情页 |
| 10 | 截图主题不一致：基线亮色、本次暗色 | 仅影响 D4 目视比对 | `document.documentElement.className = "dark"`（本地偏好持久化） | 非代码回归；建议第 1 棒在亮色下再看一眼数据页（我补测了亮色文字对比度，未补亮色截图） |

---

## 四、变更文件清单（绝对路径）

共 **12 个**文件，全部落在需求书白名单内（`app/players/[id]/[[...tab]]/page.tsx` + 新建 `components/player/**`）。

```
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/app/players/[id]/[[...tab]]/page.tsx   9507 B  14:03  (改)
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/components/player/CareerPanel.tsx      10736 B  14:02  (新)
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/components/player/labels.ts            11794 B  13:51  (新)
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/components/player/MatchesPanel.tsx       4106 B  13:53  (新)
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/components/player/MvChart.tsx            5751 B  13:54  (新)
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/components/player/OverviewPanel.tsx     11248 B  13:52  (新)
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/components/player/PitchPanel.tsx         8887 B  13:52  (新)
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/components/player/PlayerTabs.tsx         1732 B  13:54  (新)
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/components/player/RecentRow.tsx          3271 B  13:54  (新)
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/components/player/StatsPanel.tsx         5225 B  13:52  (新)
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/components/player/types.ts               3460 B  13:51  (新)
/Users/<user>/WorkBuddy/2026-11-11-11-19-52/fotmob-clone/components/player/ui.tsx                 1617 B  13:52  (新)
```

未改动（mtime 早于本轮）：`app/globals.css`(12:15)、`app/layout.tsx`(11:45)、`lib/**`、`app/api/**`、`components/layout|team|match|ui/**`。

---

## 五、给第 1 棒的终审建议

**有条件通过。**

1. 7 项门禁全过、31 条需求里 30 条真通过，唯一「不通过」的 B8 是需求书 §五 与 §P8-S5-3 自相矛盾（现行为「筛后 8 行 → 点展开 10 行」符合正文），属文档缺陷不是实现缺陷，请在第 1 棒把 B8 措辞改掉而不是打回代码。
2. 需要你知情并接受的三项视觉/体验残留：长页深滚后 tab 上方 56px 内容带（根因在禁改的 `globals.css`）、球场线条 1.14:1 近乎不可见（根因是 spec 指定的 token 组合）、亮色次级标签 2.65:1（站点级既有）。
3. 若这三项都必须本轮解决，则改为「打回」——但每一条都要求改白名单外的文件或改需求，单靠第 5 棒的权限无法闭环。

---

## 六、本轮新增的技术债

1. **图形语义缺变量**：球场/曲线依赖 `--fm-line` 与 `--fm-hover` 这对「相邻色」画图形，两套主题都只有 ~1.1:1。缺一个 `--fm-graphic-line` / `--fm-chart-line`。
2. **图表时间轴按索引映射**：`MvChart` 用点序而非日期做 x，数据点疏密不均时形状失真；以后加「区间缩放」会放大这个问题。
3. **窗口格式化函数散落**：`labels.ts` 同时承担中文化、金额、日期（`matchDay` 固定 Asia/Shanghai）、截断（`clampWords`）、聚合（`trophyRows`）五类职责，已 11.8 KB；下轮再加国家/联赛映射会继续膨胀，建议拆 `labels/` 目录。
4. **类型全 optional + 断言兜底**：`PlayerDataExt` 字段全部可选，`OverviewPanel` 仍有 4 处 `v.value as number`、`RecentRow` 有 `(m as { rating?: number })`。缺一个「payload → view model」的校验层，新球员字段缺失时只能靠运行期 `?? []` 兜。
5. **验收数字没有固化**：41 / 46 / 66 / 186 / 56 这些关键数字全靠人工探针，`scripts/` 里没有可重复执行的验收脚本；本轮 5 次「声称通过 vs 实测不通过」大多源于此。
6. **双主题无截图基线**：`shot.mjs` 不支持 `prefers-color-scheme` 切换，D3/D4 只能做计算色抽查和单主题截图，暗/亮两套视觉没有回归工具。
7. **`matches` 筛选语义混合**：「全部」与「具体赛事」共用一套 `slice(0,8)` + 展开逻辑，但筛选态的「全部 N 场」文案与按钮文案需各自维护；「该赛事暂无出场记录」永久不可达，属死代码。
8. **错误守卫只在球员页**：同样的 `id` 守卫模式没有抽成共用函数（`lib/` 禁改），teams/match/leagues 三个详情页仍会在非法 id 上 500，下轮复制粘贴会形成第四份实现。
9. **多段路径静默回落**：`/players/{id}/stats/extra/segments` 返回 200 并渲染 overview，语义上更像 404；当前按 spec 保留，但会掩盖外链拼写错误。
