# Round 1 缺陷修复报告

> 第 5 棒（缺陷修复 + 对抗性测试）· 依据 `01-spec.md` / `02-impl.md` / `03-review.md` / `04-audit.md`
> 实测时间：2026-11-11 13:50–14:10
> 环境：dev server **未重启**（pid 15874，启动 `Wed Nov 11 12:17:00 2026`）、未 `next build`、未删 `.next`
> 改动文件：12 个，全部在白名单内（`app/players/[id]/[[...tab]]/page.tsx` + `components/player/*`）
> `lib/**`、`app/layout.tsx`、`components/layout/**`、`app/globals.css`、`app/api/**` **零改动**（`find app components lib scripts -newermt "2026-11-11 13:50"` 恰好命中这 12 个）

---

## 一、修复清单

| 来源 | 问题 | 根因 | 修法 | 验证结果 |
| --- | --- | --- | --- | --- |
| REV-1 / AUD-P0-2 | 未知 / 非法球员 id 返回 **500** 而非 404 | 上游对未知 id 返回 `200 null`，`fm()` 不抛错 → `p` 为 null → `infoRows(p)` 读 `playerInformation` 抛 TypeError，`catch { notFound() }` 走不到 | `page.tsx` 取数后 `if (!isPlayer(p)) notFound()`（`isPlayer` = `p && typeof p.id === "number"`）；`generateMetadata` 同样守 `if (!isPlayer(p)) return { title: "球员" }`。**未改 `lib/fotmob.ts`**（白名单外），守卫全部收在页面层 | `/players/0` `/players/-1` `/players/abc` `/players/999999999` → **404 404 404 404**；`/players/1071179` → 200 |
| AUD-P0-1 / 必修 2 | `/players/1681822/career` 整页 **500** | `teamEntries[0].startDate` 是**毫秒时间戳数字** `1725148800000`，`yearRange()` 里 `start?.slice` 对 number 不存在 → TypeError | `labels.yearRange()` 改为 `yearFrom(v)`：number → `new Date(v).getUTCFullYear()`，string → `slice(0,4)`，null/`""`/缺失 → `""`；`endDate === ""` 视作无结束。`types.TeamEntry.startDate/endDate` 放宽为 `string \| number \| null` | `/players/1681822/career` → **200**；页面渲染 `球队履历 2024– NSÍ Runavík` |
| REV-2 / AUD-P0-3 / 必修 3 | 位置名 `Center Back` / `Right Back` / `defender` / `keeper` 不翻译，且被 56px 列截断 | 映射表只收连字符写法（`Right-Back`），上游实际返回**空格写法 + 小写单词**（实测 `1355526` 返回 `Right Back` / `Left Back`，`1160078` 返回 `defender`，`1681822` 返回 `keeper`） | `POSITION_ZH` 全部改为小写归一化 key，新增 `normPos()`（小写 + `-`/`_`→空格 + 压空格）后再查表；补齐 Center/Right/Left Back、Wing Back、Winger、Keeper/defender/midfielder/forward/attacker，并加短码 `GK/RB/LB/CB/DM/CM/AM/RM/LM/RW/LW/CF/ST/SS`。位置分布列 `w-[56px] truncate` → `w-[64px] whitespace-nowrap` | `1355526` 位置分布：`防守中场 6 / 右后卫 1 / 左后卫 1 / 中场 1`；每列 `scrollWidth=64 clientWidth=64`（不再截断）；`1160078` hero 位置 = `后卫` |
| REV-3 / AUD-P1-1 / 必修 4 | 门将技术特点 6 项全英文 | `TRAIT_ZH` 只收了场上球员 6 个 **title**；门将是另一套词表，且上游给的是 `keeper_sweeper_actions` 等 key | 改为**按 key 优先**查表（`TRAIT_ZH[t.key] ?? TRAIT_ZH[t.title] ?? STAT_ZH[t.key] ?? t.title`），补齐门将 6 个 key + 6 个 title 兜底 | `/players/1200984` 技术特点：`出击解围 68 / 失球 9 / 扑救成功率 21 / 高空球拦截 49 / 零封 3 / 长传成功率 61` |
| AUD-A3 / REV-8 | `text-white` 渲染 `#fff`，绕过「只用 CSS 变量」，队长徽章暗色下 1.9:1 | 直接写 Tailwind `text-white` | `RecentRow` 评分块改 `color: var(--fm-card)`；队长徽章改 `background: var(--fm-ink-2)` + `color: var(--fm-card)`（亮 10.4:1 / 暗 11.3:1，按变量值计算） | `grep -rnE "#hex\|text-white\|bg-white\|rgba?(\|hsl("` → **零命中** |
| REV-4 | 分段控件 / chips / tab 选中态只靠颜色（`aria-pressed`、`aria-current` 全 null） | 未加语义属性 | 4 组分段控件 + 2 组 chips 加 `aria-pressed` 与 `role="group" aria-label`；4 个 tab `<a>` 加 `aria-current="page"`；门将「全部」chip 加 `aria-current` | `aria-pressed` 实测 `["false","true"]`；tab `aria-current` = `[null,null,null,"page"]` |
| REV-5 | 身价曲线只有 `onMouseMove`，键盘/触摸完全拿不到 66 个历史点 | svg 无 `tabIndex`、无 `onKeyDown`、只监听鼠标 | svg 加 `tabIndex={0}` + `onKeyDown`（←/→ 逐点、Esc 复位）+ `onPointerMove/onPointerLeave`；新增 `sr-only` 文本摘要 | 聚焦后 dispatch `ArrowLeft`：tooltip 由 `2026-11` 变 **`2026-10 · €3.9m`**；`tabindex=0`；`sr-only` 文案存在 |
| REV-6 / AUD-B7 | 门将射门类型 chips 整行消失（`[data-p8=pitch] [data-p8-item]` = 0），与 spec「保留『全部』」冲突 | 条件 `view === "shots" && !isKeeper` 整行挡掉 | 门将视图渲染**一个静态「全部」chip**（`data-p8-item`，选中态，无筛选行为），非门将保持 4 个可点 chip | `/players/1200984/stats`：`[data-p8=pitch] [data-p8-item]` = **1**，文本 = `全部` |
| REV-7 | 比赛日期用 `toLocaleDateString`，跨时区部署会 SSR/CSR 不一致、错一天 | 依赖运行环境时区 | `labels.matchDay()` 用 `Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai" })` 固定时区，非法日期返回 `—` | `1071179` 首行仍为 `11/7`（与修复前一致，说明未改变现有语义），且不再依赖 server TZ |
| REV-9 | `heatBins(heat)` 与 `maxBin` 每次渲染重算（含切视图、点 chip） | 渲染体内直接算 | `useMemo` 包 `bins`（依赖 `[heat,hasHeat]`）与 `maxBin`（依赖 `[bins]`），且放在 early-return 之前保证 hook 顺序 | 热区 186 格、射门 13 点均不变；React 无 hook 顺序告警 |
| REV-10 | `trophyRows(trophies)` 一次渲染算两次 | 判空与渲染各调一次 | `CareerPanel` 算一次 `tRows = trophyRows(trophies).slice(0,8)`，判空与 `<Trophies rows={tRows}>` 共用 | `43009/career` 奖杯 `Cup 2010/2011 ×1` 正常 |
| REV-11 / AUD-A6 / AUD-P2-6 | `generateMetadata` 与页面各发一次 `fm()`（真实调用 2 次） | 两处独立调用 | `const getPlayer = cache(async (id) => …)`（`react` 的 `cache`），两处共用，页面内 `fm<` 计数仍为 1 | `grep -c "await fm\|fm<" page.tsx` = 1；metadata title 与页面同源 |
| REV-12 | 4 个面板根节点缺 `data-p8` | 只给子块加了 | `overview` / `stats`（含空态）/ `matches`（含空态）/ `career`（含空态）根节点补 `data-p8` | `1681822` 概览：`["tabs","tab-overview","overview","mv-spark"]`；`stats` 空态页 `[data-p8=stats]` = 1 |
| REV-13 | 属性行 `key={r.label}` 会因 `Country`/`Citizenship` 同为「国籍」重 key | 用中文 label 当 key | 改 `key={`${r.label}-${i}`}` | tsc 通过；无重复 key 警告 |
| REV-15 | 全站无 `:focus-visible` 样式 | 无全局规则（`globals.css` 不可改） | `ui.tsx` 导出 `FOCUS` 类（`focus-visible:outline-2 outline-offset-1 outline-[var(--color-brand)]`），加到全部 tab / 分段控件 / chips / 展开按钮 / 赛季行 / 链接 / svg | `styleSheets` 中含 `focus-visible` 的规则数 = **1**（Tailwind 已产出）；程序化 `focus()` 不触发 `:focus-visible`，故 outline 仍 0px，与 REV-15 描述一致 |
| AUD-B6 / AUD-P2-1 | 第 6 组 `Physical` 及其 5 个跑动指标全英文，且 16 字截断切在单词中间 | 只覆盖了 spec 列的 41 项（5 组） | 补 `GROUP_ZH.physical_metrics="身体"` 与 `physical_metrics_topspeed/distance_covered/running/sprinting/number_of_sprints`；`clamp16` 改为按词边界截断 `clampWords` | `/players/534670/stats`：`身体 最高速度 32.0 26 / 总跑动 107533.5 95 / 跑动 26602.6 98 / 冲刺 2270.9 82 / 冲刺次数 105 80`；43 条行内 `overlap`、`trunc` 均为 **[]** |
| AUD-B8 / AUD-P1-2 | 具体赛事筛选后直出全量（Bundesliga 19 行、无展开按钮），违反 S5-3 | 为实现「筛 Ligue 1 = 10 行」写了 `league==="all" && !expanded` 特例 | 统一为 `shown = expanded ? filtered : filtered.slice(0,8)`、`canExpand = !expanded && filtered.length > 8`；**文档口径同步**：B8 的「筛 Ligue 1 → 10 行」应读作「筛 Ligue 1 → 8 行 → 点展开 10 行」 | 默认 8 行 + `显示全部 46 场`；筛 Bundesliga → **8 行 + 展开按钮**，点展开 **19 行**；筛 Ligue 1 → 8 → 展开 **10 行**；chips 7 个 |
| AUD-P1-4 | 赛季行可点但零可发现性 | 无指示符 | 表格新增第 7 列 12px `⌄/⌃`（`aria-hidden`，随 `aria-expanded` 翻转），并给行加 `title="展开/收起赛事明细"` | `[data-p8=season-row]` 首行 `innerText` 含 `⌄`；展开为 0 条明细时该格留空 |
| AUD-P1-5 | 右侧百分位数字无图例 | 只有「与同位置球员对比」 | 副标题改「与同位置球员对比 · 右侧数字为百分位（0–100）」 | `document.body.innerText.includes("右侧数字为百分位")` → **true** |
| AUD-P2-3 | 门将「位置分布」只有 1 条仍渲染 | 只挡了 `total <= 1`，没挡条数 | 追加 `if (items.length < 2 …) return null` | `1200984` 概览不再出现「位置分布 门将 21」；`1071179` 仍 5 条、`1355526` 4 条 |
| 自查 | 教练页生涯只有球员履历，执教履历（`careerItems.coach`）不可见 | 只读 `careerItems.senior` | `page.tsx` 额外取 `careerItems["coach"].teamEntries`，`CareerPanel` 复用 `History` 渲染「执教履历」 | `/players/43009/career` 出现 `执教履历 2026– Nottingham Forest / 2024–2026 Crystal Palace / …`，页面 200 |
| 自查 | `seasonEntries` 为空的球员生涯页直接不渲染赛季表，无 spec 要求的「空态」 | `hasSeasons ? <SeasonTable/> : null` | 改为始终渲染 `SeasonTable`（内部 `scopes.length===0` 已有「暂无赛季数据」空态） | `/players/1681822/career` 顶部显示 `赛季数据 / 暂无赛季数据`，其下曲线与履历照常 |
| 自查 | `p.name` 缺失会把 `undefined`/`null` 直接打进标题与页脚 | 直接插值 | `const name = p.name?.trim() \|\| "球员"`，metadata / h1 / Avatar / 页脚统一用它 | 全站脏字符扫描 0 命中（见 §二） |

