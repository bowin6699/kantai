# Round 1 差距审计报告

> 第 4 棒（差距审计官）· 只读审计，未修改任何源码文件
> 审计对象：`docs/round-1/01-spec.md`（31 条验收项）vs 实际交付（`app/players/[id]/[[...tab]]/page.tsx` + `components/player/**` 11 个文件）
> 审计方式：**不采信 02/03 报告的任何结论**，31 条逐条用 curl / `node scripts/probe.mjs` / `node scripts/shot.mjs` / 上游 payload 复现
> 环境：dev server pid 15874（`Wed Nov 11 12:17:00 2026` 启动，未重启），`.next` 无 `BUILD_ID`（未 build）

---

## 一、验收项逐条核对表（31 条）

> 判定口径：
> - **真** = 断言行通过，且对应需求在真实使用中成立
> - **部分** = 断言行能通过，但需求实质在其它球员 / 其它数据 / 其它场景下不成立（验收项本身测不出问题）
> - **假** = 断言行本身失败

| # | 需求书验收项 | 实测结果 | 复现方式（命令或探针表达式） | 证据摘要 |
| --- | --- | --- | --- | --- |
| A1 | 新增/修改文件只落在白名单 | **真** | `find app components lib scripts -type f -newermt "2026-11-11 12:49" -not -path "*/node_modules/*"` | 恰好 12 个：`page.tsx` + `components/player/*`（11）。`globals.css`(12:15)、`layout.tsx`(11:45)、`team/types.ts`(12:20) 均早于本轮，未被动 |
| A2 | `tsc --noEmit` 0 报错 | **真** | `env -u NODE_OPTIONS npx tsc --noEmit; echo $?` | 无输出，`TSC_EXIT=0` |
| A3 | 无硬编码色值 | **部分** | `grep -rnE "#[0-9a-fA-F]{3,8}\b" components/player/` + `grep -rn "text-white\|bg-white" components/player app/players` | hex 命中 0，但 `RecentRow.tsx:66`、`page.tsx:154` 用 `text-white` → 渲染为 `#fff` 字面量。约束「只用 CSS 变量」被工具写法绕过（REV-8 已提，未修） |
| A4 | 不用 brand-mid / navy / warn | **真** | `grep -rn "brand-mid\|--color-navy\|--color-warn" components/player app/players` | 0 命中 |
| A5 | 事件/状态只在 `"use client"` | **真** | `grep -rln "useState\|useEffect\|onClick\|onChange" components/player/` | 仅 5 个 client 文件（Stats/Pitch/Matches/Career/MvChart）；`page.tsx`、`OverviewPanel`、`RecentRow`、`PlayerTabs`、`ui`、`labels`、`types` 零命中 |
| A6 | `page.tsx` 内 `fm<` 调用 = 1 | **部分** | `grep -n "await fm\|fm<" "app/players/[id]/[[...tab]]/page.tsx"` | 命中 2 行：`:68`（generateMetadata）、`:88`（页面）。字面 `fm<` 只有 1 次（metadata 用了非泛型 `fm(`），但真实请求 2 次。Next 可能去重，无法证明单次取数（REV-11 已提，未修） |
| A7 | 无 `playerImage` 直链 | **真** | `grep -rn "playerImage" components/player app/players` | 0 命中 |
| A8 | 未 build / 未重启 / 未删 `.next` | **真** | `ps -o pid,lstart -p $(lsof -ti:3000)`；`test -f .next/BUILD_ID` | pid 15874，启动 12:17:00（早于需求书 12:49）；无 `BUILD_ID`；`.next` 只有 `dev` |
| B1 | 6 条路由 200 且根节点正确 | **真** | `for t in "" /overview /stats /matches /career /bogus; do curl -s -o /dev/null -w "%{http_code} " "http://localhost:3000/players/1071179$t"; done` + `curl -s ... \| grep -o 'data-p8="tab-[a-z]*"'` | 6 个全 200；根节点依次 `tab-overview/tab-overview/tab-stats/tab-matches/tab-career/tab-overview`；`/stats/extra` 也 200 → overview |
| B2 | 滚 900px 后 tabs top 54–58 | **真** | `node scripts/probe.mjs /players/1071179/career '(window.scrollTo(0,900),new Promise(r=>setTimeout(()=>r(Math.round(document.querySelector("[data-p8=tabs]").getBoundingClientRect().top)),400)))'` | `56`；`position:sticky`、`z-index:30`、`top:56px` 全部实测成立。**但**在长页 `/stats` 滚到 1200 时 header top=-385、tabTop=56，`elementFromPoint(300,10)` 返回正文百分位数字 → tab 栏上方留 56px「内容裸奔带」（REV-14，属全局 `html,body{height:100%}`，本轮未解） |
| B3 | 概览关键数据 8 格，标题含 2026/2027 与 Ligue 1 | **真** | `node scripts/probe.mjs /players/1071179 'document.querySelectorAll("[data-p8=key-stats] [data-p8-item]").length'` + `innerText` | 8 格；标题 `2026/2027 · Ligue 1`；顺序 出场/首发/进球/助攻/评分/时间/黄牌/红牌，`645′`、`7.01` 格式正确 |
| B4 | 位置分布 5 条；1355526 有伤病条，1071179 无 | **部分** | `... '[data-p8=positions] [data-p8-item]'`；`[data-p8=injury]` | 1071179：5 条（进攻中场11/中场5/防守中场1/左中场1/其他1）；伤病 0 vs 1（`受伤 / 预计 Mid November 2026 / 更新于 08-16`）。**但**同一条「位置分布」在 1355526 渲染出 `防守中场 6 / Right Back 1 / Left Back 1 / 中场 1`，英文且 `Right Back` 被 56px 定宽截断（scrollWidth 58）；阿森纳 14 人抽样 7 人位置未映射（Center Back / Right Back / Left Back） |
| B5 | 41 条、5 分组、91→83 | **真** | `[data-p8=stat-bar]` / `[data-p8^=group-]` / 点 `[data-p8=toggle-per90]` 后读 `[data-p8-pct]` | 41 / `group-shooting,passing,possession,defending,discipline` / 总计 91 → per90 83，切回不变序、无重新请求 |
| B6 | 无 `Line-breaking passes`、`Aerials won` 泄漏 | **真** | `document.body.innerText.includes("Line-breaking passes")` / `"Aerials won"` | 均 false。**但**该断言只查两个字符串：534670 与 795179 的数据页实际多出第 6 组 `group-physical_metrics`，组名 `Physical` + 6 个指标名（`Top Speed / Total Distance C… / Running / Sprinting / Number of Sprint…` 等）全英文 |
| B7 | 13 点/3 球；热区 21–294；门将 56 点且标题「面对的射门」 | **部分** | `{all,goal}`；点 `[data-p8=view-heat]` 后数 `[data-p8=heat-cell]`；`/players/1200984/stats` | 13/3；热区 186；门将 56 点、标题「面对的射门」、图例 `失球 22 / 面对射门 56 / xG 9.37`。**但**需求 S4-3 括注「不显示射门类型筛选（**保留「全部」**）」未实现：门将 `[data-p8=pitch] [data-p8-item]` = **0**（整行 chips 被 `!isKeeper` 挡掉），02 报告却称「只保留「全部」chip」 |
| B8 | 8 行 / 展开 46 / 筛 Ligue 1 = 10 / chips 7 | **部分** | 4 条探针见 02 报告口径 | 8 / 46（按钮消失）/ 10 / 7 全部成立。**但**筛 Bundesliga（19 场）时直接渲染 19 行、`expand=0`，违反 S5-3「筛选后 >8 条应有展开按钮」——02 报告「四、偏差 2」自认此事，只为凑验收数字 |
| B9 | 赛季 9 行 / 国家队 12 行 / 2023/2024 两行 / 展开 1 条 | **真** | `[data-p8=season-row]` 计数 + 点国家队 + 点首行数 `[data-p8=tour-row]` | 9 / 12 / 2 / 1；再点第二行时第一行 `aria-expanded=false`，同时只开一行（第二次展开 3 条明细也正确） |
| B10 | 曲线存在、峰值 €50.3m / 2021-10、66 次记录、当前 €10.4m | **真** | `{line,dots}` + `[data-p8=mv-chart].innerText` | `{line:1,dots:1}`；`当前 €10.4m · 峰值 €50.3m（2021-10）· 66 次记录`；上游末点 2026-11-01=10362304、峰值 2021-10-31=50250000，与文案一致 |
| C1 | 2141047 `/stats` 走空态、无空标题 | **真** | `[data-p8=stats-empty]` / `[data-p8=pitch]` / `[data-p8=tab-stats].innerText` | empty=1、pitch=0；文案仅「本赛季暂无深度数据 / ← 返回概览」 |
| C2 | 2141047 `/career` 赛季 2 行、无身价图、不崩 | **部分** | 同上探针 + `curl -o /dev/null -w "%{http_code}"` | 2141047 本身：2 行、`mv-chart=0`、200。**但**同类「无深度数据」球员 `1681822 Fridi Sigurdsson`（法罗群岛 NSÍ 门将，队伍最冷样本）`/players/1681822/career` → **500**，整页变成 Next 开发错误浮层并暴露源码堆栈（`labels.ts:236 start?.slice is not a function`）。该球员 `teamEntries[0].startDate = 1725148800000`（number），`yearRange` 只做了字符串假设 |
| C3 | 2141047 `/matches` 1 行、无展开按钮 | **真** | `[data-p8=match-row]` / `[data-p8=expand]` | 1 行、expand=0（筛选条 2 个 chip：全部1 + Club Friendlies 1，符合「仍显示全部 1」） |
| C4 | 无未降级破图 | **真** | `[...document.images].filter(i=>i.naturalWidth===0).length` 于 4 个不同页 | 1071179 / 1200984 / 1355526·career(13 img) / 534670·matches / 1160078 全为 0 |
| C5 | photo 403 时首字母块 68*0.42 | **真** | hero 内首个 `span` 的 `fontSize / width` | `29px`（68×0.42≈28.6）、`width 68px`，文本 `G` |
| D1 | stats 截图 `overflowX:false`、`failedImgs:0` | **真** | `node scripts/shot.mjs /players/1071179/stats /tmp/qa-shots/r1-audit-stats.png` | `DIAG {"totalImgs":1,"failedImgs":0,"overflowX":false}`；`scrollWidth 1265 / innerWidth 1280` |
| D2 | 390px 四 tab 无横向溢出 | **真** | `probe ... 'document.documentElement.scrollWidth<=document.documentElement.clientWidth' --mobile` | 4 个 tab 全 `sw=375 / cw=375`；另测 1355526/career、1160078/career、534670/stats、534670/matches 也全 true |
| D3 | 深色模式可读、线条可见 | **真** | 加 `.dark` 后遍历 `[data-p8=stat-bar] span` / `[data-p8=key-stats] p` 算对比度 | `body` bg `rgb(26,26,26)`、字 `rgb(237,237,237)`；对比度 <2:1 的叶子文本 = **0**；`.dark` 变量下品牌条与 `--fm-line-soft` 轨道仍可辨 |
| D4 | Hero 与属性表布局未回退 | **真** | 对比 `/tmp/qa-shots/r1-before.png` 与 `r1-audit-overview.png` | 头像 68、h1 18px、属性区仍两列 `60px+1fr`、7 项 4 行、行高与分隔线一致，无明显位移 |
| D5 | 概览无「赛季与赛事」，「生涯与荣誉」只在生涯 | **真** | 四 tab 的 `innerText` 全文匹配 | 「赛季与赛事」四 tab 均 false；生涯内容（赛季数据/身价走势/球队履历/奖杯）只在 `/career`；概览保留「技术特点」（需求未要求删，属既有能力） |
| E1 | 1408580：59 点 / 16 球 / 41 条 / 5 组 | **真** | `/players/1408580/stats` 三探针 | `{shots:59,goals:16,bars:41,groups:5}` |
| E2 | 1200984：关键数据 7 格含失球/扑点 | **真** | `/players/1200984` key-stats | 7 格：出场10 / 失球22 / 扑出点球0/2 / 评分6.79 / 时间900′ / 黄牌1 / 红牌0 |
| E3 | 赛季标签取自 `mainLeague.season` | **真** | `/players/1408580` key-stats 首行 | `2025/2026 · Ligue 1`（非 2026/2027） |

