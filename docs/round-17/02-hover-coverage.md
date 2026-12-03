# 悬停「放大镜」微交互 v3：全站覆盖与积分榜行统一（2026-11-23）

## 1. 为什么要重做

上一轮的悬停改造只覆盖了「带 `.hv` class 的元素」和部分 `<Link>`，漏掉了：

- 联赛概览页 / 积分榜页的**积分榜行**（`<tr onClick>`，只有背景色变化）
- 首页右栏「积分榜」模块的行（`hover:opacity-80`）
- 标签页的过渡被 Tailwind 的 `.transition-colors` 覆盖（特异度不够），点上去「跳一下」

审计脚本第一版按 `transition-property` 判断，得到 0 缺失的假结论；原因是 `<tr onClick>`
在 DOM 里没有 `href`，也不会写 `onclick` 属性，脚本根本看不见它。

## 2. 规则（全局，不逐页加 class）

`app/globals.css` 末尾一个 `@media (hover: hover) and (pointer: fine)` 块：

| 元素 | 缩放 | 附加 |
| --- | --- | --- |
| `a[href]` / `button` / `[role=button]` / `[role=tab]` / `summary` | `scale(1.03)` | `box-shadow: 0 6px 16px rgba(0,0,0,.10)`、`z-index: 5` |
| 小元素：`button` / `[role=tab]` / `summary` / `.hv-sm` / `.crest` | `scale(1.05)` | 同上 |
| 积分榜行：`tr[data-srow]` / `[data-srow]` | `scale(1.02)` | `background: var(--fm-hover)` + 阴影 + `z-index: 5` |
| 段落内文字链接（`p/li/.t-*` 内的 `a`） | 不缩放 | 下划线 + `text-underline-offset: 2px` |
| 表格行内链接（`tr a`、`[data-row] a`、`a[data-srow]`） | 不缩放 | 由行级规则负责 |

- 过渡：`transform / box-shadow / background-color / color / opacity` 一起写，
  不再被工具类 `transition-colors` 覆盖（选择器去掉 `:where()`，特异度 0,1,1）。
- 只在 `@media (hover: hover) and (pointer: fine)` 生效；`prefers-reduced-motion: reduce` 全部关闭。

## 3. 积分榜表格：采用「整行缩放」方案（方案 A）

两种方案都试过：

- 方案 B（行内队名/队徽 1.05 + 整行底色）：安全但 5% 在表格里几乎看不出来。
- 方案 A（整行 `scale(1.02)` + 底色 + 阴影）：实测列宽不跳动（`table-fixed` 的列宽不参与
  transform），但 `<table>` 外层的 `overflow-x-auto` 会因此出现横向滚动条。

最终做法：

1. `components/ui/table.tsx` 包裹层 `overflow-x-auto` → `overflow-x-auto lg:overflow-x-visible`；
   桌面交给卡片 `overflow-clip` 裁掉最多 13px 的**行背景**，文字不会被裁。
2. 首页右栏积分榜的滚动容器加 `overflow-x-clip`（`overflow-y-auto` 会把 `overflow-x` 自动变 auto）。
3. 全站所有积分榜行统一加 `data-srow`：
   - `components/league/LeagueTable.tsx`（联赛概览 / 积分榜 / 球队页）
   - `components/home/HomeRails.tsx`（首页右栏「积分榜」）
   - `components/team/MiniTable.tsx`（球队页、球员页的小积分榜）
   - `components/match/H2HPanel.tsx` 的 `TablePanel`（比赛详情「积分榜」标签）
   行内的球队名/队徽保留 `data-srow-pop` 属性，后续若想叠加局部放大可直接启用。
4. 欧冠/欧联/降级左侧色条在行内，随整行一起缩放，不会错位。

实测横向溢出（1440 × 900，强制 `scale(1.02)`）：

| 页面 | body scrollWidth / innerWidth | 滚动容器 |
| --- | --- | --- |
| 联赛概览 | 1425 / 1440 | 无 |
| 联赛积分榜 | 1425 / 1440 | 卡片 `overflow-clip` 裁 13px 背景 |
| 首页 | 1425 / 1440 | 右栏容器 `overflow-x: hidden` 裁 4px |
| 球队概览 | 1425 / 1440 | 无 |
| 比赛积分榜 | 1440 / 1440 | 无 |

## 4. 「数据洞察」乱码队名修复

`components/match/DeepPanels.tsx` 的 `nameFor()` 原来对非本场球队的名字一律走
`zhPlayer()` 音译 → `Chelsea` 变「切尔塞阿」、`Leeds United` 变「莱埃德斯·乌尼特德」。

现在：先查 `zhTeam()`（TEAM + GEN_TEAM + NORM_TEAM 约 4945 条，包含英超全部球队），
翻得出汉字就直接用；查不到才退回 `zhPlayer()` 当球员名处理。

## 5. 覆盖统计（1440×900，浅色）

统计口径：所有可见的可点击元素（`a[href]`、`button`、`[role=button]`、`[role=tab]`、
`summary`、`tr[data-srow]`、`tr.cursor-pointer`）。「缺失」= 没有任何一条带 `transform`
的 `:hover` 规则命中它。

- 修复前：**2314 个可点击元素 / 54 缺**
  - `/leagues/47/overview`：积分榜行 **20/20 缺**
  - `/leagues/47/table`：积分榜行 **20/20 缺**
  - 首页右栏积分榜 20 行：只有 `opacity` 变化，没计入可点击集合
  - `/teams/9825/overview`：14 个 `summary`（荣誉折叠）旧解析误报，实际已有过渡
- 修复后（生产）：**2334 个可点击元素 / 0 缺**，28 个页面全部为 0

逐页数据见 `docs/round-17/hover-audit.json`（本地新版）与 `hover-audit-prod.json`（生产）。

## 6. 验收

- 截图（1440 × 900，浅色，真实鼠标悬停）：
  - `docs/round-17/hover-league-overview.png`（联赛概览，积分榜第 4 行）
  - `docs/round-17/hover-league-table.png`（积分榜页，第 5 行）
  - `docs/round-17/hover-match-table.png`（比赛详情「积分榜」标签，第 7 行）
  - `docs/round-17/hover-home-standings.png`（首页右栏积分榜，第 3 行）
  - 另：`hover-tab.png`（标签页）、`hover-overview-fixture.png`（概览赛程卡片）
- 生产门禁：`ACCEPT_BASE=https://onefootball.bwin369.fun node scripts/accept.mjs` → **38/38 exit=0（69.3s）**
- 放大不裁切文字、不产生横向滚动（见第 3 节表格）
- 刻意排除：`近期战绩` 徽标、比分/时间等纯展示文字（不可点击）；广告位不存在。

## 7. 涉及文件

- 规则：`app/globals.css`
- 表格：`components/ui/table.tsx`、`components/league/LeagueTable.tsx`、
  `components/home/HomeRails.tsx`、`components/team/MiniTable.tsx`、`components/match/H2HPanel.tsx`
- 内容：`components/match/DeepPanels.tsx`
- 工具：`scripts/shot.mjs`、`scripts/capture-main.cjs`（`--hover=<selector>` 真实鼠标悬停截图）
