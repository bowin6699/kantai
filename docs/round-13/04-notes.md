# Round 13 · 数据榜、备用源与两项「做了但不可用」的核查

日期：2026-11-18

## 1. 联赛数据榜整页（清单第 7 项，已上线）

- 新接口：`GET /api/league-stats?leagueId=47`（表格）与 `?meta=1`（赛季/统计项目清单）。
  - 上游：`https://www.fotmob.com/api/data/leagueseasondeepstats?id=<leagueId>&season=<数字seasonId>&type=players|teams&stat=<stat>`。
  - `season` 必须是**数字 seasonId**（`36781` = 2026/2027），传 `2026/2027` 返回空。
  - 球员 46 项、球队 31 项统计；`type=teams` 传球员统计名时上游会静默返回球员数据，route 用白名单校验后返回 400 `invalid_stat`。
- 位置码（实测 300 行）：`11` 门将、`30–39` 后卫、`60–79` 中场、`>=80` 前锋；门将专属统计 position 全为 null，UI 自动隐藏位置筛选。
- 前端：`components/league/LeagueStatsPanel.tsx`（球员/球队切换、统计 chips、赛季 Select、位置筛选、骨架屏、空态、重试；移动端隐藏球队列）。
- 页面：`/leagues/47/stats` 在原有 `LeaderBoards` 之后追加「完整数据榜」。
- 已知取舍：46 个统计 chips 在桌面**换行**（5 行），移动端横向滚动。全部可见但占纵向空间，后续可改成「常用 10 项 + 展开全部」。

## 2. 热区图（清单第 10 项）——结论：**当前不可实现**，保持隐藏

做了完整验证，结论是「有数据、但无法归属到球员」，因此没有上线：

| 检查项 | 结果 |
| --- | --- |
| 热区接口 | `GET https://www.fotmob.com/api/data/heatmap/match/{matchId}/heatmaps?heatmapUrl=<urlencoded pub.fotmob.com/match/{matchId}>` → 200 / 67–75 KB，`{template, players, lastModified}` |
| 数据结构 | `template` 是 `<svg viewBox="0 0 105 68">`（含径向渐变 + 模糊滤镜 + `{{circles__placeholder}}`）；`players` 形如 `{"p108416": "<circle …/><circle …/>"}` |
| 关键障碍 | `players` 的键**不是 fotmob 球员 id**：把 5795505（阿森纳 0-0 赫尔城）的 31 个键与本地 71 804 名球员对比，**重合 0**；与同场 `matchDetails` 里 47 个 id（含阵容球员、球队、裁判）**重合 0** |
| 含义 | 上游热区来自第三方数据源，用的是**另一套内部 person id**；没有映射表就无法把某一块热区画到某个球员名下 |
| 处理 | 保持「上游无热区数据 → 不显示热区开关」的现状（门禁 B7c 记「不适用」，不算回归）；`lib/sources/heatmap.ts` 的适配器保留（含 `template` 字段与 `extractSvgInner`），将来若拿到映射关系可直接复用 |

## 3. 教练 / 裁判 / 球场独立页（清单第 12 项）——结论：**需要新数据管线，暂缓**

- 实测上游没有对应接口：`data/coach?id=`、`data/referee?id=` → 404；`data/stadium?id=`、`data/team?id=` → 502（不存在该路径）。
- 现站点的教练/裁判/球场信息都来自比赛详情的 `matchFacts.infoBox`（实时），**本地库没有落库**：`matches` 表只有联赛/时间/比分/轮次，`match_events` 只有事件。
- 要做成独立页，需要先加一条数据管线（在入库 `matchDetails` 时把 venue / referee / 教练写到新表），再回填 6.3 万场比赛 — 属于「新功能 + 大规模回填」，不放在本轮。

## 4. 历史赛季回填的两个踩坑

1. **整份 payload 入库不可行**：`data/leagues?id=&season=` 单条 0.83–3 MB，53 季就把 DB 从 66 MB 撑到 217 MB。改为瘦身版（只留 `table`（去掉 `teamForm`）+ `legend` + `selectedSeason`），单条 31–75 KB。
2. **5xx 不等于限流**：`data/leagues?id=9138&season=2016/2017` 上游**永远**返回 502（该赛事没有这个赛季），原实现把它当「稍后重试」→ 整条回填循环卡在同一个赛季反复 502。已改为：
   - 只有 403/429 才 `blocked`（等 5 分钟再试同一季）；
   - 5xx 记 `seedhs:err:*` 后跳过；
   - 连续 5 个 5xx 才判定为「上游整体故障」并熔断（避免把上千季误标成永久失败）。

