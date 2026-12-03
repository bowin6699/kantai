# Round 37.5 · 直播闭环加固（G1–G6）

> 基线：`BUILD_ID=nxWLWoAG9R5fKywAyztDY`（HEAD `266d4a3`，Round 37 上线版）
> 本轮：代码 `833a5e5`，构建 `BUILD_ID=Qz9C05xKYhDEGtRbEwoac`
> 范围：只修 Round 37 深度复查列出的 P0/P1 六项（G1–G6）；`/teams`、`/leagues`、Nginx（除 Round 37 已加的 `/match/` 块）、`app/layout.tsx`、`app/globals.css`、`app/page.tsx`、SQLite 表结构、HLS/iOS、ShotMap、TG 桥、防爬虫均未改动。

## 1. 六项修复

| 编号 | 问题（Round 37 复查结论） | 修法 | 关键文件 |
| --- | --- | --- | --- |
| G1 | 停留在直播页时，`MatchLiveSync` 只按 25s 排下一次，**不刷新页面**；比分/分钟/进球/红牌/ShotMap 会冻结到完场 | 服务端生成稳定状态指纹（status/started/finished/双方比分/分钟文案）传入；轮询若指纹变化 → `router.refresh()` 并更新 `fingerprintRef` | `lib/matchLiveSyncPure.ts`、`components/match/MatchLiveSync.tsx`、`app/match/[matchId]/[[...tab]]/page.tsx` |
| G2 | `fmCached` 两层缓存无硬过期上限：直播场次冷置 20 分钟后首访 SSR 仍吐 20 分钟前快照 | `fmCached` 新增 `staleMaxMs` 三段式：`≤ttl` 命中；`ttl~staleMax` 先吐旧值 + 单飞后台刷新；`>staleMax` 同步 await 单飞回源（失败降级旧值）。直播/开球窗口 `ttlMs≤20s` 时传 `staleMaxMs=60_000`；FT 不传（保持 6h 秒开） | `lib/entityData.ts`、match page |
| G3 | 刷新后若 props 未变，effect 不重跑 → 没有定时器，链路永久停在旧快照 | 不再依赖 props 变化的 effect 重跑：`runIdRef` + `AbortController` 隔离每次 effect-run，`finally` 中独立 `scheduleNext()`；只有卸载或终态才停表 | `components/match/MatchLiveSync.tsx` |
| G4 | `kickoffIso` 缺失时 `Math.max(5000, NaN)=NaN` → `setTimeout(NaN)=0` → 0ms 无限请求循环 | `computeNextPollDelayMs()` 纯函数；`Number.isFinite` 校验，非法回落 25000ms；`setTimeout` 前再硬夹断（`<5000 → 25000`，上限 2147483647） | `lib/matchLiveSyncPure.ts` |
| G5 | 开球前 15 分钟窗口内实际 5s 轮询（设计 25s），每用户 15 分钟约 180 次请求 | 分段：距开球 >15min 不发请求（只排唤醒）；开球前 15min 内 25s；开球后 2min 内未开始 5s；其余未开始/进行中 25s；终态停表 | `lib/matchLiveSyncPure.ts` |
| G6 | TTL 150 分钟悬崖：开球后 -149min=30s、-150min=1800s；推迟开球 >2.5h 时最长约 30 分钟不更新；HT 被归一成 OTHER 后落 30s | `lib/matchTtlPure.ts`：HT/HalfTime/暂停等统一归 LIVE，**LIVE/HT 无论距开球多久恒 20s**；已过开球仍 NOT_STARTED 在 240min 内一律 20s，240–720min 平滑 300s，>720min 600s；FT 6h、未来档与 ±15min 窗口不变 | `lib/matchTtlPure.ts` |

## 2. 单测

| 脚本 | 覆盖 | 结果 |
| --- | --- | --- |
| `scripts/test-match-ttl.mjs` | 状态归一化（LIVE/HT/AET/PEN/CAN/PP/AW/NOT_STARTED/UNKNOWN）、各档 TTL、开球窗口 ±15min、240min 平滑、内存 TTL | **pass=28 fail=0**（32 assert） |
| `scripts/test-live-sync.mjs` | 指纹格式与变化、间隔分段（>15min 唤醒 / 25s / 5s 迟到重试）、NaN 与边界夹断 | **pass=27 fail=0**（58 assert） |
| `scripts/test-fm-cached.mjs` | `decideCacheMode` 边界（`age===ttl` → fresh、`age===staleMax` → swr、严格大于才 blocking）、staleMax 缺省不阻塞、blocking 失败降级、单飞去重 | **pass=11 fail=0** |

运行方式：`node --experimental-strip-types scripts/test-*.mjs`（`test-fm-cached.mjs` 自带 `next/server` 桩，不需要 next 运行时）。

## 3. 对抗式 Review（只读子 Agent）与修复

