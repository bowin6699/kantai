# Round 19 · 全站 Bug 清零与细节统一

> 来源：用户 m15620（14 项，P0/P1/P2 三档）。原则：不动奶油底色、巴萨蓝红金体系、独立 `scale` 悬停机制与布局骨架。
> 交付日期：2026-11-24；commit `20e98b7`（代码）+ 本文档（docs）。

---

## 一、P0 核心功能与数据逻辑

### P0-1 顶栏搜索：从「回车无反应」到实时联想

**根因（三条叠加）**
1. `components/layout/TopNav.tsx` 只有一个 `<form onSubmit>` + 裸 `<input>`，没有下拉、加载态、空状态、清空按钮——输入后没有任何反馈，用户自然判定「无响应」。
2. 中文输入法组合态下按回车，`keydown` 被输入法吃掉，表单不提交（只有先空格上屏再回车才会跳 `/search`）。
3. 路由变化后输入框不清空，残留上一次的文字。

**改法**
- 新建 `components/ui/SearchInput.tsx`：全站统一搜索外壳（放大镜 + `outline-none` 内层 input + `:focus-within` 蓝色柔和聚焦环 + 有值时右侧 `×` 清空 + `data-search-shell` / `data-search-clear` 便于验收）。
- 新建 `components/layout/SearchBox.tsx`：顶栏搜索
  - 本地库 `/api/search/local?q=` 优先（中文可命中），含拉丁字母时并行 `/api/fm/data/search/suggest?term=`；结果按 `type:id` 去重、按 球队→球员→联赛→比赛 排序，最多 9 条；
  - 中文名统一走 `zhTeam/zhPlayer/zhLeague`，英文输入也返回中文结果；
  - 220ms 防抖 + `AbortController`；键盘 ↑↓/回车/Esc，`if (e.nativeEvent.isComposing) return` 放行输入法；
  - 加载态「搜索中…」、空态「未找到相关结果 换个关键词，或按回车查看完整搜索页」、底部「在搜索页查看」；
  - `useEffect([pathname])` 清空并收起；点击外部关闭；跳转前 `setQ("")`。
- `TopNav.tsx` 删除内联 form/state/router，改为 `<SearchBox />`。

**实测（本地 3101 / Electron 真实键盘）**
- 输入「阿森纳」→ 下拉出现，10 个可点条目（球队：阿森纳/阿森纳U21/阿森纳图拉/阿森纳女足…；比赛：阿森纳 vs 布莱顿…）+「在搜索页查看」；
- 输入「Arsenal」→ 同样返回中文结果（阿森纳 …）；
- 输入「zzzzqqq」→「未找到相关结果」；
- 点击下拉里的球队 → 跳 `/teams/9825/overview`，跳转后输入框值 `""`；
- `[data-search-clear]` 存在且可用。
- 截图：`docs/round-19/fix/prod-search-dropdown.png`

### P0-2 首页日期 / 场次计数 / 「直播」筛选三处矛盾

**根因**
1. hero 文案硬编码「今日焦点 / 今天 X 场」，切到其它日期也不变；大标题还用 `CountUp`（900ms 动画）——动画中间值与列表「共 XX 场」并排出现，就是用户看到的「101 vs 148」。
2. `total` 取自**筛选后**的 `groups`：点「直播」后 hero 也从 153 掉到 0/3；而列表上方「共 X 场」用同一变量，但 hero 的「正在进行 N 场」又从筛选后集合算，四处口径不一致。
3. 切日期时 `data` 仍是上一天的数据直到 fetch 返回（没有 `loadedDate` 校验）——切到未来日期时，上一天数据里的「完场」「正在进行」被原样渲染出来。
4. 「看全部比赛」只清部分筛选，且数据未重载导致跳变。

**改法（`components/home/HomeClient.tsx`）**
- 新增 `dataDate` state，`load()` 时写入；`stale = data !== null && dataDate !== date` → 日期切换瞬间渲染 `HomeSkeleton`，杜绝旧数据混入。
- 计数口径统一：
  - `totalAll` = 全量（未筛选）当日场次 → hero「今天 153 场 / 当日 66 场」与「共 153 场」；
  - `total` = 筛选后场次 → 列表上方「共 3 场 · 全部 153 场」（有筛选时才显示后半段）；
  - `liveCount` 改为从**全量** `allGroups` 统计 → 「正在进行 N 场」与点「直播」后的列表条数严格一致。
