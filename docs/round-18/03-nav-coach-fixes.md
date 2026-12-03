# Round 18 · 反馈修复（二）：教练历史间距 + 路由切换回到顶部

用户 m14979 抽查球队页 `/teams/9825/overview`、球员页 `/players/737066`、转会页 `/transfers` 后追加两处细节。

提交：`1ee7160 fix(ui): 教练历史赛季列加宽避免与姓名粘连；路由切换补 scroll-to-top 兜底（跳过前进后退与锚点）`

## 1. 教练历史「赛季」与教练姓名粘连

- 现象：`2026/2027米克尔·阿尔特塔` 几乎贴在一起（用户举例要 8px 左右间距）。
- 根因：`components/team/TeamInfoPanels.tsx` 里赛季列写的是 `w-[68px] shrink-0 whitespace-nowrap`，但 `2026/2027` 在 14px 字号下实际宽度是 **78px**——`nowrap` 内容溢出列宽 10px，把 `gap: 8px` 吃掉，视觉上只剩约 -2px。
- 修法：赛季列宽度 68px → **80px**（表头、表体两个 `<span>` 同步改，保持列对齐）。
- 验证（生产 DOM 实测）：`boxW 80 / scrollW 80`（不再溢出），`seasonRight 1095.5 / nameLeft 1103.5` → 实际间距 **8.0px**，与 `flex gap-2` 设定一致。
- 截图：`fix/coach-history-gap.png`。

## 2. 路由切换到球员详情页未回顶部

- 现象：从已向下滚动的联赛页点进 `/players/[id]` 时，页头会短暂贴着吸顶导航（带着上一页的滚动位置进入新页）。
- 分析：Next App Router 默认会做 scroll-to-top，但提交时机取决于流式渲染/图片撑高布局，首帧并不总是落在 0；一旦晚一帧，用户看到的就是「头像先顶到导航、再跳上去」。实测 Electron/Chromium 下列表页 → 球员页多数情况是 119ms 内归零，属于竞态而非必现。
- 修法：新增 `components/layout/RouteScrollTop.tsx`（挂在 `app/layout.tsx` 的 `MotionRoot` 之后）：
  - 只在 `pathname` 变化时归零，`?season=` 这类只改 query 的导航不打断滚动；
  - 用 `useLayoutEffect`（SSR 阶段退回 `useEffect`，避免 React 警告），在浏览器绘制前归零，消除可见跳动；
  - `popstate`（浏览器前进/后退）交给原生滚动恢复，不强行置顶；
  - 带 `#hash` 的跳转不干预；
  - 首次挂载不执行，保留刷新页面时的原生滚动恢复。
- 验证（生产实测）：
  - 联赛页滚到 899 → 点球员链接 → 新页 `scrollY = 0`；
  - 浏览器后退 → 回到联赛页并恢复 `scrollY = 899`（未被强行置顶）；
  - 只改 query（模拟赛季切换）时滚动位置 600 保持不变。
- 截图：`fix/player-top-after-nav.png`（球员页顶部与吸顶导航的正常间距）。

## 验收

- `npx tsc --noEmit` 0 错误；干净重建通过（BUILD_ID `n3hU_8kvNsTUbNBLEM4D1`）。
- 本地门禁 38/38（82.0s）；**生产门禁 38/38（71.9s）**。
- 生产复验：教练历史间距 8.0px、前进回顶/后退恢复/query 保持三项全通过。
