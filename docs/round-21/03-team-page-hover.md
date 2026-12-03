# 球队详情页：悬停补齐 + 4 处细节修复

对象：`/teams/[id]/overview` 及 `/teams/[id]/{fixtures,squad,stats,transfers}`（本轮以 `/teams/9847/overview`＝巴黎圣日耳曼 验收）。
约束：不动冷雾钛白配色与布局骨架，只补交互手感与 4 处细节。

## 一、悬停补齐

### 1.1 底部积分榜行（含「当前球队」高亮行）

| 项目 | 改前 | 改后 |
| --- | --- | --- |
| 行容器 | `<Link data-srow>` | `<Link class="hv-srow">` + `data-me`（当前球队） |
| 触发的规则 | 全局 `a[href][data-srow]:hover`（0,3,1）把 `scale` 置为 `none` | 新增 `.hv-srow` / `a[href].hv-srow:hover`（0,3,1 打平） |
| 外层 | 无反应 | `background var(--fm-hover)` + `box-shadow 0 6px 16px rgba(15,23,42,.08)` + `z-index:5`，`scale:none` |
| 内层 | — | `[data-zoom-inner] scale:1.02`（整行内容微放大，避开卡片 `overflow-hidden` 裁切） |
| 当前球队行 | 悬停无变化（inline 底色压掉 background） | 追加 `inset 0 0 0 999px color-mix(var(--blue) 9%)` 叠层，悬停更深但不破坏蓝色左边条 |

实测（真实鼠标）：`bg rgb(238,242,247)`、`shadow rgba(15,23,42,.08) 0 6px 16px`、外层 `scale:none z:5`、内层 `1.02`；`data-me` 行阴影含 `color(srgb…)`（叠层生效）。

### 1.2 各区块行

| 区块 | 组件 | 改法 |
| --- | --- | --- |
| 接下来的比赛 / 近期战绩 | `components/team/TeamPanels.tsx` `TeamFixtures` | `.hv` + `hover:bg` → `hv-line` + 内层 `data-zoom-inner`（外层底色 + 冷色 6% 阴影 + 内层 1.5%） |
| 评分最高 | `components/team/TopRated.tsx` | 同上 |
| 队内射手 | `app/teams/[id]/[[...tab]]/page.tsx` | 同上 |
| 教练历史 | `components/team/TeamInfoPanels.tsx` `CoachHistory` | 每行 `hv-line` + 内层；姓名保留 `title` |
| 荣誉室 | `components/team/TrophyRoom.tsx` | `summary` → `hv-line` + 内层 |
| 赛程难度 | `components/team/TeamInfoPanels.tsx` `FixtureDifficulty` | 有 `matchId` 时整行变 `<Link href="/match/…">` + `hv-line`，否则 `li.hv-line` |
| 阵容 | `components/team/TeamPanels.tsx` `SquadRow` | `hv-line` + 内层 |
| 数据页队内前三 | `components/team/TeamStatsPanel.tsx` | 行由 `div` 改 `<Link href={/players/${id}}>` + `hv-line` |
| 转会页 | `components/team/TeamTransfersPanel.tsx` | 行改 `<Link href={/players/${playerId}}>` + `hv-line` |
| 顶部二级导航 | `components/match/TabsBar.tsx` + `app/globals.css` | `scale:1.05` + `translate: 0 -1px` + `0 4px 12px rgba(15,23,42,.08)` 轻浮起；滚动容器桌面 `lg:overflow-x-visible`，不再裁切放大与阴影 |

### 1.3 冷色阴影与特异度修正

基础规则 `a[href]:not([data-no-hover]):hover`（0,3,1）原本带黑色 `0 6px 16px rgba(0,0,0,.1)`，会盖掉 `.hv-line/.hv-card`（0,1,0）的冷色阴影，导致「阴影不冷」。本轮：

- 为 `.hv-card` / `.hv-line` 增加带前缀选择器 `a[href].hv-card:hover`、`a[href].hv-line:hover`、`summary.hv-line:hover`；
- 全站悬停阴影统一冷色：大行 `rgba(15,23,42,.10)`、卡片 `.08`、阅读行 `.06`。

## 二、4 处细节