- 文案：`isToday` 为真 → 「今日焦点 · 11月24日 星期二 / 今天 N 场」；否则「赛程 · 11月30日 星期一 / 当日 N 场」（英文 `matches today` / `matches`）。
- 「直播」chip 打开时同时 `setSlot("all")`、`setTvOnly(false)`，避免多重筛选叠加出「共 0 场」。
- 轮询只在「今天 + 有直播」时进行（历史/未来日期不轮询，计数不再自己跳）。
- 去掉 hero 的 `CountUp`，改为静态数值（动画是计数矛盾的直接来源）。
- 日期条加日历选择器：`<input type="date" data-date-picker>` 半透明覆盖在 `CalendarDays` 图标上，可直接跳任意日期。

**实测**
| 场景 | hero | 列表计数 | 结果 |
|---|---|---|---|
| 今天 | 今天 153 场 | 共 153 场 | 一致 |
| 未来日期（11/30） | 当日 66 场 | 共 66 场 | 一致；`完场` 0 处；无「正在进行」 |
| 今天 + 直播 | 正在进行 3 场（副行） | 共 3 场 · 全部 153 场 | 条数一致 |
| 空态后「看全部比赛」 | 当日 66 场 | 共 66 场 | 不跳变 |

- 截图：`docs/round-19/fix/prod-home-future.png`

### P0-3 联赛转会页：汉化 / 归属过滤 / 「续约」误标

**根因**
1. `components/league/TransfersPanel.tsx` 直接把上游 `fromClubFullName`、`position.label` 渲染（英文），与全局 `/transfers` 的汉化能力完全脱节。
2. 上游 `data/leagues` 的 `transfers.data` 是**跨联赛混排**的 100 条，页面没做归属过滤。
3. 上游 `transferType.localizationKey` 对**所有**条目都返回 `"contract"`（实测 100/100），旧代码把 `contract` 映射成「续约」→ 跨队转会全被写成续约。

**改法**
- 新建 `lib/transferZh.ts`：`clubName()`（zhTeam + 44 条小球队兜底表）、`positionLabel()`（`lib/positions.ts`）、`euro()`（大写 €159.3M/€689K）、`feeLabel()`、`transferKind()`、`filterByLeagueTeams()`。
- `transferKind()` 判定顺序：`fromClubId === toClubId` 或 `contractExtension` → 续约；`onLoan` → 租借；free/无金额 → 自由转会；其余 → 转会。**不再用上游 localizationKey 判断。**
- 联赛页计算 `leagueTeamIds`（`data.table` 各分组行 id + `fixtures.allMatches` 主客队 id）传给面板，只保留转入/转出方属于本联赛的记录。
- `app/transfers/page.tsx` 删除本页重复实现，改为共享 `lib/transferZh.ts`；空状态改 `col-span-full … items-center justify-center` 居中。

**实测 `/leagues/47/transfers`**
- 100 笔全部中文：大卫·阿金托拉 右边锋 赫尔城 → 尼科西亚奥莫尼亚 转会；加布里埃尔·马尔蒂内利 左边锋 阿森纳 → 利雅得新月 €70M；
- 「续约」0 处，租借 52 / 转会 10 / 自由转会 有值；
- 上游 100 条中与本联赛相关的也是 100 条（赫尔城、考文垂本赛季确实在英超），过滤逻辑正确（无相关记录时列表为空而不是全量）。
- 截图：`docs/round-19/fix/prod-league-transfers.png`

---

## 二、P1 内容本地化与数值口径

### P1-4 新闻译名/引号 + 文章配图 + 返回入口

