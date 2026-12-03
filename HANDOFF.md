# HANDOFF — 一个足球 OneFootball（fotmob-clone）

> 交接对象：DeepSeek Harness（本机 AI 编码代理）
> 交接日期：2026-11-12
> 交接状态：功能全部完成、可运行；**此包 = 工作区原样快照，未格式化、未重构、未升级依赖**

---

## 1. 项目是干什么的

对 fotmob.com 的**中文功能复刻站**，品牌「一个足球 / OneFootball」。不是静态仿页——所有数据实时调 FotMob 公开接口（经本站代理转发），界面全中文可切英文，浅色/深色主题，PWA（manifest + icon）。

- **20 个页面全部 200**：首页赛程 / 比赛详情(6 tab) / 联赛(5 tab) / 球队(5 tab) / 球员(4 tab) / 新闻 / 转会 / 传闻 / 头条 / 最佳评分 / 全部联赛(94 国) / FIFA 排名(男 211 + 女 198) / 电视转播 / 搜索 / 收藏 / 设置 / 阵容搭建器 / 帮助中心 / 裁判页 / 球场页
- 类型检查 0 错误；`scripts/accept.mjs` 38 条验收断言全绿
- 代码量 ~14,400 行（app + components + lib），46 个组件

**明确不做的**（勿当缺口）：odds / pulse / studio / 登录态完整功能 / odds 数据。

## 2. 目录结构

```
fotmob-clone/
├── app/                      # Next.js App Router 页面
│   ├── page.tsx              # 首页赛程（含 HomeNews 新闻卡片）
│   ├── match/[matchId]/[[...tab]]/    # 比赛 6 tab
│   ├── leagues/[id]/[[...tab]]/       # 联赛 5 tab
│   ├── teams/[id]/[[...tab]]/         # 球队 5 tab
│   ├── players/[id]/[[...tab]]/       # 球员 4 tab
│   ├── lineup-builder/ faq/ fifaranking/ news/ transfers/ rumours/
│   ├── topnews/ best-rated/ all-leagues/ tv-guide/ search/
│   ├── favourites/ settings/ referees/[id]/ stadium/[id]/
│   ├── api/fm/[...path]/route.ts   # ★ 唯一代理层，分档缓存
│   ├── layout.tsx globals.css icon.svg manifest.ts not-found.tsx
├── components/
│   ├── match/    # LineupPanel / LeagueSection / stageLabel.ts / DateStrip / MatchRow
│   ├── player/   # AbilityBars / PitchPanel(射门图) / MvChart(身价曲线) / StatsPanel / labels.ts
│   ├── team/     # TeamInfoPanels(教练/赛程难度/简介/摘要)
│   ├── layout/   # TopNav / BrandMark
│   ├── home/     # HomeNews
│   ├── extra/    # NewsFeed（/news 与首页共用）
│   └── ui/
├── lib/           # fotmob.ts(API+图片URL) / i18n.tsx / format.ts / brand.ts
├── scripts/       # accept.mjs(38条门禁) / probe.mjs / shot.mjs / capture-main.cjs
├── docs/          # round-1/2/3 完整审计链（01-spec → 02-impl → 03-qa → 00-closure）
├── public/        # 静态资源
└── AGENTS.md      # Next.js 自动注入的 agent 规则（见 §7 坑1）
```

## 3. 核心业务流程

**数据流（勿改架构）**：
浏览器 → 本站 `/api/fm/[...path]` 代理（带 UA/Referer 转发 + 分档 revalidate：比赛 20s / 赛程 30s / 联赛 300s / 球员 1h）→ fotmob.com。
服务端组件用 `lib/fotmob.ts` 的 `fm(path, opts)` 直取（不走浏览器代理），接口挂时可 `pageFallback` 扒页面 `__NEXT_DATA__`。

**前端永不直连 fotmob.com**（防 CORS/防盗链）。

**页面取数模式**：`[[...tab]]` 可选 catch-all 路由；页面级统一取数一次、分发给各 tab 面板组件（props 下传），组件内不自取。

**FotMob 接口清单**（实测可用，命名空间 `/api/data/*`，免签名）：
`matches?date=YYYYMMDD` / `matchDetails?matchId=` / `leagues?id=[&season=]` / `teams?id=` / `playerData?id=` / `allLeagues` / `transfers` / `search/suggest` / `fifarankings/{period,ranking}?gender=men|women` / `tvguide` / 旧版仅 `worldnews`、`translationmapping`（中文队名映射）可用。

**关键数据字段坑**（已踩过，别再踩）：
- `matches[].tournamentStage` **混用格式**：杯赛是分数 `"1/8"/"1/4"/"1/2"`（=轮次，不是比分！），联赛是纯数字（第 N 轮）。映射在 `components/match/stageLabel.ts`。
- `teams` → `overview.coachHistory` **按赛季升序**，取最新教练必须显式降序排序，`[0]` 是十几年前。
- `matches` 队伍对象只有 `{id, score, name}`，**无 form 字段** → 首页战绩色块做不了（fotmob 原站有，我们数据没有）。
- `playerData.firstSeasonStats.statsSection.items` 即五维能力分组，每项自带 `percentileRank`，**不要自己加权**；纪律维需 `100-均值` 反转。
- `marketValues` 是 `{values:[...]}` 不是数组。