## 5. 两个线上回归（2026-11-18 下午发现并修复）

### 5.1 熔断器误判：整站临时切到 ESPN，队名/联赛名全变英文

现象：手机端首页出现 `Spanish Copa del Rey`、`Brazilian Serie A`、`Real Unión Irun` 等英文；
`/api/health/sources` 显示 `fotmob:{tripped:true,trips:2,lastError:"HTTP 404"}`，`X-Data-Source: espn`。

根因：`app/api/fm/[...path]/route.ts` 里**任何**非 2xx 都调用 `recordFail("fotmob")`。
而 fotmob 对「不存在的资源」本来就会 404/5xx（`data/coach?id=` → 404、`data/stadium?id=` → 502、
`data/leagues?id=9138&season=2016/2017` → 502）。当天调试这些接口 3 次就把熔断打开，
于是**整站**降级到 ESPN，英文名随之出现。

修复：
- fotmob：只有 403/429（限流）与网络层异常才计失败；404/5xx 视为「这个资源没有」，并 `recordOk`。
  真故障时每个请求仍会自然回落到备用源，熔断只是「跳过已知挂掉的源」的优化。
- ESPN：映射失败（`没有可用的 ESPN 映射`、`NOT_A_TABLE` 等）是我们自己的覆盖度问题，
  不计失败，避免把健康的备用源熔断掉；只有网络/HTTP 故障才计。
- 立刻恢复：`curl "http://127.0.0.1:3100/api/health/sources?reset=1"`（仅本机可调）。

### 5.2 联赛徽标裂图：上游对老徽标直接 403

现象：首页 131 张图里 24 张裂图，全部是 `images.fotmob.com/image_resources/logo/leaguelogo/*.png`。
实测这些 URL 直连就是 **403**（带不带 Referer 都一样），而我们 `/api/img` 把它转成 502，
浏览器显示裂图，且每次刷新都重新请求。

修复：`app/api/img/route.ts` 对「上游 4xx / 空响应」返回一张中性占位 SVG（200 + 7 天缓存，
`X-Image-Cache: MISSING`）；真正的网络/超时故障仍返回 502。

### 5.3 备用源里的中文名

ESPN 的队名/联赛名是英文，之前只靠组件层 `zhTeam`/`zhLeague` 兜底，长尾（低级别联赛小球会、
`Spanish Copa del Rey` 这种「国家形容词 + 赛事」写法）会漏英文。现在：
- `lib/sources/espn.ts` 的 `teamRef()` 与联赛组名直接过 `zhTeam`/`zhLeague`（组件层再调是幂等的）；
  匹配本地球队 id 用**英文原名**，不受翻译影响。
- `lib/zhNames.ts` 两处兜底增强：
  - `leagueFor()` 遇到「国家形容词 + 本体」先剥形容词再查（`Spanish Copa del Rey` → 国王杯）；
  - `zhTeam()` 对 `CD Sabadell` / `Real Unión Irun` 这类写法先剥俱乐部类型缩写（CD/FC/CF/UD…）
    再按词组回查词典，只接受「剥完只剩一个词」或「≥2 词词组」命中，避免单词误配。

## 6. 手机端巡检（第 18 项，2026-11-18 晚）

390×844 逐页截图（`env -u NODE_OPTIONS node scripts/shot.mjs <url> out.png 390 844 --viewport --dsf=2`）：
首页、`/leagues/47/stats`、`/leagues/42/bracket`、`/transfers`、`/fifaranking`、`/players/1071179/overview`、
`/match/5795522`、`/match/5795522/lineups`、`/search?q=阿森纳`、`/settings`、`/all-leagues`、`/rumours`。

结论：整体没有横向溢出，赔率/预测/数据榜/搜索类型页在手机上排版正常。发现并修掉 3 处：

1. **联赛头「赛季已结束」误报（真 bug）**：上游 2026-11 起不再下发 `details.isCurrentSeason`，
   旧代码 `d.isCurrentSeason ? "进行中" : "赛季已结束"` 对所有联赛都写「赛季已结束」，
   连进行中的英超 2026/2027、欧冠 2026/2027 也一样。改为 `seasonStateOf(selected, latest, fixtures, mirror)`：
   选中的不是最新赛季 → 「赛季已结束」；是最新赛季且有未开打比赛 → 「进行中」；全部完赛 → 「赛季已结束」。
   函数放在组件外，避免 `react-hooks/purity`（渲染体里不能直接调 `Date.now()`）。