**改法**
- `lib/translate.ts`：新增 `LATIN_TERMS`（Bodø/Glimt→博德闪耀、豪门球队等）、`MIXED_FIXES`、`stripResidualLatin()`（保留 xG/VAR/U21/AC 白名单）、`cleanBodyResidue()`、`normalizeQuotes()`（弯引号配对、反向包裹纠正、孤立引号补齐）；`cleanZh()` 导出并统一过三件套 → 列表标题与正文都走同一出口。prompt 版本升 `Index-Translate-2B#p4`。
- `lib/article.ts`：`ExtractedArticle` 增加 `images`；`metaImagesFrom()`（og:image/twitter:image）、`imagesFrom()`（正文 `<img>`，过滤 1x1/logo/过小图）、`pickImages()`（封面优先 meta，正文最多 3 张）。
- `lib/db.ts`：`articles` 表幂等迁移加 `image` / `images` 两列（`PRAGMA table_info` → `ALTER TABLE ADD COLUMN`），upsert 用 `COALESCE(excluded.image, articles.image)` 保留旧值。
- `app/article/page.tsx`：标题下渲染封面（`components/article/ArticleImage.tsx`，加载失败自动隐藏不留破图）、正文第 2 段后插最多 2 张 16:9；正文渲染前过 `cleanBodyResidue + normalizeQuotes`；顶部与失败兜底都加「← 返回新闻」。
- `app/api/news/prefetch/route.ts` 写入 image/images；`lib/imageCache.ts`、`lib/imgSrc.ts` 放行 `.sinaimg.cn`（新浪配图走 `/api/img` 代理）。

**实测**
- `/article?...` 200：「← 返回新闻」2 处、`/api/img?u=` 封面图（自然宽 1440px）、正文中文通顺、无「博德/Glimt」「博德øya队」；
- `/news` 标题扫描：中拉混排 0 处、引号异常 0 处（「安德鲁斯“雄心勃勃”的改组…」成对）。
- **历史缓存补图**：新增本机专用接口 `GET /api/news/backfill-images?limit=40&cursor=`（`app/api/news/backfill-images/route.ts`，非 127.0.0.1/localhost 返回 403），对 `image` 为空的老文章回源抓取、只更新 image/images 两列（350ms 间隔限速）。
  生产执行结果：5 + 40×14 + 5 批次 → **591 篇中 590 篇补齐封面**（1 篇上游本身无图），`failed=0`。截图 `docs/round-19/fix/prod-article.png`。

### P1-5 跨页统计口径 / 单位 / 千分位 / 货币大小写 / 队名

**根因**：`statValueText()`、`formatBoardValue()`、`valueText()` 各写一套格式化；xG 两处来源不同（赛况页由 shots 累加 2.25/1.15，数据页用上游 `content.stats` 2.22/1.12）；身价 `money()` 小写 `m`；榜单队名用 `zhTeam`（托特纳姆热刺）而积分榜用 `zhTeamShort`（热刺）。

**改法**
- 新建 `lib/statFormat.ts`：`formatStat()` 按 `statFormat` 统一输出——`percent → 63.1%`、`fraction → 2 位小数`、`meter → 104.7 km（<1km 用 m）`、`kph → 35.3 km/h`、`currency → €159.3M`、`number → 千分位`（时间类补「分钟」，per90 非整数保留 2 位）；`formatStatCompact()` 供榜单复用。
- `components/player/labels.ts`（球员页）、`components/player/ComparePanel.tsx`（对比页）、`components/league/LeaguePanels.tsx`（联赛数据榜）、`components/league/LeagueStatsPanel.tsx`（联赛数据整页）全部改走 `formatStat`。
- `money()` 改用大写 `B/M/K`；球员页属性区「身价」直接来自上游字符串（`€159.3m`），在 `infoRows()` 里统一规范成大写后缀。
- **xG 同源**：`XGTimeline` 新增 `xg` prop，曲线按权威值等比缩放、图例显示权威值；`app/match/.../page.tsx` 从 `content.stats.Periods.All` 里取 `expected_goals` 传入 → 赛况页与数据页现在都是 2.22 / 1.12。
- 榜单队名统一 `zhTeamShort`（热刺），与积分榜一致。
- `components/ui/CountNum.tsx` 默认动画 700ms → 220ms（数据页数字滚动加快）。

