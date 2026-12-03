# Round 30：已结束比赛点击卡顿（5–6s 无响应）根治

## 1. 背景与根因（Round 29 只读诊断结论）

| 层 | 现象 |
| --- | --- |
| 点击热区 | 20/20 点位一次跳转，无死区、无覆盖层（排除） |
| SSR 首字节 | 6106294 RSC TTFB **6304ms**、5165414 **4962ms**；无阻塞时冷 SSR 仅 0.26–0.74s |
| 等待反馈 | 详情页无 `loading.tsx`，点击后 1.5/2.8/5.0s 三帧截图 MD5 完全相同 |
| 真凶 | `HighlightSection`（server component）在详情页 SSG/SSR 路径上 `await getMatchHighlights()`，其内部 hoofoot 列表抓取在缓存过期/未命中时同步执行，**6s 超时**（4 个并发冷页 TTFB 全部 6.257–6.268s = 同一单飞超时；7 分钟内存 TTL 过期后周期性复发） |
| 放大器 | RSC 导航 URL 带随机 `?_rsc=`，nginx 页面缓存几乎全 MISS；FT 详情 fetch TTL 仅 1800s，冷门页更易走冷路径 |

## 2. 方案 B：Hoofoot SSR 改为「纯读缓存 + 后台静默刷新」

改动文件：

| 文件 | 行数 | 说明 |
| --- | --- | --- |
| `lib/sources/hoofoot.ts` | +189/−29 | 新增 `lookupHighlightsCache()`（同步只读：内存 → SQLite，毫秒返回）与 `refreshMatchHighlights()`（后台刷新，按 matchId 单飞、永不 throw）；缓存常量/负缓存语义保持不变 |
| `components/match/HighlightSection.tsx` | +51/−33 | 由 `async` 改为**同步组件**，渲染路径无 `await`/`fetch`；`fresh` 直接渲染、`stale` 先渲染旧卡并后台刷新、`miss` 返回 `null` 并后台补数据、`skipped` 直接 null |
| `lib/matchTtl.ts` | +11/−2 | 仅 FT 分支 1800s → **21600s（6h）**；`cancelled` 仍 1800s（保留改期修正能力）；LIVE 20s 与未开赛 30/60/600/1800s 完全不变 |

数据流：

```
渲染：HighlightSection（同步）→ lookupHighlightsCache（内存/SQLite，~2.8ms）
        ├─ fresh  → 立即 SSR <HighlightCard>（props/结构不变）
        ├─ stale  → 先渲染旧值 + after() 后台刷新
        └─ miss   → return null + after() 后台补数据
后台：after(() => refreshMatchHighlights(query))
        → getListEntries()（沿用 7min 列表缓存 / ≥20s 外网间隔 / 6s 超时）
        → findMatch（匹配逻辑未改）→ 写回 SQLite + 内存
```

关键证据：`HighlightSection.tsx` 全文件无 `await`/`fetch`；hoofoot 模块内 `getListEntries()` 的两个调用点分别是后台刷新（`refreshMatchHighlights`）与 `/api/highlights` 同步路由。`/api/highlights/stream`、Cloudflare Worker、`HighlightPlayer`/`HighlightCard`、`lib/db.ts` 表结构均未改。

## 3. 方案 A：详情页 loading 骨架

新增 `app/match/[matchId]/loading.tsx`（211 行，Server Component）：

- 结构逐段复刻真实详情页：面包屑 → 对阵卡（队徽/队名/比分列/转播胶囊）→ TabsBar（6 个真实 tab 占位）→ 主栏 3 张卡（事件流 / 数据对比条 / 关于比赛）→ 页脚；
- 全部使用 `--fm-card`/`--fm-line`/`.fm-skeleton` 令牌与 shimmer 动画（`prefers-reduced-motion` 下自动停）；
- 零硬编码颜色、无新增依赖、未改 `globals.css`；
- 尺寸对齐实测（1440）：卡片 x/w `49/1328` = 真实，对阵卡高 `218` = 真实，TabsBar 高 `42`、起始 y `292` = 真实；390：卡片 `13/349`、对阵列高一致，`scrollWidth 375 ≤ 390` 无横向溢出。