**合计：修复 24 条（REV 14/15、AUD 全部 P0/P1 与 5/6 条 P2、必修 5 条全覆盖、自查 3 条）。**

---

## 二、对抗性测试结果

### 2.1 边界 id（HTTP 状态码）

```
$ for u in …; do curl -s -o /dev/null -w "%{http_code}" "http://localhost:3000$u"; done

/players/1071179                             200
/players/0                                   404   ← 修复前 500
/players/-1                                  404   ← 修复前 500
/players/abc                                 404   ← 修复前 500
/players/999999999                           404   ← 修复前 500
/players/999999999999999999999               404
/players/1e9                                 404
/players/000000                              404
/players/1071179/zzz                         200   （未知 tab 回落 overview，spec 要求 200）
/players/1071179/stats/extra/segments        200   （多段路径回落 overview）
/players/1071179/stats?tab=x                 200
```

上游行为证据（未改 `lib/`，只改页面守卫）：

```
$ curl -s "http://localhost:3000/api/fm/data/playerData?id=abc"
null
$ curl -s "http://localhost:3000/api/fm/data/playerData?id=0"
null
```

### 2.2 数据缺失 / 冷门球员（无统计、`startDate` 为时间戳）

样本：`1681822 Fridi Sigurdsson`（法罗群岛 NSÍ 门将，`firstSeasonStats` 空、`mainLeague.stats=null`、0 场比赛、`startDate=1725148800000`）、
`1160078 Lars Markmanrud`（后卫，`primaryPosition.label="defender"`，无深度数据、无比赛）、`2141047`（既有空态样本）。

