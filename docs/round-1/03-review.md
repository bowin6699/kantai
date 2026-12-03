# Round 1 代码复核报告

> 第 3 棒（代码复核官）· 只读审查，未修改任何文件（`git status` 与「12:49 之后被修改的文件」清单与本轮改动前一致，共 12 个文件，全部在白名单内）。
> 审查对象：`app/players/[id]/[[...tab]]/page.tsx` + `components/player/**`（11 个文件）
> 实测环境：dev server `:3000`（pid 15874，`Wed Nov 11 12:17:00 2026` 启动，早于需求书 12:49，**未重启**；`.next` 无 `BUILD_ID`，**未 build**）
> 实测时间：2026-11-11 13:0x–13:1x

---

## 一、总体结论

**有条件通过** —— 需求书 §五 的 31 条验收项在真实浏览器里逐条复现成功（41 条百分位、13/3 射门、186 热区、46 场比赛、9/12 赛季行、€50.3m 峰值全部对得上，且换 3 个球员数据会变，不是写死的），tsc 0 报错、eslint 0 error；但有 **1 个运行时缺陷必须修**（无效球员 id 返回 500 而非 404，`notFound()` 分支实际不可达）+ **2 处英文泄漏**（`Right Back` 位置名被截断、门将技术特点 6 项全英文）**必须先修**再放行。

---

## 二、评分表