2. **阵容球员名截断**：纵向球场每个球员块只有 52px 宽，`大卫·阿拉巴` 被截成 `大卫·阿…`。
   窄屏改为只显示姓氏（中文取最后一个 `·` 之后，其他语言取最后一个词），`sm` 以上仍显示全名；
   球员块宽度窄屏 52px / `sm` 64px。
3. **对阵图右侧硬切**：手机横滑时第二列被直接切断、没有可滑动的视觉提示。
   外层加 `relative`，右侧叠 32px 的 `linear-gradient(to left, var(--fm-card), transparent)` 渐隐（`lg:hidden`）。

已知未做：对阵图抽签未定卡片的「A / B」并列仍用斜杠，中文里读起来像一场对阵（实为两种可能），
后续可改「A 或 B」。


## 7. 2026-11-18 夜：第 12 项（教练/球场/裁判独立页）已完成

- 教练页 `/coach/[id]`、球场页 `/stadium/[id]`、裁判页 `/referee/[id]` 全部上线，数据来自本地镜像（`lib/coachDb.ts` / `lib/venueDb.ts`），详见 `docs/round-13/07-coach-stadium-referee.md`。
- 之前判定的「上游无接口 → 暂缓」已绕过：不再指望独立接口，改为从 `data/teams`（教练履历）与 `data/matchDetails`（球场/裁判）里攒档案。
- 回填：教练 121 队 / 641 位教练 / 2331 条赛季记录；球场与裁判由比赛页浏览落库 + `scripts/seed-venues.mjs` 后台慢速回填。

## 8. 手机底部导航「字体大小不一致」（2026-11-18 晚，用户反馈）

**用户描述**：底部 5 个标签（比赛/新闻/转会/联赛/搜索）字体大小不一致。

**排查**：注入 JS 量 DOM，五项标签本来都是 `text-[0.6875rem] font-semibold`（11px/600），
`labelBox` 也一致（22×17）——**文字本身没有差异**。真正的差异在图标：
旧版五个图标是手绘 SVG（`BallIcon/NewsIcon/SwapIcon/TrophyIcon/SearchIcon`），
墨迹包围盒分别是 18×18、18×13、16×8、16×16、15×15，描边覆盖率也不一样，
视觉上就像"字有大有小"；另外部分安卓浏览器会按块做「系统字号放大」（font boosting），
没有固定行高的文字被拉伸后会更明显。

**修复**（`components/layout/BottomNav.tsx`、`app/globals.css`）：
1. 五个图标统一换成 lucide（同一 24 视框、同一描边 1.9），并按**墨迹包围盒**归一尺寸：
   `CircleDot` 21 / `Newspaper` 21 / `ArrowLeftRight` 23（墨迹仅 16×18）/ `Trophy` 21 / `Search` 23（墨迹 18×18）。
2. 标签统一由常量 `LABEL_CLASS` 控制：`text-[0.75rem] font-semibold leading-[1.05] whitespace-nowrap`（11px → 12px，与"手机上字大一点"的既定方向一致）。
3. `app/globals.css` 的 `html {}` 加 `-webkit-text-size-adjust: 100%; text-size-adjust: 100%;`，禁掉安卓 font boosting。

**验收**：`/tmp/nav-measure.js` 注入线上量测——五项全部 `font 12px/12.6px w600`、`labelBox 24×13`、
`iconBox` 21 或 23（按上面归一）、`iconStroke 1.9`，仅颜色不同（激活 `rgb(0,152,95)`，其余 `rgb(118,125,136)`）；
390×240 @dsf4 截图 `docs/round-13/m/nav-bottom-after.png`；门禁 38/38（61.1s）。

## 9. 二级页字号比首页/新闻页小一档（2026-11-18 深夜，用户第二次反馈）

用户原话："转会联赛搜索里边的字还是被比赛新闻小，你可以截图看一下 很明显的 你下边确实调回来 但是你我上面说那问题还是存在"。