```
/players/1681822                 200     /players/1681822/stats    200
/players/1681822/matches         200     /players/1681822/career   200   ← 修复前 500
/players/1160078                 200     /players/1160078/stats    200
/players/1160078/matches         200     /players/1160078/career   200

1681822/career 文本：赛季数据 | 暂无赛季数据 | 身价走势 | 当前 €50k · 峰值 €250k（2022-11）· 68 次记录
                   | 球队履历 | 2024– | NSÍ Runavík
1160078 概览文本：身价 | €61.6k | 峰值 €340k | 近期比赛 | 暂无比赛记录
1681822 概览模块：["tabs","tab-overview","overview","mv-spark"]（无空标题、无空壳区块）
```

### 2.3 教练（`isCoach: true`）

```
/players/43009          200
/players/43009/stats    200（无深度数据 → stats-empty）
/players/43009/matches  200（0 场 → 暂无比赛记录）
/players/43009/career   200

43009 生涯文本：赛季数据 | 2011/2012 Ried 3 0 0 — ⌄ | … 
              | 球队履历 2007–2011 Ried 84 场 · 6 球
              | 执教履历 2026– Nottingham Forest / 2024–2026 Crystal Palace / 2021–2023 Eintracht Frankfurt …
              | 奖杯 Cup 2010/2011 ×1
hero 位置：教练
```