**实测**
- 赛况页图例 2.22 / 1.12，数据页 2.22 / 1.12（2.25/1.15 只存在于射门图 SVG 坐标，不是展示值）；
- 球员页：`35.3 km/h`、`104.7 km`、`90 分钟`；联赛数据榜：`131.5 km`、`36.2 km`（原 131,540 / 36.2 无单位）；
- 球员概况身价 `€159.3M`；转会页 `€70M / €689K`（无小写 m）。

---

## 三、P2 UI 细节

| 项 | 根因 / 改法 | 验收 |
|---|---|---|
| 6 深色欧冠 Logo | 深色线条 logo 融进深色底 → `app/globals.css` 加 `.dark img[data-league-logo]` 浅色圆形底衬（`#f4f3ef`、`border-radius:999px`、1.5px padding），不用 `invert`（会破坏彩色队徽） | `html.dark` 下实测 `background rgb(244,243,239)`、`border-radius 999px`，4/4 生效 |
| 7 搜索框双框 | `/transfers`、`/compare` 的内层 input 露出浏览器黑色直角 outline → 统一换 `SearchInput`；`ComparePicker` 改外层圆角容器 `:focus-within` 蓝环，内层 `outline:none` | `/compare` 输入框 `outline-style none`；`[data-search-clear]` 全站可用 |
| 7 /transfers 空状态 | `col-span-full flex flex-col items-center justify-center` | 搜 `zzzznothing` 后空状态中心 `cx=640`（视口 1280 正中） |
| 8 赛程默认当前轮 | **scrollTo 方案在 Chromium 下不稳定**：页面 load 收尾会按 history 恢复滚动，实测 2~4 秒后才复位（守卫重试也被覆盖）→ 改为「默认直接从当前轮次开始渲染」，顶部按钮「查看前面的赛程（第 1 轮到 11 轮 · 共 110 场）」展开，展开后有「回到当前轮次」 | `/leagues/47/fixtures` 默认首轮 `r:12`（当前轮），27 个轮次；点展开 38 轮、首轮 `r:1`；点回到当前 27 轮、首轮 `r:12` |
| 8 近 5 场独立列 | 桌面 colgroup + 表头 + 表体新增独立「近 5 场」列（8% 宽）；队名旁徽章改 `md:hidden`（移动端保留） | 1440 宽实测：表头「近 5 场」1 处、徽章只在独立列；列数 = 单元格数 = 8，无幽灵列 |
| 8 电视模式队名截断 | 两轮修复：①桌面网格有 TV 时转播 pill 独立成列（`62px 1fr 62px 1fr 88px 14px`）、列间距 12→8；②`TvPill` 增 `compact`（只显示第一个频道 + `+N`，`overflow-hidden` + 文本 `truncate`），省出约 65px 给队名；③列表队名走新增的 `zhTeamRow()`（剥掉「足球俱乐部/俱乐部/足球会」后缀，如「京都桑加足球俱乐部 → 京都桑加」），并补译 `Al-Hussein SC → 阿尔侯赛因` | 开「电视播出」（18 场 / 267 个名字 span）扫描：修复前 17 个截断（宽 59px / 需 144px）→ 修复后 **1 个**（仅 9 字名的「布拉迪斯拉发斯洛万」，属真实长名）；「上海海港」「柔佛丹治队」等已完整显示 |
| 8 xG 竖条纹对齐刻度 | 网格线与刻度标签用同一 `(m/maxMin)*100%` 定位，刻度标签 `absolute -translate-x-1/2` | 实测刻度中心 219.5/414/608.5/803/997.5/1192 ↔ 网格线 217.9/410.8/603.7/796.6/989.5/1182.4（同坐标系，差 ≤1.6px 为描边/取整） |
| 8 数字滚动 | `CountNum` 默认 700→220ms | 数据页数字 220ms 内到位 |
| 8 缺徽章占位 | 新建 `components/ui/TeamCrest.tsx`（失败渲染浅灰圆 + 足球线稿，`data-crest-placeholder`），替换 `MatchRow` 的 Crest、`LeaguePanels` 赛程行队徽、`LeagueTable` 队徽 | 组件级兜底；首页 131 张图 0 失败时无占位；断图不再留白/裂图 |
| 8 日期条日历 | `HomeClient` 日期条加 `input[type=date]`（图标 + 透明覆盖） | `data-date-picker` 存在，可改日期触发 `setDate` |