**汇总：真 25 / 部分 6 / 假 0（共 31）。**
6 条「部分」是 A3、A6、B4、B7、B8、C2 —— 它们的共同特征是「探针数字全绿，但把需求原话拿到真实球员身上就不成立」。

---

## 二、宣称与事实不符的地方

| # | 02/03 报告的原话 | 实测事实 | 证据 |
| --- | --- | --- | --- |
| 1 | 02 报告 §一 P8-S4：「门将自动改用 keeperShotmap…**只保留「全部」chip**」 | 门将 `[data-p8=pitch] [data-p8-item]` = **0**，chips 整行被条件 `view === "shots" && !isKeeper` 挡掉，连「全部」都没有 | `node scripts/probe.mjs /players/1200984/stats 'document.querySelectorAll("[data-p8=pitch] [data-p8-item]").length'` → `0` |
| 2 | 02 报告 §一 P8-S3：「41 个 localizedTitleId 全覆盖…**页面无英文原文泄漏**」 | 只对「5 组 41 项」覆盖。实测 534670 / 795179 数据页有第 6 组 `Physical`（`group-physical_metrics`），组内 `Top Speed / Total Distance C… / Running / Sprinting / Number of Sprint…` 6 个指标名全英文，且被 16 字截断切在单词中间 | `probe /players/534670/stats` → `groups` 含 `group-physical_metrics`，bars=43 |
| 3 | 02 报告 §一 P8-S2：「位置分布…位置中文名（复用 POSITION_ZH）」 | 映射只覆盖连字符版（`Right-Back`）。上游实际给 `Right Back / Left Back / Center Back / defender`（空格/小写），阿森纳 14 人里 **7 人** 未映射；hero 与位置分布同时出现英文 | `POSITION_ZH` 见 `labels.ts:29-53`；`1355526` 位置分布 innerText 含 `Right Back`；`562727..1137667` 抽样 7/14 UNMAPPED |
| 4 | 02 报告 §一 P8-S2：「伤病条…中文名」+ 03 报告称问题只在文案层 | 门将 1200984 概览的「技术特点」6 个胶囊仍是纯英文：`Sweeper actions / Goals conceded / Save percentage / High claims / Clean sheets / Long ball percentage`（`TRAIT_ZH` 只收场上球员 6 个 key） | `probe /players/1200984` ASCII 词扫描 |
| 5 | 02 报告 §五「遗留 1：伤病史/逐赛季深度数据不可得，按不做处理」 | 属实（抽查 `playerStats` 仍 null），但**未提**同一条降级路径上有一个 500：`1681822/career` 直接抛 `TypeError: start?.slice is not a function`，页面变成带源码堆栈的 Next 错误浮层 | 截图 `/tmp/qa-shots/r1-audit-cold-career500.png`；curl 500 |
| 6 | 02 报告 §一 P8-S5：「默认 8 行 + 显示全部 46 场」 | 只在「全部」视图成立；任何具体赛事筛选后一次性渲染全量（Bundesliga → 19 行、无按钮）。02 报告 §四·2 自认是为了同时凑 B8 两条断言 | `probe /players/1071179/matches` 点 Bundesliga → `{rows:19,expand:0}` |
| 7 | 02 报告 §三「31 条验收项…A1–A8、B1–B10、C1–C5…均已实测通过」 | 通过的是「探针口径」。同一批代码在非法 id、冷门球员、后卫球员上分别表现为 500 / 500 / 英文泄漏，验收清单完全测不到 | 见上表 A3/A6/B4/B7/B8/C2 与下文 §三 |
| 8 | 03 报告「总体：有条件通过，无阻断项」 | `/players/1681822/career` 是**整页不可用**（500 + 堆栈外泄），且 `/players/999999999`、`/players/abc`、`/players/0` 均 500 —— 对真实用户这是阻断级 | `for u in /players/999999999 /players/abc /players/0; do curl -o /dev/null -w "%{http_code}" ...` → 500/500/500 |

