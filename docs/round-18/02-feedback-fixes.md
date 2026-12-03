# Round 18 · 反馈修复 4 处（m14779）

用户 m14779 在 m14517 三项任务验收通过后追加 4 处小瑕疵。本轮只改样式与表格结构，不动布局、功能、底色、队徽。

提交：`aad58fd fix(ui): 修用户反馈的 4 处瑕疵——积分榜幽灵列导致悬停右侧亮白块、欧联资格色改天蓝、右侧栏吸顶让开二级导航、比分胶囊统一空格写法与首页榜首金色`

## 1. 积分榜行悬停右侧「亮白块」

- 现象：`/leagues/47/overview` 悬停某一行时，`积分` 列右侧有一条亮白色块，与左侧浅灰高亮不连续。
- 根因（不是颜色问题，是**表格列结构**问题）：`components/league/LeagueTable.tsx` 的 `colgroup` 在「全部」分支里写了 2 个基础列 + `NUM_COLS`（6 项）+ 3 个数值列 = **11 个 `<col>`**，而表头和表体只有 **9 个单元格**。`table-fixed` 会按 col 数量分配宽度，多出的 2 个「幽灵列」吃掉约 125px，真实单元格只铺到 `x=863`，表格右边界在 `x=988`——这段没有任何单元格覆盖，行背景（浅灰）只画到最后一个单元格边界，露出的卡片白底就是那块「亮白」。
- 修法：删除多余的两个 `<col>`，只保留一个「积分」列（`width: 9%`）。
- 验证（本地 DOM 实测）：`table [62, 988] / 9 列 / 9 个单元格 / gap 0`；生产截图见 `fix/hover-row-continuous.png`（第 4 行整行高亮连续，无断口）。
- 附带收益：球队列由 324px 扩到 445px，队名不再贴边。

## 2. 欧联资格色偏暗「像旧深蓝」

- 根因：`tone()` 里 `rank === 1` 用的是 `color-mix(in srgb, var(--blue) 58%, var(--fm-ink))`，蓝混墨本来就偏灰暗。左侧资格条、底部图例圆点共用 `tone()`，所以一起偏暗。
- 修法：新增令牌 `--blue-light`（浅色 `#5B9BD5`、深色主题 `#6EA8FE`），`rank === 1` 直接用它。
- 验证（生产 computed style）：图例 `欧冠 rgb(52,112,208)`、`欧联 rgb(91,155,213)`、`降级 rgb(200,54,95)`；截图 `fix/legend-europa-lightblue.png`。
- 注意：`--blue` 仍是主色 `#3470D0`，`--blue-light` 只用于「次级欧战资格」这一语义，不参与按钮/链接。

## 3. 右侧「赛程与赛果」被吸顶二级导航裁切

- 根因：`TabsBar` 吸顶 `top: 56px`、高 42px，下沿约 `98px`；右侧栏 `lg:sticky lg:top-[68px]`，滚动时内容顶到 68px，被吸顶栏（z-30，有底色）盖住。
- 修法：`app/leagues/[id]/[[...tab]]/page.tsx` 与 `app/teams/[id]/[[...tab]]/page.tsx` 的右栏 sticky 偏移 `68px → 110px`（56 + 42 + 12 余量）。
- 验证：滚动 760px 后实测右栏 `top = 110px`、吸顶栏下沿 `98px`，标题完整可见；截图 `fix/sticky-clearance.png`。

## 4. 比分格式与首页榜首金色

- `components/match/ScorePill.tsx`：首页曾出现「2 - 0」、联赛页「1-4」两种写法。统一为带空格的中划线：`raw.replace(/\s*[-–—]\s*/g, " - ")`，`text` 与 `home/away` 两条路径共用。实测首页与联赛页全部输出 `1 - 4`、`2 - 0`。
- `components/home/HomeRails.tsx`：首页右下迷你积分榜第 1 名编号改 `var(--gold)`（其余仍 `--fm-ink-4`）。实测 `rgb(242,194,48)`；截图 `fix/home-gold-rank.png`。
- 联赛页积分榜榜首编号在 m14517 已用金色，本轮只补首页。

## 验收

- 本地 `npx tsc --noEmit` 0 错误；`rm -rf .next` 后 `NODE_OPTIONS=--max-old-space-size=3072 npx next build` 通过（BUILD_ID `jDFLDRo5yPkCD5mUOkHLk`）。
- 本地门禁 38/38（74.8s）；**生产门禁 38/38（71.5s）**。
- 生产 DOM 复核：表格 9 列 9 格 gap 0、图例三色如上、右栏 sticky 110px、`.score-pill` 全部带空格、首页榜首金色。