| 维度 | 分（1-5） | 依据 |
| --- | --- | --- |
| 正确性 | **4** | `resolveTab` 只认 `length===1` 且命中白名单，`/players/1071179/不存在的tab`、`/OVERVIEW`、`/stats/extra` 全部 200 且只渲染 `tab-overview`；两处 `params` 都 `await` 到位；`p?.xxx ?? []` 覆盖了缺字段（2141047 无 `positionDescription` 也不炸）。**扣分**：上游对未知 id 返回 `200 null`，`p` 为 null 时 `infoRows(p)` 抛 TypeError → `/players/999999999`、`/players/abc`、`/players/0` 均 **500**，`catch { notFound() }` 形同虚设。 |
| 服务端/客户端边界 | **5** | `page.tsx`/`OverviewPanel`/`RecentRow`/`PlayerTabs`/`ui`/`labels`/`types` 里 `onClick\|onChange\|onError\|useState\|useEffect` 命中数 **0**；`"use client"` 只在 5 个真正需要交互的文件（Stats/Pitch/Matches/Career/MvChart），无一处多余；传给 client 的全是纯 JSON（数组/字符串/数字），无 Date/Map/函数；`lib/fotmob.ts` 无任何 import（无 `server-only` 依赖），`teamLogo` 被 client 引用是安全的。 |
| 类型质量 | **4** | `tsc --noEmit` exit 0 无输出；全目录 **0 个 `any`**、**0 个 `as unknown as`**；`PlayerDataExt = Omit<PlayerData,…> & {...}` 的扩展方式干净，没污染 `components/team/`。扣分：字段全 optional 导致「类型只保证不为 undefined」不保证存在；`OverviewPanel` 里 filter 没用类型谓词，导致后面 4 处 `v.value as number`（如 `:190/:202/:203/:204`）；`RecentRow:5` 有 `(m as { rating?: number })` 的补字段断言。 |
| 样式合规 | **4** | `#hex`/`rgb()`/`hsl()` 0 命中、`shadow` 0 命中（探针 `boxShadow!=="none"` 元素数 = **0**）、无 `brand-mid/navy/warn`；字号分布 `18/15/13/12.5/12/11.5/11/10.5/10/9.5` 与全站既有页面完全同源（team/match 抽样同集合）；圆角 `3/4/5/7/14px` 也在既有区间内。扣分：2 处 `text-white`（`RecentRow:66`、`page.tsx:154`）是 `#fff` 字面量，恰好绕过 A3 的 hex 正则（见 REV-8），队长徽章在暗色下为「白字 on `--fm-ink-3`(#9f9f9f)」≈1.9:1。 |
| 性能 | **4** | 无 O(n²)：`heatBins` 单次 466 遍历、`sort` 均在 n log n；41 条统计/46 行比赛/66 点曲线静态首屏 SSR 直出，切 tab 才挂载；`revalidate: 3600` 与 spec 一致。扣分：`PitchPanel:90-91` 的 `heatBins(heat)` 与 `maxBin` 在**每次渲染都重算**（含每次射门类型点击），且 `view==="shots"` 时算完根本不用；`CareerPanel` 把 `trophyRows(trophies)` 调了两次。 |
| 可访问性 | **3** | 射门图/热区图有 `role="img"` + `aria-label`，每个射门点有 `<title>` + `aria-label`，图例给了文本摘要（这部分做得好）；赛季行用 `<button>` + `aria-expanded`（实测切换 `true/false` 正确）。**扣分**：所有分段控件/chips 的选中态**只有颜色**，实测 `aria-pressed` 全为 `null`；tab 链接无 `aria-current`（4 个全 `null`）；身价曲线只有 `onMouseMove`，`tabIndex` 未设、无键盘/触摸路径，66 个历史点在移动端完全拿不到。 |
| 文案 | **3** | 41 个统计项 + 5 个分组 + 门将 11 项全部中文，深度统计页 `innerText` 里除 `Ligue 1` 外无英文；数字格式统一（评分 2 位小数、百分比 1 位、`645′`、`€10.4m`）。**扣分**：位置分布出现英文 `Right Back` / `Left Back`（且 `Right Back` 被 `w-[56px]` 截断，`scrollWidth 58 > clientWidth 56`）；门将技术特点 6 项全英文（`Sweeper actions`/`Goals conceded`/`Save percentage`/`High claims`/`Clean sheets`/`Long ball percentage`）。 |

---

## 三、问题清单

> 排序：阻断 → 严重 → 一般 → 建议。**无阻断项**（没有任何一条会让本轮功能整体不可用）。

| ID | 严重度 | 位置（文件:行） | 现象 | 影响 | 建议改法 |
| --- | --- | --- | --- | --- | --- |
| REV-1 | **严重** | `app/players/[id]/[[...tab]]/page.tsx:86-93` | 上游对未知 id 返回 `200 {"null"}`，`fm` 不抛错 → `p` 为 `null` → `infoRows(p)` 读 `p.playerInformation` 抛 TypeError。实测 `/players/999999999`、`/players/999999999/stats`、`/players/abc`、`/players/0` **全部 500**。`catch { notFound() }` 只在「HTTP 非 2xx」时才可能触发，最常见失败形态（200+null）走不到。 | 撞错误页、SEO 与监控告警全红；且 spec §P8-S1「payload 请求失败 → 保持现有 notFound()」这条降级**实际未生效**。 | 取数后加一行守卫：`if (!p \|\| typeof p.id !== "number") notFound();`（`generateMetadata` 的 `as PlayerDataExt` 后同样加 `if (!p?.id) return { title: "球员" };`）。注：这是全站既有模式（teams/match 同样 500），非本轮引入，但 page.tsx 在白名单内，建议顺手修。 |
| REV-2 | 一般 | `components/player/labels.ts:29-53` + `components/player/OverviewPanel.tsx:116-120` | `POSITION_ZH` 只收了连字符版 `"Right-Back"`，FotMob 实际给的是**带空格**的长名。实测 1355526 概览渲染出英文 `Right Back` / `Left Back`，其中 `Right Back` 在 56px 定宽列里被 `truncate` 吃掉（`scrollWidth 58 > clientWidth 56`）。 | 中文页出现英文 + 被截断的半截词，是本轮最直观的文案回退；位置分布条本身仍正确。 | 补别名：`"Right Back": "右后卫"` / `"Left Back": "左后卫"` / `"Centre Back": "中后卫"` / `"Right Wing": "右边锋"` / `"Left Wing": "左边锋"`；或改成按 `strPosShort.label`（`DM/CM/AM`）+ `key` 双路映射。列宽可同步放宽到 60px。 |
| REV-3 | 一般 | `components/player/OverviewPanel.tsx:15-28`（`TRAIT_ZH`），渲染于 `:270` | 只映射了 6 个场上球员的 trait 标题。门将 1200984 概览的技术特点胶囊实测输出 `Sweeper actions / Goals conceded / Save percentage / High claims / Clean sheets / Long ball percentage` 六个纯英文。 | 门将页（E2 指定的样本球员）文案不一致，中文界面里成片英文。 | 把门将 trait 名并进 `TRAIT_ZH`（可复用 `STAT_ZH` 已有的 `saves/goals_conceded/save_percentage` 等键）；兜底策略建议为「未命中时按 `title` 原文渲染」之外再补一条：`t.value` 胶囊只展示百分位数字，标题可退化为 `statLabel`。 |
| REV-4 | 一般 | `StatsPanel.tsx:17-34`、`PitchPanel.tsx:104-121` 与 `133-143`、`CareerPanel.tsx:63-77`、`MatchesPanel.tsx:68-96`、`PlayerTabs.tsx:42-50` | 所有「分段控件 / 筛选 chip / tab」的选中态一律只靠颜色表达。浏览器实测：`toggle-total`、`toggle-per90`、`view-shots`、`view-heat`、`league-filter` 全部 chips 的 `aria-pressed` 均为 `null`；4 个 tab `<a>` 的 `aria-current`、`aria-selected` 均为 `null`。 | 屏幕阅读器用户无法知道「当前是总计还是每 90 分钟」「筛的是哪个赛事」「在哪个 tab」；色觉障碍用户失去唯一信道（选中/未选中仅差底色）。 | 分段控件与 chips 加 `aria-pressed={on}`（同一容器加 `role="group" aria-label="统计口径\|视图\|赛事筛选"`）；tab 链接加 `aria-current={on ? "page" : undefined}`。改动量约 6 行。 |
| REV-5 | 一般 | `components/player/MvChart.tsx:49-59`、`:121-134` | 曲线交互只有 `onMouseMove`（透明 rect 上），`svg` 未设 `tabIndex`，无 `onKeyDown`，也无 `onPointerDown`；实测 `[data-p8=mv-chart]` 子树 `tabindex` 元素数 = **0**，无键盘处理器。 | 键盘用户与移动端（无 hover）只能看末点一个值，"峰值 2021-10" 之外 66 个历史记录完全不可达；spec 的悬停需求只在桌面鼠标环境成立。 | 给 svg 加 `tabIndex={0}` + `role="img"`（或 `role="slider"` + `aria-valuenow`）与 `onKeyDown`（←/→ 改 `idx`）；触摸用 `onPointerMove` 替代 `onMouseMove`；另可加一段 `sr-only` 文本：「2026-11 当前 €10.4m，2021-10 峰值 €50.3m」。 |
| REV-6 | 一般 | `components/player/PitchPanel.tsx:128` | 门将模式下整行射门类型 chips 被隐藏（条件 `view === "shots" && !isKeeper`），实测 1200984 `[data-p8=pitch] [data-p8-item]` 数 = **0**。而 spec §P8-S4-3 写的是「不显示射门类型筛选（**保留「全部」**）」。 | 与需求书口径不一致：第 4 棒按 spec 校验「门将仍有 1 个『全部』chip」会判失败；第 5 棒也无从判断该改代码还是改 spec。 | 二选一并留痕：① `isKeeper` 时只渲染「全部」一个 disabled chip；② 保留现状并把 spec §P8-S4-3 的括注改成「门将不显示该行」。建议②（门将 56 个点不按部位筛本来就没意义）。 |
| REV-7 | 一般 | `components/player/RecentRow.tsx:27-29` | 日期用 `new Date(utcTime).toLocaleDateString("zh-CN", {month,day})`，结果**依赖运行环境时区**。本机 server 与浏览器同为 `CST`，实测 SSR HTML 与客户端都是 `11/7` 所以看不出来；但上游 `matchDate.utcTime` 是带时刻的（如 `2026-11-06T19:45:00.000Z`），一旦部署到 UTC 服务器，SSR 会输出 `11/6`、水合后变 `11/7`。 | 跨时区部署时出现 React 水合不一致告警 + 比赛日期错一天（`OverviewPanel` 是服务端渲染，`MatchesPanel` 是客户端组件，两条路径共用本函数）。 | 固定时区格式化：`new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric" }).format(new Date(utcTime))`；或直接用 `utcTime.slice(5,7)+"/"+utcTime.slice(8,10)` 绕开时区（与 `labels.monthDay()` 风格一致）。 |
| REV-8 | 建议 | `components/player/RecentRow.tsx:66`、`page.tsx:154` | 两处 `text-white` 会产生 `#fff` 字面量，但 `grep -rnE "#[0-9a-fA-F]{3,8}" components/player/` 命中 **0** —— A3 的校验方式存在盲区，实现报告据此宣布「零硬编码色值」并不成立。实际风险：`page.tsx:154` 队长徽章是「白字 on `var(--fm-ink-3)`」，暗色下 `#9f9f9f` 底 + 白字 ≈ **1.9:1**，几乎不可读（无 `isCaptain=true` 样本，未实测，按变量值计算）。 | 暗色模式潜在不可读；「只用 CSS 变量」这条硬约束被绕过且未被发现。 | 给 `app/globals.css` 或组件内引入语义变量（如 `--fm-on-inverse`）；队长徽章改成 `background: var(--fm-ink-2); color: var(--fm-card)`（暗色自动反转为浅字 on 深底）。校验时改用 `grep -rnE "text-white\|bg-white\|#[0-9a-fA-F]{3,8}\|rgba?\("`。 |
| REV-9 | 建议 | `components/player/PitchPanel.tsx:90-91` | `const bins = hasHeat ? heatBins(heat) : []` 与 `maxBin` 写在渲染体里，每次渲染都重算：进页面算一次、切「热区」再算、切回「射门」仍算、点 4 个射门类型 chip 各算一次 —— 而 `view !== "heat"` 时结果完全不用。 | 466 点 × 每次交互 ≈ 无感，但属「渲染期无效计算」，是后续加数据量时的隐患，且会让 React DevTools Profiler 里该组件显得比实际重。 | `const bins = useMemo(() => (hasHeat ? heatBins(heat) : []), [heat, hasHeat]);`，`maxBin` 用同一 memo 结果派生。 |
| REV-10 | 建议 | `components/player/CareerPanel.tsx:215` 与 `:263` | `trophyRows(trophies)` 在一次渲染里被调用两次（一次判 `hasTrophies`，一次在 `Trophies` 内部再算一遍）。 | 纯冗余计算，奖杯数大时多一次 O(n) 遍历；可读性上也存在「两处聚合口径可能不同步」的隐患。 | `CareerPanel` 里算一次 `const tRows = trophyRows(trophies)`，`hasTrophies = tRows.length > 0`，把 `tRows` 作为 prop 传给 `Trophies`。 |
| REV-11 | 建议 | `page.tsx:68` 与 `:88` | `generateMetadata` 与页面各发起一次 `fm("data/playerData?id=…")`。实现报告用 `grep -c "fm<"` 得到 1 来证明 A6，但 `grep -c "fm<\|await fm"` = **2**，真实调用是两次，只是同 URL 同 `revalidate` 通常被 Next 的 Data Cache / 请求级去重吸收。 | 不算 bug，但 A6 的结论建立在字符串计数上，不成立；一旦将来两处 revalidate 或参数不一致，就会变成真实的双倍上游请求。 | 用 `import { cache } from "react"` 包一层 `const getPlayer = cache((id) => fm<PlayerDataExt>(...))`，两处都调 `getPlayer(id)`，语义上确定单次取数。 |
| REV-12 | 建议 | `StatsPanel.tsx:73`、`MatchesPanel.tsx:49`、`CareerPanel.tsx:273`、`OverviewPanel.tsx:288` | spec §3.0-8 要求「每个新模块根节点必须带 `data-p8=<id>`」。实测模块根节点缺失：统计面板、比赛面板、生涯面板、概览面板都只有内部子块有 `data-p8`（`stat-bar`/`match-row`/`season-table`…），四个面板的根 div 都没有。 | 第 4/5 棒只能靠 `[data-p8^=tab-]` 间接定位，无法对「模块是否存在」做直接断言（例如「stats 面板整体未渲染」无法与「渲染了但 0 条」区分）。 | 四个面板根节点分别加 `data-p8="stats" / "matches" / "career" / "overview"`（一行改动，不影响样式）。 |
| REV-13 | 建议 | `page.tsx:172` | 属性行 `key={r.label}` 用中文 label 作 key；而 `TITLE_ZH` 把 `Country` 和 `Citizenship` 都映射成「国籍」。当前 3 个样本球员的 `playerInformation` 标题都是 `Height/Shirt/Age/Preferred foot/Country/Market value/Contract end`，暂未触发。 | 一旦遇到同时含 `Country` 与 `Citizenship` 的球员，会触发 React 重复 key 警告并可能错位复用节点。 | `key={`${r.label}-${i}`}`（或直接用原始 `item.title`）。 |
| REV-14 | 建议 | `components/player/PlayerTabs.tsx:31-36`（配合 `app/globals.css:72-75`） | sticky 本身按 spec 生效（滚 900px 后 `top=56`、`position:sticky`、`z-index:30` 均实测通过）。但**顶栏在深度滚动后会消失**：实测 `scrollY=800` 时 header top=0，`820` 时 −5，`900` 时 **−85**；根因是 `html, body { height: 100% }`（globals.css:72-75）把 sticky 容器高度锁在 872px。于是深滚后 `top:56` 的 tab 栏上方留下一条 56px 的「内容裸奔带」（实测 `elementFromPoint(300,10)` 命中 `div.px-4.py-[5px]` 即统计行）。 | 长页（stats/career）深滚时观感断裂：tab 栏悬浮在页面中间、上方露出被切一半的内容行；与 spec 假设的「顶栏常驻」不符。 | 需**决策**而非直接改（`globals.css`/`components/layout/**` 都在白名单外）：① 与需求方确认后把 `top` 改为 `0`；② 或引入 `--nav-h` 变量 + 滚动方向感知；③ 或本轮接受现状、在 spec 里注明。建议第 5 棒只做②之外的代码侧最小改动，并把 globals 的问题单独立项。 |
| REV-15 | 建议 | 全部新增交互元素（`StatsPanel`/`PitchPanel`/`MatchesPanel`/`CareerPanel`/`PlayerTabs`） | 扫描 `document.styleSheets` 中所有含 `focus` 且含 `outline/box-shadow/ring` 的规则：**0 条**（全站，含 Tailwind 产物）。即全站没有任何 `:focus-visible` 样式，聚焦提示完全依赖浏览器默认。实测元素 `focus()` 后 `:focus-visible` 未命中、`outline: none 0px`，无法断言「键盘用户看不到焦点」（程序化 focus 不触发 `:focus-visible`），但可以确定项目没有为新增的 40+ 个可交互元素提供焦点样式。 | 键盘可达性（能否 Tab 到）没问题（实测 `tabIndex=0`、均为原生 `button`/`a`），但「能否看见自己在哪」无保障，且未来若有人加 `outline-none` 会直接退化为不可用。 | 在 `components/player/ui.tsx` 里统一给按钮类加 `focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1`（用 Tailwind `outline-[var(--color-brand)]`），或由第 5 棒在 globals 里加一条全局 `:focus-visible`。 |

**为什么只有 1 条「严重」**：功能面（S1–S6 的 6 个模块、31 条验收）在真实浏览器里几乎全绿，且用 3 个不同球员交叉验证过数据未写死；剩下的问题集中在「边界守卫」「中文覆盖度」「语义化/国际化细节」三类，没有出现数据错误、错位、溢出、破图或交互失灵。

---

## 四、实测证据

### 4.1 TypeScript

```
$ env -u NODE_OPTIONS npx tsc --noEmit
（无输出）
TSC_EXIT=0
```

### 4.2 ESLint

```
$ env -u NODE_OPTIONS npx eslint app/players components/player --max-warnings=999
app/players/[id]/[[...tab]]/page.tsx
  131:17  warning  Using `<img>` could result in slower LCP …  @next/next/no-img-element
components/player/CareerPanel.tsx
  115:21  warning  Using `<img>` ...  @next/next/no-img-element
  180:17  warning  Using `<img>` ...  @next/next/no-img-element
✖ 3 problems (0 errors, 3 warnings)
```
3 个 warning 全是队徽 `<img>`，与本轮之前既有的写法一致（非新增问题）。

### 4.3 边界路由（curl）

```
/players/1071179                     200
/players/1071179/不存在的tab         200   ← 按 spec 回落 overview
/players/1071179/OVERVIEW            200   ← 大小写不同也回落
/players/1071179/stats/extra         200   ← 多段路径回落
/players/999999999                   500   ← ✗ 应为 404（REV-1）
/players/999999999/stats             500   ← ✗
/players/abc                         500   ← ✗
/players/0                           500   ← ✗
```

根因证据（上游行为）：

```
$ curl -s -o /tmp/fm999.json -w "%{http_code} size=%{size_download}" \
    http://localhost:3000/api/fm/data/playerData?id=999999999
200 size=4          # 响应体就是字面量 null → fm() 不抛错 → p 为 null
$ curl -s .../playerData?id=abc
null
```
对照组：`/match/999999999`、`/teams/999999999` 同样 500（全站既有模式，非本轮引入）。

### 4.4 浏览器探针（Electron 内核，真实 DOM）

| 探针 | 输出 | 判定 |
| --- | --- | --- |
| `[data-p8^=tab-]` on `/stats` | `["tab-stats"]` | ✅ 内容根节点唯一 |
| `[data-p8=stat-bar]` 数 | `41` | ✅ |
| `[data-p8^=group-]` | `shooting/passing/possession/defending/discipline` | ✅ 5 组 |
| 切 per90 后首条百分位 | `83`（总计 91） | ✅ |
| `[data-p8=shot]` / `[data-goal=true]` | `13` / `3` | ✅ |
| 点「右脚」chip | `shots=4`，图例 `进球 1 / 射门 4 / xG 0.38` | ✅ 联动正确 |
| 切热区 | `heat-cell=186`，`shot=0`，图例 `触球热区 · 共 466 个采样点` | ✅ |
| 门将 1200984 | `shot=56`、`goal=22`、标题「面对的射门」、图例 `失球 22 / 面对射门 56 / xG 9.37`、chips=`0`（REV-6）、bars=18、groups=`goalkeeping/distribution/discipline` | ✅（chips 见 REV-6） |
| 门将热区 | `cells=54`，`635 个采样点` | ✅ |
| 概览 1071179 | key-stats `8`、positions `5`、injury `0`、mv-spark polyline `1`、近 5 场、`全部 46 场比赛 →` | ✅ |
| 概览 1200984 | key-stats `7`（含 `失球 22` / `扑出点球 0/2`）、positions `1` | ✅ E2 |
| 概览 1355526 | season `2025/2026 · Ligue 1`；injury `受伤 / 预计 Mid November 2026 / 更新于 08-16`；positions `防守中场 6 \| Right Back 1 \| Left Back 1 \| 中场 1` | ✅ E3；✗ 英文（REV-2） |
| 位置列截断 | `Right Back: scrollWidth 58 > clientWidth 56` | ✗ REV-2 |
| 门将技术特点 | `Sweeper actions / Goals conceded / Save percentage / High claims / Clean sheets / Long ball percentage` | ✗ REV-3 |
| 比赛页默认 / 展开 | `rows=8, count="8 场", chips=7, expand=1` → 点展开 `rows=46, count="46 场"` | ✅ |
| 筛 Ligue 1 | `rows=10, count="10 场", expand=0` | ✅ |
| 生涯页 | `season-row=9`，含 `2023/2024` 的 `2` 行，首行 `2026/2027 \| Strasbourg \| 10 \| 3 \| 0 \| 7.01`，`aria-expanded` 切换正确 | ✅ |
| 切国家队 + 展开首行 | `rows=12`，`tour-row=2`（`2026 \| USA \| 13 \| 1 \| 2 \| 6.68`，expanded=true） | ✅ |
| mv-chart | `line=1, dot=1`，文案 `当前 €10.4m · 峰值 €50.3m（2021-10）· 66 次记录`，坐标轴 `€50.3m / €0 / 2019 / 2026` | ✅ |
| mv-chart 键盘 | 子树 `tabindex` 数 = `0`，无 `onkeydown` | ✗ REV-5 |
| 2141047 `/stats` | `stats-empty` 文案「本赛季暂无深度数据 / ← 返回概览」，无空标题、pitch 不渲染 | ✅ C1 |
| 2141047 `/career` | `season-row=2`、`mv-chart=0` | ✅ C2 |
| 2141047 `/matches` | `match-row=1`、`expand=0` | ✅ C3 |
| 1408580（E1） | `shots=59`、`bars=41`、表头 `2025/2026 · Ligue 1` | ✅ 数据未写死 |
| sticky（滚 900） | `top=56`、`position=sticky`、`z-index=30` | ✅ spec 值 |
| 顶栏消失阈值 | `y=800 → headerTop 0`；`y=820 → -5`；`y=900 → -85`，此时 `elementFromPoint(300,10)` = 统计行 div | ✗ REV-14 |
| 移动端 390px 溢出 | overview/stats/matches/career 全 `sw=375, cw=375` | ✅ D2 |
| 球场几何 | 桌面 `494×320`（ratio 1.544 = 105/68）、移动 `343×222` | ✅ 无变形 |
| 破图 / 头像降级 | 3 名球员 `failedImgs=0`；hero 首字母块 `G`，`font-size 29px`（≈68×0.42）、`width 68px` | ✅ C4/C5 |
| 阴影 / hex / rgb | `boxShadow!=="none"` 元素 = **0**；`#hex`、`rgb()`、`hsl()` 源码命中 = **0** | ✅（`text-white` 属正则盲区，见 REV-8） |
| 暗色对比度扫描 | 强制 `html.dark` 后遍历四个 tab + hero 所有叶子文本，对比度 < 3:1 的元素数 = **0** | ✅ D3（新增模块） |
| 交互期控制台 | 连续触发 per90 / 热区 / 射门视图 / 类型 chip，劫持 `console.error` 收集 = `[]` | ✅ 无 React 告警 |
| 语义属性 | `aria-pressed` × 6 处全 `null`；`aria-current/aria-selected` × 4 全 `null` | ✗ REV-4 |
| 焦点样式 | `styleSheets` 中含 focus+outline/ring 的规则 = **0** 条 | ✗ REV-15 |

### 4.5 约束类复核

| 项 | 结果 |
| --- | --- |
| A1 白名单 | `find app components lib scripts -newermt "2026-11-11 12:49"` → 恰好 12 个文件：`app/players/[id]/[[...tab]]/page.tsx` + `components/player/*`（11 个）。未触碰 `lib/**`、`app/globals.css`、`components/layout|team|match|ui/**`。 |
| A6 请求次数 | `grep -c "fm<\|await fm" page.tsx` = **2**（REV-11）。 |
| A7 `playerImage` | `components/player` 与 `app/players` 零命中。 |
| A8 dev server | pid 15874 启动于 `Wed Nov 11 12:17:00 2026`（早于需求书 12:49），`.next` 无 `BUILD_ID`。 |
| 客户端边界 | `"use client"` 仅 5 个文件；服务端文件中 `onClick/onChange/onError/useState/useEffect` 命中 0。 |
| 类型 | `any` 0 处、`as unknown as` 0 处。 |

---

## 五、我不确定的地方

1. **REV-8 的暗色对比度没能实测**。我按变量值算出队长徽章是 1.9:1，但 5 个候选球员（1071179 / 1200984 / 1355526 / 1408580 / 169200）`isCaptain` 全是 `false`，没有渲染出这个徽章，属于「静态推断」而非「浏览器实测」。需要第 5 棒找一个队长球员确认，或直接按建议改成变量版。
2. **REV-14 到底算不算 bug，取决于产品意图**。sticky 本身 100% 达标（56px、z-30），问题在「顶栏 820px 之后消失」这一全局行为（根因 `globals.css:72-75` 的 `html,body{height:100%}`，在不可改目录）。spec 写 `top:56` 时显然假设顶栏常驻。我不确定该由第 5 棒改 `top` 值、还是把这条记为「全局遗留、本轮不动」。
3. **REV-6 是代码偏差还是 spec 笔误**。spec 原文「不显示射门类型筛选（保留『全部』）」自相矛盾（既是筛选又不显示），实现选了「整行不渲染」。我倾向实现是对的，但这是第 4 棒会跟 spec 对不上的地方，需要拍板。
4. **REV-11 是否真的只发一次网络请求，我没法验证**。`fm` 是直接 fetch 上游（不经 `/api/fm`），我没有抓到上游请求日志，只能确认「代码里调了两次」，无法确认 Next 的请求级去重是否生效。
5. **`/players/{id}` 与 `/players/{id}/overview` 的规范链接**：两种 URL 都 200 且内容一致，但页面没设 `metadataBase`/`alternates.canonical`，重复内容可能被搜索引擎视为两条页面。spec 未要求，本轮文档也把 SEO 结构数据列为不做，我不确定是否该在此轮提出 —— 列在这里供第 4 棒判断。
6. **`text-white` 的合规口径**：全站既有代码（`components/team/TeamPanels.tsx:233` 等 14 处）都用同一个写法，且 `--fm-card` 在暗色下是深色、不能直接替换。若要严格满足「只用 CSS 变量」，需要新增一个 spec 变量清单里没有的语义变量（如 `--fm-on-brand`）。这属于 spec 层面的缺口，不是实现的锅，需要需求方确认后再改。
7. **性能评分的时间余量**：我只做了静态分析 + Profiler 之外的几何/节点计数（41/46/66/186/466 这些量级下没有可感知问题），**没有做真实的渲染耗时测量**（没跑 React Profiler、没量 TBT）。若第 4 棒要做量化性能基线，这项目前是空白。

---

## 六、第 5 棒（缺陷修复）逐条状态标注

> 标注时间 2026-11-11 14:05。修复证据与复现命令见 `docs/round-1/05-bugs.md`。

| ID | 状态 | 说明 |
| --- | --- | --- |
| REV-1（严重） | **已修** | `page.tsx` 取数后加 `if (!isPlayer(p)) notFound()`（`p && typeof p.id === "number"`），`generateMetadata` 同样守卫。`/players/0`、`/-1`、`/abc`、`/999999999` 现返回 **404**（修复前 500）。未改 `lib/fotmob.ts`（白名单外），守卫收在页面层。 |
| REV-2（一般） | **已修** | `POSITION_ZH` 改为归一化 key（小写 / `-`→空格 / 压空格）+ 补 `Center Back`/`Right Back`/`Left Back`/`defender`/`keeper`/`Winger` 与短码；列宽 56→64px 且去掉 `truncate`。`1355526` 现为「防守中场 6 / 右后卫 1 / 左后卫 1 / 中场 1」，`scrollWidth=clientWidth=64`。 |
| REV-3（一般） | **已修** | `TRAIT_ZH` 改为**按 key 优先**（门将 6 个 key：`keeper_sweeper_actions`/`goals_conceded`/`save_percentage`/`keeper_high_claim`/`clean_sheet`/`long_ball_succeeeded_accuracy`），并保留 title 兜底。`1200984` 现为「出击解围 / 失球 / 扑救成功率 / 高空球拦截 / 零封 / 长传成功率」。 |
| REV-4（一般） | **已修** | 4 组分段控件 + 2 组 chips 加 `aria-pressed` 与 `role="group" aria-label`；4 个 tab `<a>` 加 `aria-current="page"`。实测 `aria-pressed=["false","true"]`、`aria-current=[null,null,null,"page"]`。 |
| REV-5（一般） | **已修** | `MvChart` svg 加 `tabIndex={0}` + `onKeyDown`（←/→/Esc）+ `onPointerMove/onPointerLeave`，并加 `sr-only` 文本摘要。实测聚焦后 `ArrowLeft` 使 tooltip 从 `2026-11` 变为 `2026-10 · €3.9m`。 |
| REV-6（一般） | **已修（采纳 ①）** | 门将视图渲染**一个静态「全部」chip**（选中态、`data-p8-item`、无筛选行为），非门将保持 4 个可点 chip。`1200984/stats` 的 `[data-p8=pitch] [data-p8-item]` = 1。这样 spec 括注「保留『全部』」成立，也不需要改 spec。 |
| REV-7（一般） | **已修** | 新增 `labels.matchDay()`，用 `Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai" })` 固定时区，非法日期返回 `—`。`1071179` 首行仍为 `11/7`（语义未变），不再依赖 server TZ。 |
| REV-8（建议） | **已修** | 两处 `text-white` 全部换成变量：评分块 `color: var(--fm-card)`；队长徽章 `background: var(--fm-ink-2)` + `color: var(--fm-card)`（按变量值计算亮 10.4:1 / 暗 11.3:1）。`grep -rnE "text-white|bg-white|#hex|rgba?\("` 零命中。 |
| REV-9（建议） | **已修** | `heatBins` 与 `maxBin` 用 `useMemo`（放在 early-return 之前保证 hook 顺序），切视图/点 chip 不再重算。 |
| REV-10（建议） | **已修** | `CareerPanel` 只调一次 `trophyRows(trophies).slice(0,8)`，判空与 `<Trophies rows={tRows}>` 共用。 |
| REV-11（建议） | **已修** | `react` 的 `cache()` 包 `getPlayer(id)`，metadata 与页面共用同一次取数；`grep -c "await fm\|fm<"` = 1。 |
| REV-12（建议） | **已修** | 四个面板根节点补 `data-p8="overview|stats|matches|career"`（空态也带）。 |
| REV-13（建议） | **已修** | 属性行 key 改 `${r.label}-${i}`。 |
| REV-14（建议） | **不改（留待立项）** | 根因在 `app/globals.css:72-75` 的 `html,body{height:100%}`，**在禁改白名单**。可行替代是把 `top:56` 改 0，但 spec §P8-S1 与 B2 明确要求「滚 900px 后 tab 顶部 54–58px」，改动会直接判失败。本轮保持 `top:56`（实测仍 56），问题与建议一并记录在 05 报告 §三。 |
| REV-15（建议） | **已修** | `ui.tsx` 导出 `FOCUS`（`focus-visible:outline-2 outline-offset-1 outline-[var(--color-brand)]`），已挂到全部 tab / 分段控件 / chips / 展开按钮 / 赛季行 / 链接 / 身价 svg。实测样式表含 `focus-visible` 规则 1 条（程序化 `focus()` 不触发 `:focus-visible`，故 outline 仍为 0px，符合预期）。 |

**汇总：15 条中已修 14 条，1 条（REV-14）因白名单与 spec 冲突不改并留痕。**