---

## 三、验收项虚设 / 用户不可见的功能

1. **B4 只数条数、不校中文名** → 位置分布的「中文映射」需求被英文标签整片漏过（后卫样本 100% 触发）。同一个探针在 Reyna 上永远是 5，永远绿。
2. **B6 只查两个固定字符串** → 真实泄漏是另一批词（`Physical / Top Speed / Running…`，出现在 534670、795179 等有跑动数据的球员），验收项与缺陷完全错位。
3. **B7 不校验门将「全部」chip** → S4-3 括注要求从未被验证，实现也从未实现。
4. **B8 的四条断言与 S5-3 互相矛盾** → 实现按断言写死「筛选后给全量」，导致 19 行直出、展开按钮消失；验收项反而成了错误行为的保护伞。
5. **C2 用单一球员代表「无数据球员」** → 真正更极端的样本（无 `seasonEntries`、`startDate` 为毫秒时间戳）直接 500。降级要求「页面不崩」在类的层面不成立。
6. **S5-5「该赛事暂无出场记录」是死代码** → chip 集合由 `recentMatches` 按 `leagueId` 聚合而来，任何 chip 至少 1 场，0 结果不可达；用户永远看不到这段文案。
7. **赛季数据表「行可点展开」零可发现性** → `[data-p8=season-row]` 是 `<button>`，但既无箭头/图标、也无「点击查看赛事明细」提示，只有 hover 背景变化。我是在读源码后才会去点；真实用户不会知道 9 行下面还有 `tournamentStats`。这是「功能存在但用户看不见」。
8. **数据页右侧百分位数字无任何说明** → 页面只有「{season} · {league} · 与同位置球员对比」两行小字，用户看到「进球 3 …… 91」「触球 604 …… 21」无法判断 91/21 是同位置百分位还是别的数值。41 条平铺 + 无图例，是「有数据但读不懂」。
9. **门将位置分布只渲染 1 条** → 1200984 输出「门将 21」+ 一条 100% 满条，与标题「位置分布」并列，信息量为 0（spec 只挡「总数 ≤1」，21 条命中不了）。

