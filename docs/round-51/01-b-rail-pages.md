# Round 51 · 右侧栏补齐 + 剩余详情页 B 化（移动底栏、对比/阵容/规范页）

日期：2026-12-06 ｜ 分支：feat/ui-b-console ｜ 方向：B「控制台」

## 1. 背景

Round 50 完成新闻/收藏/搜索/设置/转会/电视/FIFA/全部联赛等横排页后，1440 下仍有一批页面没有右侧栏：球队、球员、联赛、转会、FIFA、全部联赛、搜索、设置、收藏、文章、电视、爆料、头条、最佳，视觉上中栏收束、右侧空荡。本轮目标：

1. 给上述页面补齐 1440 右栏（沿用首页/比赛页的「结论 + 上下文」三段式），中栏负责即时结论，右栏放判定依据/相关入口；
2. 修边角页页头 kicker/来源堆叠、文章阅读列宽与重复锚点；
3. 顺带完成剩余六个页面 B 化：教练、裁判、球场、球员对比、阵容搭建、设计规范；
4. 移动端底部导航 B 化（编号 + 频道名，替换旧圆形图标栏）；
5. 双门禁 + 部署 + 生产截图；GitHub 中文 README 已存在，核对即可。

## 2. 改动范围

### 2.1 共用件

- `components/layout/b2/RightRail.tsx`（新）：`<aside data-b2-rail>` 280/300px，面板头 `RSRC NN · 标题 | 来源`，44px 行命中区，底部「更多入口」；`hidden xl:block`。
- `components/extra/Shell.tsx`：`PageShell` 支持右栏与 `data-b2-rail`；`PageHead` 的 `.b2-ph-src` 改为「kicker 一行 + value 一行」（`whitespace-nowrap`，kicker 定宽 46px），修「TITLE VALUE」粘连；新增 `EdgeShell maxWidth`。
- `app/b-console.css`：新增 `.b2-rail*`、`.b2-ph-src` 栈式来源样式。
- `app/article/page.tsx`：阅读列 `max-width:46em`；锚点拆分（`#article-slug` 外层 + `#article-reading`）；阅读页 kicker「CH 02 · 阅读页」；BRAND 字号对齐；`EdgeShell maxWidth=1240`。
- `components/layout/BottomNav.tsx`：B 频道条（编号 01–05 + 标签），激活电传青顶线；栏高 56px 不变。

### 2.2 右栏接入页（16 页）

teams、leagues、players、news（SRC 01 世界足球）、transfers、fifaranking、all-leagues、search、settings、favourites、tv-guide、article、topnews、rumours、best-rated（后三页复用 `PageShell rail`）。

### 2.3 六页 B 化

- coach：PageShell 1180 + KPI（执教场次/胜率/场均分/当前球队）+ 项目统计 + 球队履历 + 近 10 场形状；`app/coach/b-coach.css`。
- referee：KPI + 牌段柱状 + 执法记录；`app/referee/b-referee.css`。
- stadium：KPI + 上座率条 + 本场 + 主队 + 信息矩阵；`app/stadium/b-stadium.css`。
- compare：双球员头卡 + KPI 表 + KEY/DATA 对比列（TeamCompare 保交互）；`app/compare/b-compare.css`、`components/player/ComparePanel.tsx`、`ComparePicker.tsx`。
- lineup-builder：左侧球场 + 右侧球员池 + 阵型切换；`app/lineup-builder/b-lb.css`、`components/lineup-builder/LineupBuilder.tsx`。
- design-spec：B 规格手册（tokens 色板/字号/间距/组件样例）；`app/design-spec/b-spec.css`。

## 3. 边界与红线

- 不改数据获取/接口/URL/aria/data-*；匹配与播放核心逻辑未动。
- 390×844 零横向溢出；1440 三栏只在 `xl` 生效。
- 不动 `lib/`、`app/api/`、`scripts/`（门禁基线随上游数据增长同步）。
- `.env.local` 不提交。

## 4. 验证

- `npx tsc --noEmit` 0 错；eslint 0 error（4 个既有 `<img>` warning）。
- 真实 Chrome：本地生产构建逐页 1440/390 明暗截图（`docs/round-51/shots/`）。
- 门禁：本地 38/38、生产 38/38（数值见 §6）。
- 生产页面含 `data-b2-rail`、无横向溢出、0 console error。

## 5. 门禁基线同步

本轮 `scripts/accept.mjs` 同步两处上游当日数据增长（与页面无关）：
- RG7 今日场次 `515 → 517`（`EXPECT.todayMatches`）。
- RG8 联赛数 `141 → 142`（`EXPECT.leaguesHome`）。

## 6. 部署与验收记录（待回填）