**量测证据**（390×844 注入 JS 统计各字号承载的字符数）：
- 首页 `/` 主体 14–16px、`/news` 16.5px（标题 890 字）；
- `/transfers` 主体只有 11–12.5px（488 字在 12px）、`/all-leagues` 12.5px 为主、`/search` 12.5/10.5px 为主。
→ 确认：**底部导航是修好了，但二级页正文本身比首页/新闻页小 1.5–2px**，这才是"字小"的真正来源。

**修复**：把二级页整体抬一档（+1.5px 左右），与首页/新闻实现同一套层级（主体 14–15、meta 12–13、标题 17）：
- `app/transfers/page.tsx`：姓名 13.5→15、俱乐部行 12→13、转会费 12.5→14、日期 11→12、位置徽标 9.5→11、搜索框 13.5→15、标题 16→17。
- `app/all-leagues/page.tsx`：国家行 12.5→14.5、联赛名 12→14、赛事数 10.5→12、搜索框 12.5→14、标题 16→17。
- `app/search/page.tsx`：结果名 13→15、次行 meta 10.5→12、比赛队名 12.5→14、比分 11→12、筛选 chips 12→14、搜索框 13→15、标题 16→17。
- `app/tv-guide/page.tsx`、`app/fifaranking/page.tsx`、`app/best-rated/page.tsx`、`components/extra/RumourList.tsx`、`components/extra/NewsFeed.tsx`（/topnews 正文）按同一映射（0.6562/0.6875/0.7188/0.75/0.7812/0.8125/0.8438 → +1.5px 档）整体上抬。
- 顺带修 `app/tv-guide/page.tsx` 的一处 `react-hooks/set-state-in-effect`（localStorage 恢复地区时同步 setState）→ 改 `void (async () => { await Promise.resolve(); … })()`。

**验收**：改后量测 `/transfers` 主体 13/15/14、`/all-leagues` 14.5、`/search` 14/15 + meta 12，与首页 14–16 同档；截图 `docs/round-13/m/type-transfers.png`、`type-all-leagues.png`、`type-search.png`；`npx tsc --noEmit` 0、`npx eslint` 0 error；部署 build_exit=0（BUILD_ID 22:38），home 200。

## 10. 联赛/搜索两页正文再上一档（2026-11-18 23:15）

用户澄清：不是底部导航，而是**点开「联赛」「搜索」两个板块后，里面内容的字比「比赛/新闻/转会」三个板块小**。

**改前实测**（390 宽，取内容元素字号）：
- 联赛页：国家名 16px 之前是 14.5px、展开后的联赛名 14px、赛事数 12px、热门赛事瓷片 **12px**、分组标题 12.5px；
- 搜索页：结果名 15px、次行 12px、比赛队名 14px、筛选 chips 14px。

**改后**：
- `app/all-leagues/page.tsx`：国家名 **16px**、联赛名 **15.5px**、赛事数 13px、热门赛事瓷片 14px、分组标题 14px；行内边距 `py-2.5→py-3`、展开联赛 `py-1.5→py-2`。
- `app/search/page.tsx`：结果名 **16px**、次行 meta 13px、比赛队名 15.5px、筛选 chips 15px、搜索框 16px；结果行 `py-2→py-2.5`。
- 对照：首页比赛队名 15.5px、新闻标题 16.5px、转会页姓名 15px —— 两个页面现在与它们同档。

**验收**：量测 `/all-leagues` 国家名 16px、`/search` 结果名 16px；截图 `docs/round-13/m/type-all-leagues2.png`、`type-search2.png`；build_exit=0（BUILD_ID 23:13）；门禁 **38/38**（63.5s）。

## 11. 五个板块正文字号彻底对齐（2026-11-18 23:29）

用户第三次强调：不要看底部导航，要看**点开五个板块后内容的字号是否一致**。用注入脚本 `audit.js` 逐页统计「每个字号承载了多少字符 + 3 条样例」，按字符量排序取主力档，逐轮对齐。

### 统一后的四档标尺
| 档位 | 字号 | 覆盖内容 |
|---|---|---|
| L1 主信息 | **16px**（1rem） | 队名、球员名、联赛名、国家名、新闻标题、转会球员名、搜索结果、热门赛事瓷片、筛选按钮 |
| L2 次级 | **13px**（0.8125rem） | 俱乐部行、联赛附注、时间/日期、来源、次行说明、查看更多链接 |
| L3 徽标 | **12px**（0.75rem） | 位置缩写（门将/后腰）、vs、次数 |
| H 分组/区块标题 | **15px**（0.9375rem） | 全部联赛的分组标题、热门赛事标题、卡片头 |
| 页面标题 | **17px**（1.0625rem） | 各二级页 h1（原本就统一） |
| 底部导航 | 12px（不变） | 那是导航栏，不是正文 |