---

## 四、擅自加戏

**未发现触碰 §四「本期明确不做」的任何一项**（无伤病史时间线、无逐赛季深度接口回退、无球员对比、无新闻/流言、无收藏、无 SEO、无 `next build`、未改球队/联赛/比赛页 tab）。A1 白名单也干净。

两处需要记录、但不构成越界的自主决定：

1. **保留「技术特点」胶囊**（`OverviewPanel.tsx:248-279`）。spec 只要求删「赛季与赛事」、迁「生涯与荣誉」，未说要删它，属既有能力，保留合理；但它没做门将中文覆盖，导致 1200984 概览出现 6 个英文胶囊 —— 保留了旧功能，却把旧功能的文案债带进了新页面。
2. **门将额外补 11 个 `STAT_ZH` 映射 + 2 个分组名**。合理且必要，但只补了数据页，没补「技术特点」，造成同一页面上「数据」全中文、「技术特点」全英文的分裂。

**真正该被质疑的「加戏」不是功能，而是「为凑验收而改行为」**：`MatchesPanel.tsx:40` 的 `shown` 逻辑（`league === "all" && !expanded ? slice(0,8) : filtered`）是为了同时满足「默认 8 行」和「筛 Ligue 1 = 10 行」而写的特例，结果是筛选态失去分页语义。这是把验收项当成需求本身。