| 编号 | Review 结论 | 处理 |
| --- | --- | --- |
| P1 | 开球前 15 分钟窗口被无条件 `setLate(true)`，会误显示「已到开球时间，正在获取现场数据」提示条 | 已修：仅当 `Number.isFinite(kickoffMs) && Date.now() >= kickoffMs` 才置 late |
| P2 | 共享 ref 跨 effect-run 不隔离，切换 matchId 且有在飞请求时旧链可能抢走新链定时器 | 已修：`runIdRef` 校验 + `AbortController` 取消 |
| P2 | 纯函数中「未到开球前 15min → null」先于 IN_PLAY 判定，若 kickoff 时间异常偏未来会让进行中比赛直接停表 | 已修：IN_PLAY/started 判定前移 |
| P2 | 状态归一化漏真实上游取值 `PP / Can / Ab / AW` | 已修：`AW→FT`、`Can/Ab/ABANDONED→CANCELLED`、`PP→CANCELLED`；完整单词 `Postponed` 保持 OTHER 走 240min 平滑回落 |
| P3 | 无 kickoff 的未开赛场次仍会 25s 轮询；blocking 刷新绕过 BFF 令牌桶 | 记录，不在本轮范围 |

## 4. 构建、门禁与部署

- `npx tsc --noEmit` 0 错；eslint 改动文件 0 error。
- 构建：`rm -rf .next && NODE_OPTIONS=--max-old-space-size=3000 ./node_modules/.bin/next build` → `BUILD_EXIT=0`，`BUILD_ID=Qz9C05xKYhDEGtRbEwoac`（构建表 `/match/[matchId]/[[...tab]]` 与 `/` 均为 `ƒ` 动态渲染）。
- 本地 3101：`ACCEPT_BASE=http://127.0.0.1:3101 node scripts/accept.mjs` → **38/38（81.0s）**。
- 提交 `833a5e5` → `bash scripts/deploy.sh --local-build`（push 源码 → rsync `.next` → 清 `of_html` → pm2 restart，远端 BUILD_ID 一致、home=200）。
- 生产：`ACCEPT_BASE=https://kantai.bwin369.fun node scripts/accept.mjs` → **38/38（88.9s）**。

## 5. 生产验收

### 5.1 响应头（nginx `/match/` 旁路生效）

| URL | cache-control | x-page-cache | x-nextjs-cache |
| --- | --- | --- | --- |
| `/` | `no-store, must-revalidate, max-age=0` | `BYPASS` | 无（force-dynamic） |
| `/match/1000022856` | 同上 | `BYPASS` | 无 |
| `/match/1000022855/lineups` | 同上 | `BYPASS` | 无 |

### 5.2 直播页 DOM 推进（≥180s 窗口，Chrome 158 + puppeteer-core）

`GET /match/1000022856`（Liga MX 1/4 决赛 Cruz Azul vs León），每 15s 采样一次 DOM 与 BFF API：

| 时间(s) | DOM 分钟 | DOM 比分 | API 分钟 | 轮询次数 | RSC 刷新 |
| --- | --- | --- | --- | --- | --- |
| 0 | 35' | 0-1 | 35' | 0 | 0 |
| 40 | 35' | 0-1 | 36' | 2 | 12 |
| 88 | 36' | 0-1 | 37' | 3 | 18 |
| 136 | 37' | 0-1 | 38' | 6 | 24 |
| 168 | 38' | 0-1 | 39' | 7 | 30 |
| 184 | 39' | 0-1 | 39' | 8 | 36 |

- DOM 从 35' 推进到 39'，**与 API 差 ≤1 分钟**；每 25s 一次轮询（8 次/200s），无 console error。
- 指纹变化即触发 `router.refresh()`（RSC 请求随分钟变化递增），比分不变时不会多余刷新。

### 5.3 其它路径

| 场景 | 结果 |
| --- | --- |
| FT `/match/1000022855` | 客户端 `matchDetails` 请求 **0**（0 定时器）；导航 TTFB 120ms / total 1437ms；reload TTFB 136ms / total 171ms；FT 6h 缓存命中，秒开 |
| 冷置 65s 后首访直播页 | API 24'、DOM 26'（DOM 不旧于 API，`staleMaxMs` 未吐旧快照） |
| 未来场次（距开球 >15min） | 25s 内 0 请求、无「等待开赛」提示条 |
| 切后台再回前台 | `pageshow` / `visibilitychange` 触发一次立即补刷（请求数 +1），之后恢复 25s 节奏 |
| BFF vs 上游分钟 | 20s 采样 4 次：BFF `26'/27'/28'/28'` vs 上游 `27'/28'/28'/28'`，滞后 ≤1 分钟（Data Cache 20s + 单飞微缓存所致） |

## 6. 已知边界

1. **完赛页 17s 网络等待**：reload 的 `waitUntil: networkidle2` 里 17s 属跨境链路传输（资源多），服务端 TTFB 136ms 正常，非本轮回归。
2. **开球前 25s / 开球后未开始 5s** 两个分支在生产只能由单测覆盖——验收时段全球仅 1 场 LIVE、无 200 分钟内即将开球且未开始的场次。
3. 无 kickoff 的未开赛场次仍按 25s 轮询（P3，未在本轮改）。
4. `fmCached` 的 blocking 回源绕过 BFF 令牌桶（P3，命中概率低，未改）。
5. teams/leagues 页的稳态滞后（G7/G8）与 BFF 无超时（G10）等 Round 37 复查发现的 P1/P2 项，用户本轮明确只修 G1–G6，未动。