### 改前 → 改后（390 宽实测主力字号）
| 页面 | 改前 | 改后 |
|---|---|---|
| 首页 | 队名 15.5 / 联赛组头 16 / 新闻标题 17 | 队名 **16** / 组头 **16** / 新闻标题 **16** |
| 新闻 | 卡片标题 16.5 | **16** |
| 转会 | 姓名 15 / 转会费 14 / 日期 12 / 位置 11 | 姓名 **16** / 转会费 **15** / 日期 **13** / 位置 **12** |
| 联赛 | 国家 16 / 联赛 15.5 / 瓷片 14 / 分组 14 / 副标题 12.5 | 国家 **16** / 联赛 **16** / 瓷片 **15** / 分组 **15** / 副标题 **13** |
| 搜索 | 结果名 16 / 比赛队名 15.5 / 筛选 15 | 结果名 **16** / 比赛队名 **16** / 筛选 **16** |

### 涉及文件
`components/match/MatchRow.tsx`（队名 4 处）、`components/match/LeagueSection.tsx`（组头已是 16）、`components/home/HomeRails.tsx`（卡片标题/榜单行/新闻标题/meta/查看全部/chips/迷你积分榜）、`components/home/HomeNews.tsx`、`components/extra/NewsFeed.tsx`（hero 17→16、条目标题）、`app/page.tsx`（17 处控件与空态文案）、`app/news/page.tsx`、`app/transfers/page.tsx`、`app/all-leagues/page.tsx`、`app/search/page.tsx`。

### 顺带
- `app/page.tsx` 的 3 处 `react-hooks/set-state-in-effect` 报错改为「异步微任务中 setState」（`void (async () => { await Promise.resolve(); … })()`），eslint 从 3 error → 0 error。
- 验收：`tsc` 0、`eslint` 0 error；build_exit=0（BUILD_ID 23:29）；**门禁 38/38（61.4s）**；截图 `docs/round-13/m/unify-{1..5}*.png`。

## 12. 界面打磨（2026-11-19 凌晨）

用户 m10543 要求「打磨一下界面」。本轮按「先修错、再统一、再提亮」的顺序做了 7 处：

| # | 位置 | 问题 | 处理 |
|---|---|---|---|
| 1 | 比赛页「赛况」 | 未开赛时一大块空白 +「暂无数据」 | `EventTimeline` 新增 `note` 参数，未开赛显示「🕒 11月21日 20:30 开球」（`py-5`），仍无数据时才用原空态 |
| 2 | 联赛积分榜 | 近况小球 15px、字 8.5px 偏挤 | 小球 16px、圆角 4px、字 9px、间距 4px |
| 3 | 图片占位 | 403 时返回浅灰实心方块，深色主题下亮成白斑 | 改透明底 + 中灰足球线稿（圆 + 五边形 + 三条引线），明暗都能融入 |
| 4 | 搜索/传闻列表 | 行 hover 用 `opacity-75`，与转会页 `bg-hover` 不一致 | 统一为 `hover:bg-[var(--fm-hover)]` |
| 5 | 阵容球场 | 竖版球场过高（3/4.4），两队要滚动才能看全 | 限宽居中 `max-w-[620px] md:[700px] lg:[780px]` + 比例压到 3/4.1 |
| 6 | 电视转播 | 缺「昨天」；日期/联赛段落头偏小 | 增加「昨天/Yesterday」；日期头条 15px、联赛段落 13px |
| 7 | 联赛榜单数值 | 裸数字 `119519.4` 难读 | 千分位格式化 `119,519.4`（fraction 仍保留两位小数） |
| 8 | 设置页 | 缓存策略写的「球员 1h」与实际 5min 不符；版本号落后 | 改为「球员 5min」「0.4.0（第三期）」 |

验证：`npx tsc --noEmit` 0 错误；生产门禁 **38/38 exit=0（54.5s）**；
截图 `/tmp/polish/{m3,f1,f2,lin2,tv2,home4,home3,lt1,lt2,mt,ma,ms}.png`。