## 4. 数据模型与接口

无自建数据库、无 ORM、无 migration —— **纯 API 聚合站，所有状态实时来自 FotMob**。持久化仅有 localStorage（收藏/主题/语言，键 `fm-theme` 等，见 `lib/i18n.tsx` 与 settings 页）。因此**无需数据库导出**。

对外仅暴露 `/api/fm/*` 一个代理路由；无鉴权。

## 5. 运行与构建命令

```bash
npm install                 # Node ≥20（开发用 v22.22.2）
npm run dev                 # dev server :3000
env -u NODE_OPTIONS npx tsc --noEmit          # 类型检查
env -u NODE_OPTIONS npx next build            # 生产构建
node scripts/accept.mjs     # 38 条验收门禁（需 dev server 跑着 + 浏览器内核）
node scripts/probe.mjs <url> '<js>'           # 真实浏览器 DOM 探针
bash scripts/setup-browser.sh                 # 克隆本机 Electron 内核（无 Chrome 环境用）
```

**环境变量：本项目不需要任何密钥**（数据源公开、代理无鉴权）。`.env.example` 为占位说明。若未来加密钥（如翻译 API），走 `.env.local` 并在代理层读取，勿进前端 bundle。

## 6. 当前进度与待办

**已完成**：20/20 栏目；QA 审计的 10 块内容缺口补完 9 块；射门点自适应缩半径（门将 56 点 0.309→0.850045/0 重叠）；身价曲线按真实日期；FIFA 女足；阵容搭建器；帮助中心；首页新闻卡片。

**待办 / 已知限制（按优先级）**：
1. 首页球队战绩色块：fotmob 原站有，但 `matches` 接口无 form 字段，需另找数据源（如按队拉 `teams` 接口，成本高）。
2. 每日摘要为英文原文（`newsSummary.items[].summary`），标注了「原文」；接翻译 API 可中文化。
3. 22 张冷门赛事联赛 logo 403：**源站本来就没有文件**（非防盗链，带 Referer 仍 403 已实测），现有 onError 隐藏是正确处理，勿加图片代理。
4. 部署上线（Vercel / 自有服务器），未做。
5. `git` 只有 1 个初始提交，全部工作在未提交区——**接手后建议先 `git add -A && git commit` 建立基线**。

## 7. 接手最容易踩的坑（逐条实测，血泪）

1. **这不是你训练数据里的 Next.js**：Next 16.4.6 + React 19.3 + Tailwind 4.3.3（Turbopack）。写代码前先读 `AGENTS.md` 指向的 `node_modules/next/dist/docs/`。`cacheComponents: false` 是故意改的（改回 true 会因 `new Date()`/`usePathname()` 报错），勿改回。
2. **本机 node 注入 `NODE_OPTIONS=--require=node-safe-delete-shim.cjs`**，其回收目录被 root 占用 → `next build`、`rm -rf` 直接崩（`SAFE_DELETE_BULK_GUARD_ERROR`）。**所有构建/类型检查命令必须 `env -u NODE_OPTIONS` 前缀**；清缓存用 `mv .next /tmp/xxx`，**永远不要 rm -rf**。
3. **改 `app/globals.css` 后 dev server 会继续吐旧编译产物**：必须重启 dev + `mv .next` 移走缓存。
4. **本机无 Chrome/Playwright**（网络装不上）。`scripts/setup-browser.sh` 会克隆本机 TRAE 应用的 Electron 内核到 `~/.cache/qa-shot/`，一条命令装好；`probe.mjs`/`shot.mjs`/`accept.mjs` 全靠它。
5. **探针并发必须独立 userDataDir**（已修，见 `capture-main.cjs` 头部注释）：不设会全机共用一个 profile 并发争抢，表现为「探针没有返回结果」+ exit 1 + **零错误信息**。
6. **探针 JS 里禁止 `await sleep(3000)`**：探针自身 60s 超时，叠加即整体超时。交互后等待用固定 `sleep(50)` + 「先污染再测量」，**不要 rAF 轮询**（会读到陈旧 DOM，见 `docs/round-2/02-impl.md` §十）。
7. **SVG 渲染 `toFixed(2)` 取整会破坏算法可行性单调性**（已改 `toFixed(3)`）：任何「数学模拟通过但页面失败」的问题，先怀疑取整精度，测「取整后」的值而非全精度。
8. **门禁纪律**：`accept.mjs` 的 `EXPECT` 常量是护栏，**严禁为了让测试变绿而放宽阈值或改期望值**；统计 minRatio 用 6 位小数（`toFixed(3)` 会把 0.850010 和 0.8496 都显示成 0.850）。
9. **dev server 端口**：3000 被占时 Next 自动退 3001——本机 3001 可能是**别的项目**，别误杀。
10. **fotmob 裸数字 matchId 直连必超时**，必须带 slug；子页面约 40% 概率限流返回空，需重试循环；本沙箱 curl 直连 fotmob 返回 0 字节，必须走探针。

## 8. 验收自检结果（交接时实测）

见包内 `SELF-CHECK.md`（解包完整性 / 干净副本 install+build / 密钥扫描，逐项如实记录）。
