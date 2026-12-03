# Round 34 · 跨零点 LIVE / 完赛状态滞后修复

## 1. 现象（用户 m21786）
- 北京时间 01:42，28 日晚开球、刚在凌晨结束的场次（曼联、考文垂等）：**详情页已是 FT，首页仍停留在未结束**。
- 同时首页正在进行的比赛分钟数出现 **3–6 分钟跳变滞后**。

## 2. 逐层排查：真实滞后层在哪
FotMob 的 `data/matches?date=` 参数是 **UTC 日历日**桶。北京凌晨（UTC 前一天 16:00–24:00）刚结束/仍在踢的场次属于 **UTC「昨天」桶**，而首页「今天」视图只直连今天桶 + 合并昨天桶里 `started && !finished` 的场次。

| 层 | 今天桶（修改前） | 昨天桶（修改前，**真凶**） |
| --- | --- | --- |
| Nginx 页面/接口 | `/` 页面 `no-store` + BYPASS；`/api/` 不缓存 | 同左（不受影响） |
| Next `fetch`（Data Cache） | 走进程内 singleflight + 25s 微缓存 | **普通 `fetchCoalesced`，`revalidate=120`** |
| 服务端 `lib/matchTtl.ts` | 有 LIVE 20s / 无 LIVE 30s | **日结束后 24h 内 120s** |
| BFF 响应头 | `no-store` | **`public, s-maxage=120`**（浏览器/代理可再缓存 2 分钟） |
| 客户端 `HomeClient` | 今天视图 30s 静默轮询 + 水合校正 + 前后台刷新 | **昨天视图完全不轮询** |

叠加结果：详情页 live TTL 20s，首页列表最坏 = 120s（服务端）+ 120s（浏览器）+ 30s（客户端）→ 观感 3–6 分钟滞后；跨零点时详情已 FT、首页仍是「未结束」。

## 3. 修法（commit `51913d7`）
1. `lib/matchTtl.ts`
   - `MATCHES_TODAY_REVALIDATE` 30s → **25s**；新增 `MATCHES_HOT_PAST_REVALIDATE = 20s`。
   - `diff === 1`（UTC 昨天）分支：删除 24h/6h 分级，统一返回 **20s**；`matchesDateCacheControl` 对昨天桶返回 **`no-store`**。
   - 新增 `isYesterdayDate()`（`cnDateKey(-1)`）与 `isHotScheduleDate()`（今天或昨天）。
2. `app/api/fm/[...path]/route.ts`
   - 新增 `isHotSchedule = isSchedule && isHotScheduleDate(scheduleDate)`；**peek 微缓存 / singleflight / `X-Upstream-Fetch` / `X-Micro-Age` 全部改走热桶**（覆盖今天 + 昨天）。
   - 今天桶继续带 `X-Live-Merged` / `X-Live-Merge-Source`；其它日期零合并头（行为不变）。
3. `components/home/HomeClient.tsx`
   - 新增 `isYesterdayView()` / `shouldPollView()`：昨天视图只要仍有「已开球未结束」场次，同样 **30s 静默轮询 + 回前台补刷**，全部 FT 后自动停止。
4. `app/match/[matchId]/[[...tab]]/page.tsx` + `lib/matchesSingleflight.ts`
   - 新增 `invalidateHotScheduleMicro(5s 去重)`：详情页确认 `finished` 后主动失效热桶微缓存，让首页下一次轮询立刻看到 FT（而不是等 25s 自然过期）。
5. `scripts/accept.mjs`
   - 上游数据自然漂移的基线更新（均用原始 payload 核对）：`expandL1 10→11`（Ligue 1 场次）、`keeperShots 58→60`（`firstSeasonStats.keeperShotmap`）、`bars 41→42`（`statsSection` 叶子统计）、`heatCells 186→192`（上游热区恢复下发，493 点 → 12×16 网格）。

## 4. 生产实测（https://kantai.bwin369.fun）
### 4.1 响应头（热桶不再有长缓存）
```
GET /api/fm/data/matches?date=20261128 → cache-control: no-store, x-upstream-fetch: 1, x-micro-age: 0
GET /api/fm/data/matches?date=20261129 → cache-control: no-store, x-live-merged: 0, x-live-merge-source: micro
```
连续 40s 采样：`x-upstream-fetch` 呈 `1 → 0（micro-age 5.2s/10.4s/15.5s/20.7s）→ 1` 循环 → **上游数据新鲜度 ≤ 25s**。

### 4.2 LIVE 分钟实时递增（连续 2 次间隔 35s，今天桶 5 场全部推进）
| matchId | 第 1 次 | 35s 后 | 推进 |
| --- | --- | --- | --- |
| 5803677 Kawasaki 1-0 Gamba | 53' | 55' | ✅ |
| 5803679 Machida 1-0 Tokyo Verdy | 13' | 15' | ✅ |
| 5803681 Nagoya 1-0 Avispa | 56' | 57' | ✅ |
| 5836399 Iwaki 3-0 Sapporo | 56' | 57' | ✅ |
| 5987286 Ryūkyū 1-0 Renofa | 56' | 58' | ✅ |

列表 vs 详情同一场分钟差：0–2 分钟（列表 25s 微缓存 + 详情 20s TTL 的正常粒度差，不再有 3–6 分钟冻结）。

### 4.3 跨零点已完赛场次不再滞留（昨天桶 UTC 2026-11-28）
- `total 571 / started 525 / started&&!finished **0**`。
- 最近 10 小时内开球的 16 场全部 `finished: true`。
- 抽 2 场列表 vs 详情逐项一致：
  - `6665009 FC Cincinnati 1-0 Nashville SC`：列表 finished ✅ / 详情 finished ✅ / 比分 1-0 = 1-0
  - `1000022399 Nacional Potosí 5-0 Oriente Petrolero`：列表 finished ✅ / 详情 finished ✅ / 比分 5-0 = 5-0

### 4.4 客户端轮询与门禁
- 首页（点「直播」筛选）：`data-home-poll-count` 1 → 2，`data-home-sync-at` 间隔 **29.9s**（30s 轮询生效）；筛选条件保持（`共 5 场 · 全部 367 场`）。
- 本地门禁 **38/38（63.4s）**；生产门禁 **38/38（67.4s）**；部署 `BUILD_ID=eHw5QV7qSHuE6Fbi0mfPY`（裸库检出 `51913d7`，远端一致）。

## 5. 已知限制
- 昨天视图**没有**未完成场次时不会轮询（按设计，避免非热日期无谓请求）；只有在「昨天桶仍有 started && !finished」或跨零点窗口内才开启 30s 轮询。
- 列表与详情的分钟数仍可能差 1–2 分钟：列表 25s 微缓存、详情 20s TTL，属数据新鲜度的正常粒度，不等于 3–6 分钟冻结。
- 本次未改 Round 30 的 FT 详情秒开缓存、Round 32 的跨零点合并与爬虫拦截规则，均已在生产复验无回归（38/38）。