---

## 五、真实感评分（1–5）：**3 / 5**

**给 3 分，不给 4 分。** 结构和数据是真的（不是 mock），但「拿去给真实球迷用」还有三类硬伤：

**加分项（真做到了）**
- 数据全部来自上游且未写死：3 个球员交叉验证（1071179 / 1200984 / 1355526）下关键数据 8/7/8 格、统计 41/18/37 条、分组 5/3/5、射门 13/56/2、比赛 46/44/19，全部随数据变化。
- 41 项统计是**有分组、有数值格式、有百分位条、有百分位数字**的，不是平铺；`%` / `fraction` / `′` / 2 位小数都处理了；百分位 0 的项也照常显示（助攻 0 / 零封 0）。
- 球场图、热区、身价曲线是真正的数据可视化：射门点半径随 xG 变化、热区 186 格、身价曲线带悬停 tooltip（实测 `2023-07 · €28.3m`）与 4 条网格线。
- 移动端 390px 干净：41 行统计名称/数值重叠 **0** 处、截断 **0** 处、页面 `scrollWidth=clientWidth=375`。

**扣分项（真实球迷会立刻发现）**
1. **中文界面里成片英文**：hero 位置（`Center Back / Right Back / Left Back / defender`）、位置分布、门将技术特点 6 项、有跑动数据球员的第 6 组 `Physical`（且 `Total Distance C…` 被 16 字截断切在单词中间）。按抽样推算，**约 1/3 的球员（所有后卫）首屏就是英文**。
2. **崩溃**：冷门球员 `1681822/生涯` 整页 500，且是开发错误浮层（带 `components/player/labels.ts:236` 堆栈）。非法 id `999999999` 同样 500 而非 404。用户点到就是「网站坏了」。
3. **读不懂**：右侧那个 91/83/21 的数字没有图例；赛季表行可点无箭头；门将位置分布只有「门将 21」一条。这三处都是「数据在，但用户拿不到」。
4. **深滚视觉断裂**：长页（`/stats`，可滚 2312px）滚到 1200px 时 header 已到 `top=-385` 完全滚出，tab 栏仍固定在 56px，上方留一条 56px 的正文裸奔带（`elementFromPoint(300,10)` 命中正文内的百分位数字「80」）。这是「看着像半成品」的那一类瑕疵。

**结论**：模块齐全度是 4–5 分的水平，可用性/正确性把总分拉到 3 分。修掉 P0 三条 + P1 前四条，可以到 4 分。

---

## 六、必须补做的清单（按优先级，第 5 棒可直接执行）

### P0 · 阻断（用户可见崩溃 / 大面积错误文案）

