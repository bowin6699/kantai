# Round 35：三页即时骨架 + 冷 TTFB 优化 + 教练历史排序 + 球员页 404

## 一、问题与根因

线上实测：

| 页面 | 冷 TTFB（改前） |
|---|---|
| `/teams/8455/overview`（切尔西） | **5.26s** |
| `/teams/10260/overview`（曼联） | 1.73s（当日摘要已缓存） |
| `/teams/8667`、`/teams/9902`、`/teams/8669`、`/teams/8472` | 4.73–5.39s |
| `/leagues/260`、`/leagues/9173`、`/players/288880` | 0.58–1.12s（本就不慢） |

`ssr-waterfall` 只读审计（生产 15:57–16:22）给出的 5.26s 拆解：

| 环节 | 耗时 |
|---|---|
| TLS/网络 | ~0.15s |
| 冷上游 `data/teams`（493KB，Data Cache MISS） | 1.0–1.6s |
| **「每日摘要」翻译：智谱单项 3s 超时 + B 站兜底** | **3.0–3.5s** |
| ingest + 渲染 + 写 ISR | 0.2–0.3s |

关键结论：

- 元凶是 `components/team/TeamInfoPanels.tsx` 的 `NewsSummary`：服务端组件里
  `await translateParagraphs(...)`，翻译预算 3s（`lib/translate.ts` 的
  `SUMMARY_TIME_BUDGET_MS=3000`），失败再走 B 站兜底，≈3.0–3.4s 全部阻塞首屏。
- 对照证据：同一上游 BFF 冷请求只要 1.0–1.7s；`/api/fm/worldnews` 的 zh 比 en
  慢 3.14–3.46s，与摘要翻译耗时完全吻合。
- `<Suspense>` 已在 teams 页里包了 `NewsSummary`，但该页是 **ISR**：Next 把整页
  渲染完才发首字节（冷 TTFB ≈ TOTAL），fallback 到不了用户，所以 Suspense 无效。
- 三个实体页都缺 `loading.tsx`，点击后旧页面纹丝不动，用户以为没点上。

## 二、改动

### 1. 三份骨架屏（点击即反馈）
- 新增 `app/teams/[id]/loading.tsx`、`app/leagues/[id]/loading.tsx`、`app/players/[id]/loading.tsx`。
- 新增 `components/skeletons/TabBarSkeleton.tsx`（`page` / `player` 两个变体，含 sticky 定位与下划线占位）。
- 结构按真实页面逐段对齐（审计给出几何：teams 页头 76 / leagues 75 / players hero 100、TabsBar 42、1440 内容宽 1328、390 宽 366）：
  - teams：页头徽章/队名/近况条 + 5 个 tab + 左主栏（6 场「接下来的比赛」+ 5 场「近期战绩」裸行）+ 右栏 sticky；
  - leagues：页头图标/赛季胶囊 + tab + **左栏积分榜（表头 + 8 行）+ 3 列球员榜**、**右栏赛程与赛果 14 行**；
  - players：真实三段式（hero + 属性 8 格 / 独立 sticky tab / 内容卡关键数据 4 列 + 近期比赛）。
- 全部复用 `.fm-skeleton` 与冷雾令牌，浅/深色自动适配；1440 与 390 无横向溢出。

### 2. `NewsSummary` 不再阻塞首屏（P0，省 3.0–3.5s）
- 改为同步读 SQLite `news_zh`（`getNewsZh`，<5ms）：命中即中文；未命中先渲染英文并显示「原文」，
  用 `after()` 在响应发出后补译写回缓存（进程内 Set 去重，避免并发请求重复翻译）。
- 只有真正的新摘要才需要补译；`news_zh` 跨部署保留，存量摘要全部即时命中。
- 冷页 5.26s → **1.9s（本地）/ 0.85–1.34s（生产，上游决定）**。

### 3. 实体页进程内 SWR 缓存（`lib/entityData.ts`，新增）
- `fmCached(path)`：进程内 Map 缓存（120 条 / 32MB / 单条 1.5MB，LRU），
  teams 120s、leagues 90s、playerData 180s；命中未过期直接返回；命中已过期先返回旧值
  并 `after()` 单飞刷新；未命中才 `await fm()` 一次。
- 只占 Node 进程内存，**不写 `.next`**，遵守磁盘红线（Round 34 的 2GB 上限）。
- 接入 teams（metadata+page）、leagues（season+默认两分支）、players 三处页面。
- 效果：二次访问 4–20ms（本地 3.9ms；生产 warm 0.15s，含 RTT）。

### 4. 教练历史：同赛季排序 + 现任主帅置顶
- 上游 `overview.coachHistory` 按时间**正序**返回（同赛季也是前任→继任），旧代码只按赛季
  字符串倒序，同赛季内保持上游顺序 → 已下课前任排在现任上面。
- `components/team/TeamInfoPanels.tsx`：先按赛季降序，同赛季按上游数组索引**倒序**（新的在上）；
  再用球队页传入的 `currentCoachId`（`overview.lastLineupStats.coach.id`，兜底取
  `squad.squad` 里 `role.key === "coach"` 的 id）把现任强制置顶（双保险）。