1. **近期战绩徽章 W/D/L → 胜/平/负**：`TeamFixtures` 结果徽章由单字母 16px 改「胜/平/负」18px 圆角小方块（保留 `title` 全称），与头部 FormPills 一致；页面已无 `>W<` / `>D<` / `>L<` 单字母。
2. **荣誉室 0 冠不再出现前导「· 」**：文案改为 `[won ? `${won} 冠` : "", runnerup ? `${runnerup} 亚` : ""].filter(Boolean).join(" · ")`；实测出现「1 亚」「2 冠 · 1 亚」，无「 · 1 亚」。
3. **赛程难度日期与接下来的比赛统一本地时区**：新增 `lib/format.ts#matchDateTime(iso, lang)`，输出 `M月D日 HH:MM`；`FixtureDifficulty` 不再用 `matchDateUtc.slice(5,10)`（UTC 日历日）。实测两处均为「11月29日 03:45」「12月5日 03:45」。
4. **教练姓名列放宽 + `title` 全名**：赛季列保持 80px（`2022/2023` 实测 78px 不溢出）、场次/胜率列 34px、行内边距 `px-2` 与 `gap-1.5` 让姓名列拿到 152px；10 字姓名「什里斯托费·加尔蒂埃尔」`clientWidth = scrollWidth = 152` 不截断，且始终带 `title`。场次格只放数字（表头已写「场次」），修掉「11 换行成 场」的回归。

## 三、验证

- `npx tsc --noEmit` 0 错；`rm -rf .next` + `NODE_OPTIONS=--max-old-space-size=3000 next build` 多次 exit=0。
- 本地门禁 `ACCEPT_BASE=http://127.0.0.1:3101 node scripts/accept.mjs` → **38/38，62.9s，exit=0**。
- 探针（真实鼠标 `sendInputEvent`）：`.hv-srow` 外层 `scale:none`/`bg`/冷色 `.08` 阴影 + 内层 `1.02`；`.hv-line` 冷色 `.06` + 内层 `1.015`；二级标签 `scale 1.05` + `translate 0 -1px` + 冷色阴影，桌面容器 `overflow: visible`。
- DOM/SSR：`a.hv-line` 19 行、`summary.hv-line` 11 行、赛程难度 5 行全部可点；迷你积分榜 5 行含 1 枚 `data-me`；`scrollWidth = clientWidth = 1425`（无横向溢出）。
- 截图：`docs/round-21/fix/{team-overview-full,team-hover-standing,team-hover-fixture,team-hover-tab,team-squad,team-stats,team-transfers}.png`。

## 四、顺手补齐（同页一致性）

- 球队转会页俱乐部名走 `lib/transferZh.ts#clubName`（阿贾克斯 → 巴黎圣日耳曼），费用走 `euro()`（`€45M` 而非 `€45m`），日期列加 `whitespace-nowrap` 并加宽到 46px（原先「08-16」折成两行）。
- 球队数据页队内前三、转会页行改为可点击进球员页（原为纯文本），悬停即统一为 `.hv-line`。

## 五、上线与生产复验

- 代码 commit `ad75946`；`deploy.sh --local-build`（本地打包 → push 源码 checkout 同 commit → rsync `.next` → 清 `of_html` → pm2 restart）。
- 生产 `BUILD_ID = 3GeXlnPnNw3z28QTdFTSF`；生产门禁 **38/38，exit=0，60.5s**。
- 生产实测（真实鼠标）：`.hv-srow` → `bg rgb(238,242,247)` / `shadow rgba(15,23,42,.08) 0 6px 16px` / 外层 `scale:none z:5` / 内层 `1.02`；`data-me` 行含 inset 叠层；`.hv-line` → 冷色 `.06` + 内层 `1.015`；二级标签 → `scale 1.05` + `translate 0 -1px` + `0 4px 12px rgba(15,23,42,.08)`，容器 `overflow: visible`。
- 生产 SSR 复核：荣誉室出现「1 亚」「2 冠 · 1 亚」无前导点；赛程难度「11月29日 03:45」「12月5日 03:45」「12月13日 00:15」；无 `>W<`/`>D<`/`>L<`；教练 `title` 全名在 16 行均有。
- 生产截图：`docs/round-21/fix/prod-team-{overview,hover-standing,hover-fixture,transfers}.png`。