### 2.4 脏字符扫描（`undefined` / `null` / `NaN` / `Invalid Date`）

探针：`JSON.stringify((document.body.innerText.match(/undefined|NaN|Invalid Date|null/g)||[]).slice(0,10))`

```
/players/1071179                  []
/players/1071179/stats            []
/players/1071179/matches          []
/players/1071179/career           []
/players/1200984                  []
/players/1200984/stats            []
/players/1200984/career           []
/players/1355526                  []
/players/1355526/stats            []
/players/1355526/career           []
/players/1681822                  []      ← 冷门球员（无统计）
/players/1681822/stats            []      ← 冷门球员空态
/players/1681822/career           []      ← 原 500 页
/players/1681822/matches          []
/players/1160078                  []      ← 冷门后卫
/players/1160078/stats            []
/players/43009                    []      ← 教练
/players/43009/career             []
/players/2141047/stats            []
/players/534670/stats             []
```

20 个 URL 全部 `[]`（0 命中）。

### 2.5 英文泄漏复扫（抽查 REV-2/REV-3/AUD-B6 的原始报错词）

```
$ node scripts/probe.mjs <url> 'JSON.stringify(["Right Back","Left Back","Center Back","defender","keeper","Sweeper actions","Save percentage","Physical","Top Speed","Line-breaking passes","Aerials won"].filter(s=>document.body.innerText.includes(s)))'

/players/1355526 → []
/players/1160078 → []
/players/1200984 → []
/players/43009   → []
/players/795179  → []
```

### 2.6 回归探针（防止修 bug 时打坏既有验收）