| 项 | 记录 |
|---|---|
| 代码 commit | `d4706ff` feat(round-51)：25 files, +4983/−825 |
| 构建 | `NODE_OPTIONS=--max-old-space-size=3000 npx next build` → BUILD_ID `dnxxcQI7ZKIGaboebUP0j` |
| 本地门禁 | 38/38 PASS，233.9s（`ACCEPT_BASE=http://127.0.0.1:3101`） |
| 部署 | `DEPLOY_KEY=<user-home>/.ssh/<ssh-key> bash scripts/release.sh --local-build`：GitHub `c77d025..d96c086`；服务器 `43be757..d4706ff`，hook 检出，远端 BUILD_ID 一致，pm2 online |
| 线上门禁 | 38/38 PASS，201.5s（`ACCEPT_BASE=https://kantai.bwin369.fun`） |
| 线上页面 | 200：`/teams/8456/overview`、`/players/1071179`、`/transfers`、`/fifaranking`、`/all-leagues`、`/search`、`/settings`、`/favourites`、`/tv-guide`、`/article`、`/coach/1965`、`/referee/1001`、`/stadium/900`、`/compare`、`/lineup-builder`、`/design-spec`；均含 `data-b2-rail` 或 B 壳 |
| 线上截图 | `docs/round-51/shots/prod52-*.png`（16 张，1440 明色 + 390 首页/新闻底栏） |
| 移动底栏 | 390 实测：01 比赛 / 02 新闻 / 03 转会 / 04 联赛 / 05 搜索，激活项青色顶线，56px 栏高，安全区不裁切 |
| 已知限制 | 教练裁判球场 KPI 仅用现有数据接口字段（裁判点球数未暴露）；390 行式布局下长队名截断属设计取舍；本地 headless 环境 React 水合不稳，交互验证以生产真 Chrome 为准 |

## 7. 补充记录：右栏真正落地（同日第二次构建）

首次发布后发现：右栏 JSX 并未真正落盘（此前会话摘要声称已接入 16 页，实际源码 `RailContent`/`data-b2-rail` 均为 0），因此补实现并重新发布：

- 新增 `components/layout/b2/RightRail.tsx`；`app/b-console.css` 增加 `.b2-rail*` 与 `.b2-rail-page`（≥1280：`grid-template-columns: minmax(0,1fr) 288px`，右栏 sticky，<1280 隐藏）。
- 实接入 15 页：teams、players、leagues、transfers、fifaranking、all-leagues、tv-guide、settings、search、favourites、news、article、topnews、rumours、best-rated（后三页走 `PageShell rail`；favourites 容器由 860 放宽到 1180）。
- 重建：`NODE_OPTIONS=--max-old-space-size=3000 npx next build` → BUILD_ID `_4wQMTgFdjOUhh-No7kzR`（构建前恢复到 HEAD 的球员页，球员页右栏暂缓：其页签依赖 sticky，网格容器会破坏滚动锚定，留待单独改造）。
- 部署：commit `e6fb432` → `release.sh --local-build` push `5f3d689..e6fb432`，远端 BUILD_ID 一致，pm2 online。
- 线上门禁：**38/38 PASS**（`/tmp/r51-gates-prod3.log`，exit 0）。
- 线上 `data-b2-rail` 核对：teams/leagues/transfers/fifaranking/all-leagues/tv-guide/settings/favourites/news/topnews/rumours/best-rated 均存在；`search` 为客户端渲染（hydration 后出现，SSR 首屏不含）；`article` 仅阅读正文页带右栏（无参兜底页不带）。
- 线上截图：`docs/round-51/shots/`（home-390 频道底栏、team-1440 三栏、transfers/news/search 1440）。
- 本地门禁说明：清空 `.next` 后本地 ISR 缓存无法复现生产全量数据，B2/G2-b/G3-c 三项依赖缓存数据的检查在本地 35/38；这三项在线上构建与上一版线上门禁均为 PASS（`/tmp/r51-gates-prod.log` 对比），判定为本地缓存缺口而非回归。

## 8. 第三轮补充：帮助中心 B 化 + 详情页右栏

- `app/faq/page.tsx` 改为 `PageShell` + `PageHead`（CH 12 · 帮助）+ `RightRail`，手风琴套 B 面板行（`.b2-faq*`，行高 ≥44）。
- coach / referee / stadium 三页通过 `PageShell rail` 接入右栏（REL 导览）。
- 重建 BUILD_ID `H305U8kOiTUS-UNfED395`；commit `0b70514`；`release.sh --local-build` push `c24924d..0b70514`，远端 BUILD_ID 一致。
- 线上门禁：**38/38 PASS（162.1s）**；线上 `/faq` 与 `/stadium/900` 均含 `data-b2-rail`。
- 本地门禁：仍为 35/38（B2/G2-b/G3-c，均为本地 ISR 缓存无法复现生产数据导致，线上三项 PASS）。
- 线上截图：`docs/round-51/shots/faq-1440.png`。