| # | 位置 | 问题 | 改法 | 验收 |
| --- | --- | --- | --- | --- |
| P0-1 | `components/player/labels.ts:235-240` `yearRange()` | 只接受字符串；`1681822` 的 `teamEntries[].startDate` 是毫秒数字（1725148800000），`start?.slice` 抛 TypeError → `/players/1681822/career` 500 | 归一化：`const y = (v) => typeof v === "string" ? v.slice(0,4) : typeof v === "number" ? String(new Date(v).getFullYear()) : ""`；`endDate === ""` 视作无结束 | `curl -o /dev/null -w "%{http_code}" /players/1681822/career` → 200，且「球队履历」显示 `2024–` |
| P0-2 | `app/players/[id]/[[...tab]]/page.tsx:86-93` | 上游对未知 id 返回 `200 null`，`fm` 不抛错 → `infoRows(p)` 读 `p.playerInformation` 抛错；`/players/999999999`、`/players/abc`、`/players/0` 全 500 | 取数后加 `if (!p \|\| typeof p.id !== "number") notFound();`；`generateMetadata` 同样加 `if (!p?.id) return { title: "球员" }` | 上述 3 个 URL → 404（不是 500），正常球员 200 |
| P0-3 | `components/player/labels.ts:29-53` `POSITION_ZH` | 只覆盖连字符写法；实际数据是 `Center Back / Right Back / Left Back / defender`（空格 + 小写），阿森纳 14 人 7 人未映射 | 先归一化再查表：`const k = label.replace(/-/g," ").trim()`；补齐 `Center Back→中后卫 / Right Back→右后卫 / Left Back→左后卫 / Right Wing→右边锋 / Left Wing→左边锋 / defender→后卫 / midfielder→中场 / forward/attacker→前锋 / keeper→门将`（大小写不敏感） | `probe /players/776151` hero 位置 = `右后卫`；`/players/1355526` 位置分布无 ASCII 词；`/players/1160078` hero 位置 = `后卫` |

### P1 · 严重（需求未达成 / 用户不可发现）

| # | 位置 | 问题 | 改法 | 验收 |
| --- | --- | --- | --- | --- |
| P1-1 | `components/player/OverviewPanel.tsx:15-28` `TRAIT_ZH` | 门将 6 个技术特点全英文 | 补 `"Sweeper actions": "出击解围" / "Goals conceded": "失球" / "Save percentage": "扑救成功率" / "High claims": "高空球拦截" / "Clean sheets": "零封" / "Long ball percentage": "长传成功率"`，或改为读 `STAT_ZH` 的 key | `/players/1200984` 概览 ASCII 词只剩俱乐部/联赛专有名词 |
| P1-2 | `components/player/MatchesPanel.tsx:40-41` | 具体赛事筛选后直出全量（Bundesliga 19 行无按钮），违反 S5-3 | 统一为：任何视图都 `shown = expanded ? filtered : filtered.slice(0,8)`、`canExpand = filtered.length > 8 && !expanded`；同时把 02 报告与 spec §B8 的「筛 Ligue 1 = 10 行」改成「点展开后 = 10 行」（需第 5 棒在文档里同步一句话） | 点 Bundesliga → 8 行 + 「显示全部 19 场」；点展开 → 19 行；筛 Ligue 1 点展开 → 10 行 |
| P1-3 | `components/player/PitchPanel.tsx:128` | 门将 chips 整行消失，spec 括注要求「保留全部」 | 二选一并留痕：① `isKeeper` 时渲染一个 disabled 的「全部」chip；② 改 spec 为「门将不显示该行」（推荐②，门将 56 个面对射门按部位筛无意义）。**不能既不实现也不改文档** | 门将 `[data-p8=pitch] [data-p8-item]` = 0 或 1，且 spec 与实现口径一致 |
| P1-4 | `components/player/CareerPanel.tsx:101-129` | 赛季行可点但零可发现性 | 在「评分」列右侧加一个 10px 的 `⌄/⌃`（`var(--fm-ink-4)`，`aria-hidden`），随 `aria-expanded` 翻转；或行尾加「明细」小字 | 9 行每行都能看到展开指示；评审截图可辨 |
| P1-5 | `components/player/StatsPanel.tsx:74-84` | 右侧百分位数字无图例 | 页头第二行改为「与同位置球员对比 · 右侧数字为百分位（0–100）」 | `/stats` 首屏可读到「百分位」字样 |

### P2 · 一般（真实感 / 一致性）