## 4. 上线与实测

- commit `d356c6b`；本地干净构建 `BUILD_ID=eIRnB6vPeQe6025MiJb-a`；`bash scripts/deploy.sh --local-build` 上线。
- 门禁：本地 **38/38（63.7s）**、生产 **38/38（61.7s）**。

### 4.1 服务端首字节（生产，随机 `?_rsc=` 绕过页面缓存）

| 场次 | 改前 RSC TTFB | 改后（服务端 loopback） | 改后（公网客户端） |
| --- | --- | --- | --- |
| 6106294 Club Brugge–Liverpool | 6304ms | 0.31–0.75s（首渲染） | 0.14–0.25s（命中） |
| 6106310 Lille–Bayern | 阻塞级 | 0.75s | 0.14–0.24s |
| 6106235 PSG–Roma | — | 0.31s | 0.15–0.36s |
| 6050014 Gamba Osaka–Port | 阻塞级 | 0.36s | 0.14–0.25s |
| 6139107 / 6139076 U17 冷门 | 阻塞级 | 0.31–0.56s | 0.29s |

### 4.2 点击 → 内容出现（Electron 1440×900，生产）

| matchId | cold 改前 | cold 改后 | warm 改后 |
| --- | --- | --- | --- |
| 6106294 | 6370ms | **577ms** | 455ms |
| 6106421 | 465ms | **469ms** | 456ms |
| 6106310 | 阻塞 | **327ms** | 457ms |
| 5796361 | 609ms | **528ms** | 450ms |
| 6050014 | 阻塞 | **337ms** | 457ms |

- 视口内已被 Next 预取的比赛行：点击 → 内容 **126–169ms**，不闪骨架（直接出内容）。
- 慢速网络（Chrome CDP：400ms RTT / 400kbps）下：骨架 **1249ms** 出现（等 RSC 首字节），内容 2251ms 出现；骨架在等待期间持续显示，无白屏、无假死。
- 骨架截图：`docs/round-30/fix/prod-skeleton-1440.png`、`p8-skel-light-390.png`、`p8-skel-dark-1440.png`。

### 4.3 集锦 SSR 与站内播放无回归

- 后台刷新已落库：`match_highlights` 新增/更新 `6106294`（303B）、`6106421`、`6106235`、`6106310` 等行（`after()` 在响应后执行）。
- 生产 SSR 检查：`/match/6106421`、`/match/6106294`、`/match/6106235` 均含 `data-hl-stage`（集锦卡片照常服务端渲染）；`/match/6106421` DOM：`[data-hl-stage]` ✓、`[data-hl-state="idle"]`、`[data-hl-play]` ✓ → 点击播放链路未改。
- 无集锦的完场（6106310 等）：`return null`，不渲染空模块、不占位，与改前外观一致。

## 5. 已知限制

1. `loading.tsx` 在「导航提交（RSC 首字节到达）」时渲染，而非点击后 0ms；真机上受跨境 RTT 影响约 0.3–1.3s。视口内已被预取的行本身 126–169ms 即可跳转，无需骨架。若要「点击后 <100ms 必出反馈」，需再加行级 pending 态（Next 16 `useLinkStatus`），可作后续小项。
2. FT 详情 fetch TTL 6h，但路由级 `revalidate = 30` 保留（用于感知 NS→LIVE→FT 状态流转），HTML 再生成时命中 6h fetch 缓存，上游成本接近 0。
3. 负缓存仍 6h：集锦迟到发布最多 6h 后出现。
4. `after()` 在自托管 `next start` 下受支持；pm2 `instances:1` 下单飞有效，多实例部署会各自抓取（仍受每进程 ≥20s 间隔约束）。