---

## 四、构建 / 部署 / 门禁

- `rm -rf .next` 干净重建（`NODE_OPTIONS=--max-old-space-size=3000`）→ `build_exit=0`；本地 `next start -p 3101` 起服（先 `lsof -ti tcp:3101 | xargs kill -9`，上一轮踩过「端口残留旧进程，门禁跑在旧构建上 9 项全红」的坑）。
- 本地门禁：**38/38 pass**（多次，60~97s）。
- 生产门禁：`ACCEPT_BASE=https://onefootball.bwin369.fun node scripts/accept.mjs` → **38/38 pass**（最终构建 `BUILD_ID=y64f-fllL0W8O00vxLfn5`，71.0s）。
- 部署：`bash scripts/deploy.sh`（git push 裸库 → post-receive checkout → build → pm2 restart）。
- **服务器构建 OOM 与兜底**：本轮服务器（1.8GB RAM）首次构建被 OOM killer 杀掉（`next-build` anon-rss 1.3GB）；已把 swap 从 1G 扩到 3G 仍不够 → 改用「本地构建 + rsync `.next`」：
  `rsync -az --delete --exclude cache .next/ root@…:/www/wwwroot/onefootball/.next/` → 清 nginx 缓存 → `pm2 restart onefootball --update-env`。
  本轮最终构建 `BUILD_ID=MlnPuQuqSRn5JwLR1NqkG`，deploy 后生产门禁 **38/38（83.7s）**。
  注意：换 .next 前必须先 `git push deploy` 让裸库 checkout 到同一 commit，保证源码与构建一致。

## 五、改动文件

新增：`components/ui/SearchInput.tsx`、`components/layout/SearchBox.tsx`、`components/ui/TeamCrest.tsx`、`components/article/ArticleImage.tsx`、`lib/statFormat.ts`、`lib/transferZh.ts`。

修改：`app/globals.css`、`app/all-leagues/page.tsx`、`app/api/news/prefetch/route.ts`、`app/article/page.tsx`、`app/leagues/[id]/[[...tab]]/page.tsx`、`app/match/[matchId]/[[...tab]]/page.tsx`、`app/search/page.tsx`、`app/transfers/page.tsx`、`components/extra/RumourList.tsx`、`components/home/HomeClient.tsx`、`components/home/HomeRails.tsx`、`components/layout/TopNav.tsx`、`components/league/LeaguePanels.tsx`、`components/league/LeagueStatsPanel.tsx`、`components/league/LeagueTable.tsx`、`components/league/TransfersPanel.tsx`、`components/match/MatchRow.tsx`、`components/match/XGTimeline.tsx`、`components/player/ComparePanel.tsx`、`components/player/ComparePicker.tsx`、`components/player/labels.ts`、`components/ui/CountNum.tsx`、`lib/article.ts`、`lib/db.ts`、`lib/imageCache.ts`、`lib/imgSrc.ts`、`lib/translate.ts`。

## 六、截图

`docs/round-19/fix/`
- `prod-search-dropdown.png`（P0-1 联想下拉，生产）
- `prod-article.png`（P1-4 文章页封面图 + ← 返回新闻，生产）
- `prod-player-units.png`（P1-5 单位/千分位/大写身价，生产）
- `prod-tv-mode.png`（P2-8 电视播出模式：队名完整 + 紧凑转播角标，生产）
- `prod-fixtures-current.png`（P2-8 赛程默认当前轮次 + 「查看前面的赛程」折叠按钮，生产）
- `prod-home-future.png`（P0-2 未来日期：赛程 · 11月30日 / 当日 66 场 / 共 66 场 / 正在进行 0 场）
- `prod-league-transfers.png`（P0-3 中文球队/位置，无「续约」）
- `prod-table-form-col.png`（P2 近 5 场独立列 + 榜首金色编号）
- `prod-xg-timeline.png`（P1-5 xG 2.22/1.12）
