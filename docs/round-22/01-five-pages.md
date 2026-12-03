# Round 22：搜索链路修复 + 顶栏 4 个功能页统一打磨

执行方式：5 个子代理并行（task-18 ~ task-22），写作用域互不重叠；涉及共享样式（`app/globals.css`）的部分由主代理统一收口（本轮没有新增全局类，全部复用既有 `.hv-line` / `.hv-row` / `data-zoom-inner` 体系）；合并后一次全量构建 + 38/38 门禁 + 部署。

## 1. `/search` 纯中文搜不到球员（task-18，search-fix）

- 根因：结果页只走静态词典 `resolveSearchTerms()`，词典缺项就中断并显示「中文词典里没有对应条目」；而顶栏下拉走的是 `SearchBox` 的本地库优先链路，所以同一个人在两端表现不一致。
- 改法：
  - `app/api/search/local/route.ts`：team/player/league 条目补 `nameEn`（英文原名），match 补 `homeTeamNameEn/awayTeamNameEn`；`name` 仍是中文展示名，顶栏行为不变。
  - `app/search/page.tsx`：中文查询且词典无命中时，先查本地库，用命中实体的英文名（最多 3 个）补查上游 suggest；本地结果与上游结果合并展示，删除「词典里没有」的中断文案。
  - 新增 `lib/searchLeagueZh.ts`：先走 `zhLeague`，未命中时处理 MLS 分会名（`Major League Soccer Sprint Season Eastern Conference` → 美职联冲刺赛季东部联盟），未知 MLS 尾词回退「美职联」。
  - `mergeSuggestions()` 过滤非 team/player/league/match 类型（referee 无队名，会渲染成空 `vs` 行）以及主客队名双空的比赛。
- 实测（生产）：
  - `/search?q=卡塞米罗` → 球员行「卡塞米罗 迈阿密国际」；`leak=[]`（无英文赛事名）、`emptyMatch=[]`。
  - `/search?q=迈阿密国际` → 返回球队 + 比赛，赛事名全部「美职联」。
  - `/search?q=Messi` → 5 名球员 + 3 场比赛，无空白 `vs` 行。

## 2. `/tv-guide` 悬停裁切 + 轮次中英错拼（task-19，tvguide-fix）

- 根因：行旧类 `.hv` 让整行 `scale(1.03)`，被外层卡片 `overflow-clip` 裁掉左侧开球时间；轮次直接把上游 `Group Stage - Round 5` 塞进「第 … 轮」模板。
- 改法：行改 `.hv-line`（外层只底色+冷色阴影，不缩放）+ 内层 `data-zoom-inner` 1.015；卡片水平内边距 16→20px、行 `px-5`；新增 `lib/roundLabel.ts` 纯函数（45 种真实 `leagueStage` 全量覆盖，识别不了返回空、只显示赛事名）。
- 实测（生产，真实鼠标）：`innerScale=1.015`、`timeLeftGap=11.4px`（时间距裁切边）、`leaked=[]`、行文案「欧冠 · 第 5 轮」。

## 3. `/fifaranking` 行悬停 + 榜首金色（task-20，fifa-ranking）

- 改法：数据行改整行 `<Link>`（`id` 即国家队 teamId，实测 17 个 `/teams/{id}/overview` 均 200）；行外层 `.hv-line`（底色+6% 冷色阴影、不缩放），内容 `data-zoom-inner` 1.015；第 1 名编号 `var(--gold)`，2–3 名保持品牌蓝。
- 实测（生产悬停）：`outerScale=none`、`innerScale=1.015`、`bg rgb(238,242,247)`、`shadow rgba(15,23,42,.06) 0 6px 16px`、榜首色 `rgb(242,194,48)`、行链接 `/teams/6720/overview`。

## 4. `/lineup-builder` 汉化与质感（task-21，lineup-builder）

- 改法（`components/lineup-builder/LineupBuilder.tsx` 重写、`PitchBase.tsx` 重写、新增 `lineup.css` 普通 CSS + `lb-` 前缀；刻意不用 CSS Module——本项目 Turbopack 规则会把 `.module.css` 当普通 CSS 编译，类名映射会失效）：
  - 球员名走 `zhPlayer`、位置走 `zhPosition`，列表与球场节点全中文。
  - 圆圈内只放球衣号码，完整中文简称放圆圈正下方半透明底托；主代理追加修复：`width: max-content`（原绝对定位元素在 flex 圆钮内 shrink-to-fit 只有 20px 宽，导致每个汉字单独换行成竖排）。
  - 球场改低饱和绿茵渐变 + 12 条微条纹 + 白色草坪线（边线/中线/中圈/禁区/球门区/点球弧/角球弧/球门），`.dark` 独立一套变量。
  - 原生 `<select>` 换自定义 combobox（ARIA 完整、↑↓/Home/End/Enter/Esc、点外关闭）。
  - 顺带修 `app/lineup-builder/page.tsx` 的拜仁 id：`10143`（实为 Hebar）→ `9823`。
- 实测（生产，自动填充 11/11）：`names=[拉亚,萨利巴,莫斯克拉,怀特,因卡皮耶,厄德高,埃泽,梅里诺,萨卡,哲凯赖什,措利斯]`、`clipped=0`、`latin=[]`、`scrollX=0`；下拉面板打开显示「阿森纳/利物浦/巴塞罗那」。

## 5. `/faq` 折叠项悬停裁切（task-22，faq-fix）

- 根因：问题按钮自身 `hover:bg-*` + 全局 `button:hover{scale:1.05}`，放大后首个汉字被 `overflow-hidden` 容器裁掉。
- 改法：`components/faq/FaqAccordion.tsx` 按钮挂 `.hv-line`（同特异度覆盖成 `scale:none`），文字+箭头包 `data-zoom-inner`（1.015）；`px-4 → px-6` 留安全边距；展开/收起与键盘逻辑不变。
- 实测（生产悬停）：`outerScale=none`、`innerScale=1.015`、`gapLeft=19.46px`（首字距裁切边）、`bodyScroll=0`。

## 6. 构建 / 门禁 / 部署

- `npx tsc --noEmit` 0 错；eslint 改动文件 0 error（6 条既有 `<img>` warning）。
- 本地干净重建 `BUILD_ID=M9_HN9eFrv4_gb5kT3RXU`；本地门禁 **38/38（67.0s）**。
- 部署：commit `f0f26cd`（五项功能）+ `7f7decb`（节点名竖排修复），`deploy.sh --local-build`（本地打包 → push 源码 → rsync `.next` → 清 `of_html` → pm2 restart）。
- 生产门禁 **38/38（58.8s / 60.9s 两轮 exit=0）**；生产 `BUILD_ID=M9_HN9eFrv4_gb5kT3RXU`。
- 生产截图：`docs/round-22/fix/{prod-search-player,prod-tv-guide-hover,prod-fifaranking-hover,prod-lineup-builder,prod-faq-hover}.png`。

## 7. 已知限制

- 顶栏 `SearchBox` 对英文 MLS 查询仍走 `zhLeague`（未接入 `searchLeagueZh`，避免影响已验证的下拉链路）；如需覆盖可在后续小步合入。
- 搜索结果中个别冷门俱乐部名（如 `Messina`）仍为原文，属队名词典长尾，不在本轮范围。
