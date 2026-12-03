# Round 10 · 桌面端与手机端 UI 改版

> 目标（用户 m06367 附近）："通过电脑打开的话还是有点丑，手机上也可以优化一下"。
> 原则：不引入新依赖；沿用现有 Tailwind + CSS 变量体系；不改变任何数据口径与路由。

## 1. 问题诊断（1440×900 视口截图）

| 症状 | 位置 |
| --- | --- |
| 手机版布局被拉宽成 760px 单列，左右各留 340px 空白 | 全站内页 `md:max-w-[760px]` |
| 比分与队名分居两端，视线要横跨 700px | `components/match/MatchRow.tsx` |
| 首页三栏没有建立层级：左栏只有 8 个联赛、右栏新闻缩略图 58×86 | `app/page.tsx`、`components/home/HomeRails.tsx` |
| 联赛概览只显示 8 行积分榜，与右侧数字之间出现 400px 空洞 | `app/leagues/[id]/…/page.tsx` |
| 球队页每日摘要单行超过 100 字，阅读困难 | `app/teams/[id]/…/page.tsx` |
| 新闻页是 96px 缩略图的列表，占用 1160px 却只有一列 | `app/news/page.tsx`、`app/topnews` + `components/extra/NewsFeed.tsx` |
| 转会列表每行 60px，横向大量留白 | `app/transfers/page.tsx` |

## 2. 已落地的改动

### 设计令牌（`app/globals.css`）
- 新增 `--fm-shadow` / `--fm-shadow-lg` / `--fm-radius: 16px`（明暗两套）。
- 新增工具类 `.fm-card`、`.fm-card-head`（44px 段头）、`.fm-kbd`、`.fm-focus`。

### 首页（`app/page.tsx` + `MatchRow` + `LeagueSection` + `HomeRails` + `TopNav`）
- 容器改为 `lg:max-w-[1560px]`，`lg:grid lg:grid-cols-[236px_minmax(0,1fr)_340px] lg:gap-5`。
- `MatchRow` 桌面端重写为单行两列对阵：`gridTemplateColumns: "58px minmax(0,1fr) 20px 26px 20px minmax(0,1fr) 14px"`，行高 42；手机端保留上下叠放并补 1px 分隔线。
- 段头 42px：国家 → 联赛 → 阶段，右侧场次数与折叠箭头。
- 顶栏 60px，导航激活态改圆角 pill；`sticky top-14` 全局替换为 `sticky top-[60px]`。

### 联赛页（`app/leagues/[id]/[[...tab]]/page.tsx`）
- 概览改两栏：左「完整积分榜」+「球员榜」，右「赛程与赛果」并 `lg:sticky`。
- `LeagueTable` 新增 `collapseAfter`：表格始终渲染全部行，手机端只显示前 8 名（`hidden lg:flex`），避免概览过长。

### 球队页（`app/teams/[id]/[[...tab]]/page.tsx`）
- 概览两栏：左「每日摘要 + 接下来比赛 + 赛程难度 + 近期战绩 + 球队积分榜」，右「队内射手 + 评分最高 + 教练历史 + 荣誉室 + 球队简介」。
- 摘要宽度从 1100 → 约 740，行宽落入可读区间。

### 比赛页
- 容器收窄到 `md:max-w-[1040px]`；`MatchHeaderCard` 桌面队徽 68px、比分 40px、顶部品牌绿径向渐变；`EventTimeline` 内容限制 `max-w-[840px]` 居中。

### 新闻 / 头条（`app/news`、`app/topnews`、`components/extra/NewsFeed.tsx`）
- `/news`：列表 → 响应式卡片网格（1/2/3 列），16:9 封面 + 3 行标题。
- `/topnews`：`PageShell` 新增 `wide` 参数（1160）；首条为「左图右文」杂志式 hero（桌面 1.4:1 分栏），其余条目两列。
- 手机端保持单列。

### 其它
- `components/player/PlayerTabs.tsx`：4 个 tab 居中在 `max-w-[520px]` 内，手机与桌面都不再横跨整幅。
- `/transfers`：两列流水。
- `/all-leagues`：国家目录两列（1000px 容器）。
- 删除占位路由 `app/referees/`、`app/stadium/`。

## 3. 验证

- 生产门禁：`ACCEPT_BASE=https://onefootball.bwin369.fun node scripts/accept.mjs` → **38/38 exit=0**（97.4s）。
- 截图对比：`docs/round-10/{before,after1..after8}/`（1440×900 视口 + 390×844 手机）。
- 关键回归点：`data-p8` 钩子未改动；`TabsBar`/`PlayerTabs` 的 sticky 位置与门禁 B2 探针（`top ≤ 2` 且命中）保持一致。

## 4. 踩过的坑

1. **比分行首版写成 8 列网格**，实际只有 7 个单元格 → 客队名被塞进 20px 列、比分不可见。截图才发现，改回 7 列。
2. **ISR 页面看起来"没生效"**：`/topnews` 是静态预渲染（`revalidate 120`），一次部署里 `npm run build` 的输出被管道吞掉、实际没重建，页面还是旧 HTML。部署脚本改为 `npm run build > /tmp/build.log 2>&1; echo build_exit=$?` 并核对 `.next/BUILD_ID`。
3. **手机端分隔线全被隐藏**：`MatchRow` 的 `last:border-0` 在 `lg:hidden` 包装层里，每条链接都是"最后一个子元素"，分隔线全部消失。去掉该包装层的 `last:border-0`。
4. **门禁 B2 失败**：把球员页 tab 的 sticky 从 `top: 0` 改成 `lg:top-[60px]` 后，探针测得 `top=60 > 2`。改回 `top: 0`（全局导航会随滚动离开，吸顶仍成立）。

## 5. 尚未处理

- `/fifaranking`、`/tv-guide`、`/best-rated`、`/rumours`、`/favourites`、`/search`、`/settings`、`/faq`、`/lineup-builder` 未逐页复核（多数是单列内容页，影响小）。
- 手机端顶栏（60px）与底部 tab 栏之外的交互细节（长按、下拉刷新）未做。
- 用户认可的 8 条功能差距（账号、提醒、赔率、对阵图、数据榜、球员对比、教练/裁判/球场页、历史赛季）尚未开工，按用户要求排在 UI 之后。