| 探针 | 结果 | spec 期望 |
| --- | --- | --- |
| 概览 key-stats / positions / injury / mv-spark（1071179） | `{key:8, pos:5, inj:0, spark:1}` | 8 / 5 / 0 / 1 ✅ |
| 1355526 位置分布 | `防守中场 6 / 右后卫 1 / 左后卫 1 / 中场 1`，`sw=cw=64` | 中文、不截断 ✅ |
| 1200984 关键数据 | 7 格（含「失球 22」「扑出点球 0/2」） | 7 ✅ |
| 1408580（E1/E3） | `{shots:59, goal:16, bars:41}`；标题 `2025/2026 · Ligue 1` | 59/16/41 ✅ |
| stats 1071179 | 41 条 / 5 组 / per90 后首条百分位 **83** | 41 / 5 / 83 ✅ |
| 射门 / 热区 | `13` 点、`3` 进球；热区 `186` 格 | 13/3；21–294 ✅ |
| 门将 1200984 射门 | `56` 点 | 56 ✅ |
| 比赛页 | 默认 8 行 + `显示全部 46 场`；展开 46；筛 Bundesliga 8→19；筛 Ligue 1 8→10；chips 7 | 8 / 46 / 10 / 7 ✅ |
| 生涯页 1071179 | 赛季行 9、含 `⌄`；`[data-p8=career]`=1 | 9 ✅ |
| 2141047 career | 赛季行 2、`mv-chart` 0 | ✅ |
| mv-chart 键盘 | `tabindex=0`，`ArrowLeft` → tooltip `2026-10 · €3.9m` | 可逐点 ✅ |
| sticky（滚 900px） | `56` | 54–58 ✅ |
| 移动端 390px 四 tab | `sw=375 / cw=375` 全 true | 无溢出 ✅ |
| tab 根节点唯一性 | 7 个球员 × 4 tab = 28 条路由，根节点均与 URL 对应 | ✅ |

### 2.7 缓存 / 响应时间（连打 10 次，`revalidate` 未改，仍 3600）

```
/players/1355526/career  ×10：
3.654 0.175 0.061 0.150 0.191 0.195 0.381 0.126 0.444 1.320  (s)
/players/1071179/stats   ×10：
0.567 0.219 0.201 0.045 0.063 0.067 0.081 0.090 0.113 0.154  (s)
```

无单调变慢（首条为 dev 编译冷启动，`1.320s` 属 dev 按需编译抖动，随后回落到 0.1s 级）；未出现缓存失效或内存增长迹象。

### 2.8 类型 / lint / 约束

```
$ env -u NODE_OPTIONS npx tsc --noEmit          → 无输出，TSC_EXIT=0
$ npx eslint components/player "app/players/[id]/[[...tab]]/page.tsx"
  → ✖ 3 problems (0 errors, 3 warnings)         ← 3 个均是既有队徽 <img> 的 @next/next/no-img-element
$ grep -rnE "#hex|text-white|bg-white|rgba?\(|hsl\(" components/player page.tsx → 无命中
$ grep -rn "playerImage" components/player app/players                        → 无命中
$ page.tsx 内 await fm / fm<                                                  → 1 处
$ page.tsx 内 onClick/onChange/useState/useEffect                             → 0 处
$ dev server pid 15874, lstart "Wed Nov 11 12:17:00 2026"                     → 未重启
```

---

## 三、未修的问题及理由

| 来源 | 问题 | 不修理由 |
| --- | --- | --- |
| REV-14 / AUD-P2-2 | 深滚后顶栏滚走，tab 栏上方留 56px「内容裸奔带」 | 根因是 `app/globals.css:72-75` 的 `html, body { height: 100% }`，**在禁改白名单内**。可行替代是把 `PlayerTabs` 的 `top: 56` 改成 `0`，但 spec §P8-S1 与 §五 B2 明确要求「滚 900px 后 tab 栏顶部在 54–58px」，改 0 会直接把一条既有验收判为失败。属「产品决策 + 全局 CSS」问题，不在本轮可单方面修的范围，建议单独立项（同时影响球队页/联赛页/比赛页）。 |
| AUD-P2-5 | 「该赛事暂无出场记录」仍是不可达代码 | chip 集合由 `recentMatches` 按 `leagueId` 聚合而来，任何 chip 至少 1 场，0 结果天然不可达。保留作为防御性分支（若上游将来给出无匹配数据的筛选），但**不计入「已实现的需求」**，已在报告口径中声明。 |
| AUD §三-6 | 同上（死代码） | 同上。 |
| 新发现（未在 03/04 列出） | 属性表「国籍」值仍是英文 `Poland` / `Austria` / `Faroe Islands`；归属联赛名 `Ligue 1`、对手队名也是英文 | 这是**数据值**不是标签，需要一张约 200 条的国名映射表；本轮缺陷清单未涉及，且原实现即如此（非本轮引入）。本轮只处理「标签级」英文泄漏（位置名、技术特点、统计名、分组名）。如需中文国名，建议单独排期，在 `components/player/labels.ts` 增 `COUNTRY_ZH` 并在 `infoRows` 做一次查表即可。 |
| 02 §五-1 | 伤病史时间线 / 逐赛季深度数据 | 上游确实不可得（`injuryInformation` 单对象、`playerStats` 返回 null、`leagueseasondeepstats` 恒空），spec §四已列为「本期不做」。 |
| 全站既有模式 | `/teams/999999999`、`/match/999999999` 同样 500 | 那些页面不在本轮白名单（只能改 `app/players/**` 与 `components/player/**`），未越界修。建议下一轮把同样的 `typeof id === "number"` 守卫推广到 teams/match/league 详情页。 |