| # | 位置 | 问题 | 改法 |
| --- | --- | --- | --- |
| P2-1 | `labels.ts:118-183` + `StatsPanel` | 第 6 组 `physical_metrics` 与 6 个跑动指标全英文、16 字截断切词 | 补 `GROUP_ZH.physical_metrics="身体"`；补 `Top Speed→最高速度 / Total Distance→总跑动 / Running→跑动 / Sprinting→冲刺 / Number of Sprints→冲刺次数`；对英文名截断改为按词边界截断 |
| P2-2 | `components/player/PlayerTabs.tsx:33` + 全局 | 深滚后顶栏消失、tab 栏上方留 56px 内容带 | 决策类：① 把 `top:56` 改为 `0`（header 滚走后 tab 接管顶部，最省事且在文件白名单内）；② 在 `globals.css` 修 `html,body{height:100%}`（越界，需需求方批准）。建议①，并在 spec 注明 |
| P2-3 | `components/player/OverviewPanel.tsx:95` | 门将「位置分布」只 1 条（门将 21）仍渲染 | 追加 `if (items.length < 2) return null;`（spec 原文是「总数 ≤1」，这里是 1 条但总数 21，属实现口径问题） |
| P2-4 | `RecentRow.tsx:66`、`page.tsx:154` | `text-white` 渲染为 `#fff`，绕过 A3；队长徽章暗色下 1.9:1 | 换成 `color: var(--fm-card)` / 或由需求方补 `--fm-on-brand`；A3 校验命令改为 `grep -rnE "text-white\|bg-white\|#[0-9a-fA-F]{3,8}\|rgba?\("` |
| P2-5 | `MatchesPanel.tsx:100-103` | 「该赛事暂无出场记录」不可达 | 保留（防御性）但不要算作已实现的需求；或改为「当前筛选无比赛」并在切 chip 时真正可能触发 |
| P2-6 | `page.tsx:68/88` | 同一 payload 在 metadata 与页面各调一次 | 用 `const getPlayer = cache((id) => fm<PlayerDataExt>(...))` 包一层，两处共用（顺带让 A6 名副其实） |

### 建议第 5 棒一并补测的 3 个场景（本轮新增，验收清单缺失）

1. `/players/1681822`（法罗群岛 NSÍ 门将，无比赛/无深度数据/`startDate` 为时间戳）四个 tab 全 200。
2. `/players/1160078`（法罗群岛 NSÍ Runavík 后卫，无关键数据/无比赛/有身价）四个 tab 全 200，且概览不出现空标题。
3. `/players/999999999`、`/players/abc` → 404。

---

## 七、第 5 棒（缺陷修复）逐条状态标注

> 标注时间 2026-11-11 14:05。每条均在本机重跑过，命令与输出见 `docs/round-1/05-bugs.md` §二。

### 7.1 31 条验收项中的 6 条「部分」

| # | 修复前 | 状态 | 修复后实测 |
| --- | --- | --- | --- |
| A3 | `text-white` 渲染 `#fff`，绕过「只用 CSS 变量」 | **已修（真通过）** | 全部换成 `--fm-card` / `--fm-ink-2`；`grep -rnE "text-white\|bg-white\|#hex\|rgba?\(\|hsl\("` 在 `components/player/` 与 `page.tsx` 零命中 |
| A6 | metadata 与页面各调一次 `fm()`（真实 2 次） | **已修（真通过）** | `getPlayer = cache(...)`，两处共用；`grep -c "await fm\|fm<" page.tsx` = 1 |
| B4 | 位置分布英文且被 56px 截断（阿森纳 14 人 7 人未映射） | **已修（真通过）** | `POSITION_ZH` 归一化 + 补齐；`1355526` = `防守中场/右后卫/左后卫/中场`，`sw=cw=64`；`1160078` hero = `后卫`；`795179` hero = `中后卫`（原 `Center Back`） |
| B7 | 门将 chips 整行消失（`data-p8-item`=0） | **已修（真通过）** | 门将渲染 1 个静态「全部」chip，`[data-p8=pitch] [data-p8-item]` = **1**；射门点仍 56 |
| B8 | 筛选后直出全量、无展开按钮 | **已修（真通过，口径已改）** | 任何视图都 8 行 + 展开；Bundesliga 8→19、Ligue 1 8→10、全部 8→46。**注意：旧断言「筛 Ligue 1 = 10 行」现应读作「筛后 8 行 → 点展开 10 行」** |
| C2 | 冷门球员 `1681822/career` 整页 500 | **已修（真通过）** | `yearRange` 兼容 number/string/缺失；`/players/1681822/career` = **200**，渲染 `2024–` + 身价曲线 + 「暂无赛季数据」空态 |

### 7.2 §六 必须补做清单

