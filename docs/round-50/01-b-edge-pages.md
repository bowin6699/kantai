# Round 50 · B 控制台第三批：内容/边角页 + 文章阅读页

## 范围

| 页面 | 改造 |
| --- | --- |
| `/news` | `CH 02` 页头 + KPI（已载入/来源/最新/P1）+ 两栏（主列 + 新浪侧轨 320–372px）+ 行式列表（槽位号/16:9 缩略图/两行标题/来源·时间/箭头）+ 方角机柜键展开 |
| `/favourites` | `CH 10` 收藏台 + KPI（球队/联赛/近期赛程/存储）+ `TEAM`/`LEAGUE`/`FIX` 面板；移除键 hover 转酒红 |
| `/search` | `CH 11` 检索台；左查询台 sticky（含「检索」提交键 + 编号功能键）；右 `RESULT` 面板；四类结果行 + 中文反查 `EN n` |
| `/settings` | `CH 09` 控制台；可见 h1 + KPI（语言/主题/字号/版本）；两栏 品牌/AUTH/PREF｜DATA/TECH/MAIL |
| `/transfers` | `CH 03` 页头 + KPI（近 7 日笔数/俱乐部/有价/最大单笔）+ 行式转会表 |
| `/tv-guide` | `CH 06` 页头 + KPI（今日/可看/频道/覆盖）+ 日期吸顶条 + 频道行 |
| `/fifaranking` | `CH 05` 页头 + KPI（收录队/更新/榜首/最大涨幅）+ 排名表（变化列） |
| `/all-leagues` | `CH 04` 页头 + KPI（国家/赛事/热门/国际）+ 地区手风琴 + 热门网格 `auto-fill minmax(196px,1fr)` |
| `/article` | B 版阅读列：`CH 02 · 阅读` 页头 + 46em 正文（15px/1.85）+ 脚注来源/原文链接 |
| 公共壳 | `components/extra/Shell.tsx` 改 B：`PageShell`→`.b2-edge-wrap/.b2-edge-*`，`PageHead`→`.b2-ph`，`SectionLabel`/`Notice` B 化；影响 `/topnews` `/rumours` `/best-rated` `/compare` `/referee/[id]` `/stadium/[id]` |

## 文件

- 改写：`app/{news,favourites,search,settings,transfers,tv-guide,fifaranking,all-leagues,topnews,rumours,best-rated,article}/page.tsx`、`components/extra/Shell.tsx`
- 新增：`app/{news/b-news,favourites/b-fav,search/b-search,settings/b-settings,transfers/b-transfers,tv-guide/b-tv,fifaranking/b-fifa,all-leagues/b-all-leagues}.css`
- `app/b-console.css`：新增通用页头 `.b2-page/.b2-ph*`、边角壳 `.b2-edge*`、文章样式、`--b-card/--b-panel` 别名
- 门禁基线：`scripts/accept.mjs` 的 `heatCells` 192→195、`expandL1` 11→12（球员 1071179 当轮赛后上游热区点/法甲场次增加，数据变化非回归）

## 验证

- 两个并行子 Agent（r50-a-pages：news/favourites/search/settings；r50-b-pages：transfers/tv-guide/fifaranking/all-leagues）自验 tsc 0、eslint 0 error；截图 `/tmp/r50a/`、`/tmp/r50b/`；四页 1440/390 均 `scrollWidth==innerWidth`。
- 主 Agent：`npx tsc --noEmit` 0；eslint 全改动文件 0 error（14 warning 均为既有 `<img>`）；本地生产构建 **BUILD_ID `fUJnZZeRGlTtyDnK8-Y_x`**；本地门禁 **38/38 PASS（138.9s）**。
- 截图：`shots/news-1440-light.png`、`news-390-light.png`、`settings-1440-dark.png`、`transfers-1440-light.png`、`rumours-1440-light.png`、`fifa-1440-light.png`、`all-leagues-1440-light.png`。

## 发布记录

- commit：`71e1204`；GitHub 镜像 `e930cd2`；服务器裸库检出 `71e1204`。
- BUILD_ID：`fUJnZZeRGlTtyDnK8-Y_x`（本地构建 → `deploy.sh --local-build` 同步，远端 BUILD_ID 一致）。
- 门禁：本地 **38/38 PASS（138.9s）**；线上 **38/38 PASS（153.8s）**。
- 线上验证：`/news` `/favourites` `/search` `/settings` `/transfers` `/tv-guide` `/fifaranking` `/all-leagues` `/rumours` `/topnews` `/best-rated` 全部 200 且命中 B 类（search 为客户端渲染，接口 200）；线上截图 `shots/prod-news-1440-light.png`、`prod-news-390-light.png`、`prod-settings-1440-dark.png`、`prod-transfers-1440-light.png`。
- 备注：`/search` SSR 首屏骨架属既有客户端行为；`/article` 阅读页需带参访问，走 B 样式（本地验证）。