---

## 四、回归验证：修复后重跑的路由 + 截图路径

### 4.1 路由矩阵（`curl -o /dev/null -w "%{http_code}"`）

```
/players/1071179               200   tab-overview      /players/1200984/stats     200
/players/1071179/stats         200   tab-stats         /players/1200984/career    200
/players/1071179/matches       200   tab-matches       /players/1355526            200
/players/1071179/career        200   tab-career        /players/1355526/stats      200
/players/1681822               200                     /players/1355526/career     200
/players/1681822/stats         200                     /players/1160078            200
/players/1681822/matches       200                     /players/1160078/career     200
/players/1681822/career        200  ← 修复前 500        /players/43009              200
/players/2141047/stats         200                     /players/43009/career       200
/players/534670/stats          200                     /players/1408580/stats      200
/players/0   /players/-1   /players/abc   /players/999999999      全部 404
/players/1071179/zzz      /players/1071179/stats/extra/segments    全部 200（回落 overview）
```

### 4.2 截图（`node scripts/shot.mjs`，1280×900 / DSF2，移动端 390×844）

| 文件 | 页面 | DIAG |
| --- | --- | --- |
| `/tmp/qa-shots/r5/overview-1355526.png` | 1355526 概览（位置分布中文 4 条 + 伤病条 + 无门将位置分布问题） | `failedImgs:0, overflowX:false` |
| `/tmp/qa-shots/r5/stats-534670.png` | 534670 数据页（含第 6 组「身体」5 项） | `failedImgs:0, overflowX:false` |
| `/tmp/qa-shots/r5/stats-gk-1200984.png` | 1200984 门将数据页（单个「全部」chip + 面对射门 56 点） | `failedImgs:0, overflowX:false` |
| `/tmp/qa-shots/r5/career-coach-43009.png` | 43009 教练生涯页（赛季表 + 执教履历 + ⌄ 指示） | `totalImgs:12, failedImgs:0, overflowX:false` |
| `/tmp/qa-shots/r5/career-cold-1681822.png` | 1681822 冷门球员生涯页（原 500；现「暂无赛季数据」+ 身价曲线 + `2024–`） | `failedImgs:0, overflowX:false` |
| `/tmp/qa-shots/r5/matches-1071179.png` | 1071179 比赛页（8 行 + 展开按钮 + 7 chips） | `failedImgs:0, overflowX:false` |
| `/tmp/qa-shots/r5/mobile-overview-1355526.png` | 390px 概览（位置列中文完整、无横向溢出） | `failedImgs:0, overflowX:false` |

看图结论：位置分布的中文名与占比条对齐、60px 列无截断；门将技术特点胶囊为中文；身体组数值列（`107533.5`）与名称列不重叠（几何探针 `overlap=[] trunc=[]`）；教练页「执教履历」与「球队履历」两条分隔线各 1px 无双线；冷门球员页空态居中、无空标题。

---

## 五、给第 6 棒（终检）的提示

1. **口径变更**：AUD-B8 的「筛 Ligue 1 = 10 行」现应理解为「筛 Ligue 1 → 8 行 → 点『显示全部 10 场』→ 10 行」。这是 spec §P8-S5-3「筛选后 >8 条也应有展开按钮」与旧验收断言的冲突，本轮按 spec 正文修正，已在 §一（AUD-B8）留痕。若终检仍按旧断言跑，会看到 8 而不是 10。
2. **门将 chips**：现为 1 个静态「全部」chip（`data-p8-item`=1），既满足 spec「保留『全部』」，也不引入无意义的部位筛选。
3. **REV-14 未修**，若终检把「深滚顶栏消失」计为失败项，请一并接受 `globals.css` 不可改这一约束。
4. 新增了 `[data-p8=overview|stats|matches|career]` 面板根节点，可与既有 `[data-p8^=tab-]` 同时使用；`stats`/`matches`/`career` 的空态也带根节点。