- 「N 季」统计改为去重赛季数（原来按行数算成 21）。
- 期望结果（曼联 10260）：`2026/2027 毛里西奥·波切蒂诺` → `2026/2027 迈克尔·卡里克` →
  `2025/2026 迈克尔·卡里克` → `2025/2026 鲁本·阿莫里姆` …（与 `/teams/10260/squad` 的现任教练一致）。

### 5. 球员页 404 前移（`proxy.ts`，新增；Next 16 已把 middleware 改名 proxy）
- `loading.tsx` 会把骨架先流式刷给浏览器，页内再抛 `notFound()` 时 HTTP 状态已经是 200（软 404）。
- 把「格式层面即可判定非法」的球员 id（非整数、≤0、> 5,000,000）放到 proxy 里在渲染前拦掉，
  返回真正的 404 页面；合法 id 原样放行（不查库，不误伤尚未镜像的新球员）。
- 同时给 teams / leagues / match 三页在 `generateMetadata` 阶段补存在性校验（这三页是 ISR，
  metadata 阶段抛 `notFound()` 能拿到 404），页面内再做一次防 500 的兜底判断。

## 三、实测（改动前后）

### 冷/热 TTFB

| 环境 | 页面 | 改前 | 改后 |
|---|---|---|---|
| 本地 | `/teams/8455/overview` 冷 | 5.343s | **1.893s** |
| 本地 | `/teams/8455/overview` 热 | 4.3ms | **3.9ms** |
| 本地 | `/teams/8667` 冷 | 4.7s* | **0.768s** |
| 本地 | `/teams/9902` 冷 | 4.8s* | **0.920s** |
| 生产 | `/teams/8191` 冷（MISS） | — | **1.336s** |
| 生产 | `/teams/8197` 冷（MISS） | — | **0.864s** |
| 生产 | `/teams/8451` 冷（MISS） | — | **0.882s** |
| 生产 | `/teams/8462` 冷（MISS） | — | **0.848s** |
| 生产 | `/teams/8191` 热 | — | **0.152s** |
| 生产 | 抽样 5 队冷（改前审计） | 4.73–5.39s | 0.85–1.34s |

\* 本地基线来自同批构建的实测；生产改前审计值见第一节。

### 骨架屏

- 三页流式 HTML 中都出现对应标记：`data-p8="team-loading"` / `league-loading` / `player-loading`。
- 截图（`docs/round-35/fix/`）：
  - `skeleton-teams-1440.png`（联赛积分榜点击球队，客户端导航，3G 限速下 2.9s 处捕获）；
  - `skeleton-leagues-1440.png`（直接访问，3G 限速）；
  - `skeleton-players-390.png`（390×844 直接访问，432ms 处捕获）。
- 三张截图均 `scrollWidth - innerWidth = 0`。

### 教练历史（生产 `/teams/10260/overview`）

行序：`2026/2027 毛里西奥·波切蒂诺` → `2026/2027 迈克尔·卡里克` → `2025/2026 迈克尔·卡里克`
→ `2025/2026 鲁本·阿莫里姆` → `2024/2025 鲁本·阿莫里姆` → `鲁乌德·范尼斯特尔罗奥伊`（现任置顶生效）。

### 404

| URL | 改前 | 改后 |
|---|---|---|
| `/players/999999999` | 200（软 404） | **404** |
| `/players/abc` | 200 | **404** |
| `/players/0` | 200 | **404** |
| `/players/-1` | 200 | **404** |
| `/players/1071179/overview` | 200 | 200（不变） |

### 门禁

- 本地 `ACCEPT_BASE=http://127.0.0.1:3101 node scripts/accept.mjs` → **38/38（72.7s）**
- 生产 `ACCEPT_BASE=https://kantai.bwin369.fun node scripts/accept.mjs` → **38/38（64.5s）**

## 四、上线

- 代码 commit：`29bdfbc`
- 生产 `BUILD_ID`：`GGVAVNegoky5Nockuy_Ry`
- 部署：`bash scripts/deploy.sh --local-build`（push 源码 → rsync `.next` → 清 `of_html` → pm2 restart → 校验远端 BUILD_ID）

## 五、已知限制

1. **teams 页是 ISR**：直接访问冷 MISS 时 Next 整页渲染完才发首字节，`loading.tsx` 只对
   **客户端跳转**生效（点击队徽/队名）；直接输入 URL 时没有骨架，但冷 TTFB 已从 5.3s 降到 0.85–1.3s。
2. **首次遇到全新摘要时会先显示英文 + 「原文」标记**，`after()` 补译完成后写回 `news_zh`；
   该队页面的 ISR 重生成或下次访问即为中文。存量摘要（本地 1.5k+ 条）即时中文。
3. 部署会清空 ISR/Data Cache 与进程缓存（`deploy.sh --local-build` + `rm -rf .next/cache`），
   每次发版后首批访问仍是冷 MISS；如需进一步降低，可加「部署后预热热门页面」脚本（本轮未做）。
4. `fmCached` 的 SWR 只救「pm2 未重启 + Data Cache 过期」的场景，不是冷启动解药；
   冷启动解药是第 2 项（去掉首屏翻译阻塞）与上游响应速度。
5. 球员页 404 的 proxy 只拦「不可能存在」的 id；形如 `123456789` 但仍在 5,000,000 以内的
   非法 id 仍走页面校验（软 404）。