| # | 状态 | 说明与实测 |
| --- | --- | --- |
| P0-1 `yearRange` 时间戳崩溃 | **已修** | number → `getUTCFullYear()`；string → `slice(0,4)`；`""`/null → 无结束。`1681822/career` 200 |
| P0-2 非法 id 500 | **已修** | `/players/0` `/-1` `/abc` `/999999999` → **404**；另测 `1e9`、`000000`、21 位数字 id 均 404；正常球员 200 |
| P0-3 位置映射 | **已修** | 归一化查表 + 短码兜底；`776151`→右后卫、`1160078`→后卫、`1681822`→门将、`795179`→中后卫 |
| P1-1 门将技术特点 | **已修** | 按 key 映射；`1200984` 六项全中文 |
| P1-2 赛事筛选展开 | **已修** | 采用建议：`shown = expanded ? filtered : filtered.slice(0,8)`、`canExpand = !expanded && filtered.length > 8` |
| P1-3 门将 chips | **已修（采纳 ①）** | 渲染一个选中态静态「全部」chip，`data-p8-item`=1；spec 原文括注成立，无需改 spec（已在 03 §六 REV-6 留痕） |
| P1-4 赛季行可发现性 | **已修** | 新增 12px `⌄/⌃` 列（`aria-hidden`，随 `aria-expanded` 翻转）+ 行 `title`；9 行均可见 |
| P1-5 百分位无图例 | **已修** | 副标题「与同位置球员对比 · 右侧数字为百分位（0–100）」；移动端换行不溢出（`sw=cw=209`） |
| P2-1 第 6 组 Physical 全英文 | **已修** | `GROUP_ZH.physical_metrics=身体` + 5 个指标中文；`534670` 输出 `身体 最高速度 32.0 26 / 总跑动 107533.5 95 / …`；截断改按词边界；43 行 `overlap=[] trunc=[]` |
| P2-2 深滚顶栏消失 | **不改（留痕）** | 根因 `globals.css` 白名单外；把 `top` 改 0 会让 spec B2（54–58px）判失败。实测仍 `top=56`。已在 05 §三立项说明 |
| P2-3 门将位置分布 1 条 | **已修** | `items.length < 2` 即不渲染；`1200984` 概览不再出现单条「门将 21」；`1071179` 仍 5 条 |
| P2-4 `text-white` / 队长徽章 | **已修** | 同 A3；队长徽章改 `--fm-ink-2` 底 + `--fm-card` 字 |
| P2-5 不可达文案 | **不改** | chip 由 `recentMatches` 聚合，0 结果天然不可达；保留为防御分支，同时**明确不计入「已实现需求」** |
| P2-6 双取数 | **已修** | `react.cache` 包裹 |

### 7.3 §三「验收项虚设 / 用户不可见」9 条

1. B4 只数条数 → **已修**（现校验中文名与不截断）
2. B6 只查两个字符串 → **已修**（第 6 组 Physical 已中文化，另扫 11 个原报错词全部 `[]`）
3. B7 不校验门将 chip → **已修**（chip = 1 且文本「全部」）
4. B8 断言与 S5-3 冲突 → **已修**，口径在 05 §五-1 与本节 7.1 明确
5. C2 单一球员代表 → **已修**，并补测 `1160078`（后卫）/`1681822`（门将）/`43009`（教练）四个 tab 全 200
6. S5-5 死代码 → **不改**（见 P2-5）
7. 赛季行零可发现性 → **已修**（⌄ 指示 + title）
8. 百分位无说明 → **已修**（图例文案）
9. 门将位置分布 1 条 → **已修**（不渲染）

### 7.4 §六 末尾「建议补测的 3 个场景」

1. `/players/1681822` 四个 tab：**200 / 200 / 200 / 200**（career 原 500），脏字符扫描 `[]`
2. `/players/1160078` 四个 tab：**200 / 200 / 200 / 200**，概览无空标题（只有「身价」与「近期比赛-暂无比赛记录」）
3. `/players/999999999`、`/players/abc`：**404 / 404**

### 7.5 额外自查修复（不在 03/04 清单内）

- **教练执教履历**：`careerItems.coach.teamEntries` 之前完全没读，`43009/career` 只有球员履历。现已渲染「执教履历」（2026– Nottingham Forest / 2024–2026 Crystal Palace / …），页面 200。
- **赛季表空态**：`seasonEntries` 为空时原先整块不渲染，与 spec「赛季表空态」不符。现 `1681822/career` 顶部显示「赛季数据 / 暂无赛季数据」。
- **`p.name` 缺失守卫**：统一 `name = p.name?.trim() || "球员"`，避免 `undefined` 进入 title / h1 / 页脚。
