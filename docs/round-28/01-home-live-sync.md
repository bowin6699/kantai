# Round 28 · 首页 LIVE 分钟实时同步

目标：首页「正在进行」比赛的分钟数必须与 `/match/[id]` 详情页一致（此前会滞后几分钟到二三十分钟）。

## 一、四层链路：原始缓存时长与滞后根因

| 层 | 原始配置（改前） | 滞后贡献 | 根因 |
| --- | --- | --- | --- |
| Nginx `of_html` | `location /` 开 `proxy_cache of_html`，`proxy_cache_valid 200 45s`，`proxy_cache_key` 只含 host+uri，且 `proxy_ignore_headers Cache-Control`；首页 `/` 与所有子页共用 | 最多 45s 的整页 HTML 缓存，且**无视上游 Cache-Control** | 首页 HTML 含 SSR 时的比分/分钟；45s 内多次请求全吃旧页；`proxy_ignore_headers` 让 Next 的 `no-store` 失效 |
| Next.js | `app/page.tsx` `revalidate = 30` + `fm(..., { revalidate: 30 })`；BFF 响应 `Cache-Control: public, s-maxage=30, stale-while-revalidate=120` | 30s ISR + 最长 120s stale 窗口（Nginx 场景实际是 `x-nextjs-cache: STALE`） | ISR 按页缓存，列表与详情各自 30s/20s 节奏不同，天然错位 |
| 服务端数据层 | `matchesDateRevalidate`：今天 30s、昨天 60s、更早 1800s；SQLite 无 LIVE 感知；BFF `fetchCoalesced` 仅合并「同时 in-flight」，无微缓存 | 今天档 30s 尚可；但**「昨天」桶被当成历史**（3600s/21600s） | FotMob 的 `date` 是 **UTC 日历日**：北京时间凌晨的 LIVE 比赛落在「昨天」桶里，被按历史长缓存冻结 |
| 客户端 | 有 `initialData` 就 `return`（水合不校正）；轮询条件 `if (!hasLive || !isToday) return; setInterval(load, 30s)`；无 `visibilitychange`/`pageshow` | **最长可达数十分钟** | ①水合后不校正，SSR/缓存里的分钟直接展示；②SSR 快照那一刻**若没有 LIVE，`hasLive=false` 则轮询永不启动**，后续开赛的比赛完全不刷新；③从详情页后退（bfcache）恢复整页旧 DOM；④后台标签页仍轮询、切回不立即刷新 |
| 附：Next Data Cache | 服务器 `.next/cache` 从未清理（`deploy.sh --local-build` rsync 排除 cache） | 可达 6h | 旧 6h TTL 条目跨部署存活，列表把已完赛比赛冻结在「HT 3-1」，而详情/上游已是「FT 6-1」 |

结论：用户看到的「差 20–40 分钟」= 客户端轮询从未启动/后退恢复旧 DOM 为主因，叠加 45s 整页缓存、30s ISR 与「昨天」桶长缓存。

## 二、改动

- **服务端分级 TTL**（`lib/matchTtl.ts`）
  - 今天：有 LIVE 20s / 无 LIVE 30s（DB `status='live'` 近 12h 检测，30s 结果缓存）；
  - 昨天（UTC 桶）：结束后 24h 内 **120s**，超过 24h 才 6h（修复凌晨 LIVE 被冻结）；
  - 2–7 天 6h、更早 24h；明天 15min、更远 30min。
  - `matchesDateCacheControl()` 同步：今天 `no-store`；昨天 24h 内 `s-maxage=120`；更早按档。
- **今日赛程 Singleflight**（新增 `lib/matchesSingleflight.ts`，BFF 接入）
  - 进程内 in-flight Promise 合并 + **25s 微缓存**（单槽 ≤2MB）；
  - 与令牌桶串联：N 个并发只消耗 1 个上游令牌；
  - 响应头 `X-Upstream-Fetch: 0|1`、`X-Micro-Age`；`/api/health/upstream` 暴露 `upstreamFetches/sharedHits/microHits`。
- **缓存头修正**：今日赛程 `Cache-Control: no-store`；历史/未来分级 `s-maxage`；首页 SSR `revalidate=20`。
- **Nginx**：新增 `location = /`（`proxy_cache off` + `proxy_hide_header Cache-Control` + `add_header Cache-Control "no-store, must-revalidate, max-age=0"` + `X-Page-Cache: BYPASS`）；`location /` 的 `proxy_cache_valid 200 45s` → **15s**；配置已备份 `.bak-*`，`nginx -t` 通过后 reload。
- **客户端无感同步**（`components/home/HomeClient.tsx`）
  - 仅「今天」激活；水合完成立即静默校正一次；
  - 前台可见 30s 轮询，`visibilitychange` 隐藏即暂停；
  - `visibilitychange` 回前台 / `pageshow`（bfcache 后退）带 **≥8s 节流**立即刷新；
  - `cache: "no-store"` + 请求序号防乱序；15s 超时；失败静默保留旧数据；
  - 静默更新只改数据，不重挂列表（`filterKey` 去掉 listSig），不动筛选/滚动/展开；跨零点自动跟随「今天」。
- **口径统一**（新增 `lib/matchState.ts`）：`cleanLiveClock` / `liveClockLabel` 统一清洗不可见字符与撇号，首页行（`MatchRow`）、比赛页头（`MatchHeaderCard`）、联赛页赛程行（`LeaguePanels`）全部走同一函数。

## 三、验证数据（生产 `https://onefootball.bwin369.fun`）

产物：commit `cb95895`（代码 `e13912a` + `a1f4037` + `ef414d7`），`BUILD_ID=Oq10dYysJLUV4zxE7XSm5`。

### 1) Singleflight（今日赛程 API）
- 本地 10 并发：`x-upstream-fetch` = 1 次 `1`、9 次 `0`；health `upstreamFetches=2 sharedHits=0 microHits=19`；25s 后再次出网 1 次。
- 生产 10 并发：全部 `0`（命中微缓存）；顺序请求间隔 5s：`X-Micro-Age` 16953ms → 21964ms → 0；约 25s 后 `X-Upstream-Fetch: 1`（新周期只打上游 1 次）。

### 2) 客户端同步（Electron 1440×900，生产）
- `tLoad=859ms`；**886ms 即发出水合校正请求**（`data-home-poll-count` 0→1，`data-home-sync-at` 更新）；
- 轮询节奏：30730ms（→2）、`pageshow` 后 39752ms（→3）、`visibilitychange` 回前台后 51263ms（→4）；
- 全程 `骨架屏元素 0`（仅初始 s0=11 的占位），`scrollY=600` 保持；
- 筛选保持：点「直播」→「共 0 场 · 全部 78 场」，33s 后文案不变、poll 继续、无闪烁、`scrollY=500` 保持；
- 切到「昨天」后 35s 内轮询请求 **0**（非今日零无效请求）。

### 3) LIVE 列表 vs 详情对账
API 层（同一时刻，`date=20261125` 15 场 LIVE 中抽 5 场；列表 `status.liveTime.short` vs `matchDetails.header.status.liveTime.short`，均经 cleanLiveClock）：

| 比赛 | 列表 | 详情 | 比分 |
| --- | --- | --- | --- |
| 6505592 NK Bravo vs Odranci | 9' | 9' | 1-0 / 1-0 |
| 5862756 Resovia vs Swit Skolwin | 37' | 37' | 0-0 / 0-0 |
| 5885332 Sevilla Atletico vs Recreativo Huelva | 8' | 9' | 0-0 / 0-0（相隔约 1 分钟的自然跳秒） |
| 6054381 Kuwait SC vs Al-Wahda | 48' | 48' | 0-0 / 0-0 |
| 6054598 Al-Jazira vs Gol Gohar | HT | HT | 1-0 / 1-0 |

渲染层（Electron 真实点击「昨天」页签 → 读 `.fm-row-in[data-live-min]` → 打开对应详情页读头部时钟）：

| 比赛 | 首页行 | 详情页头部 |
| --- | --- | --- |
| `/match/6505592` | 9' | 9' |
| `/match/5862756` | 37' | 37' |

截图：`docs/round-28/fix/prod-home-live-list.png`、`prod-match-live-detail.png`（`render-compare.json` 为原始数据）。

### 4) 门禁
- 本地 **38/38**（61.9s）；生产 **38/38**（61.5s，最终 BUILD_ID）。

## 四、两个新发现（已修）

1. **UTC 日期桶**：北京时间 00:30–01:30 的 LIVE 比赛全部落在 `date=<UTC 昨天>`（`20261125` 131 行 / 15 场 LIVE），而 `20261126` 为 78 行 / 0 场 LIVE。故此刻「今天」页签天然无 LIVE，对账改在「昨天」页签执行；「昨天」桶的 6h 长缓存已收紧为 120s。
2. **服务器 Next Data Cache 跨部署残留**：`.next/cache` 被 rsync 排除且从不清理 → 旧 6h 条目让列表冻在「HT 3-1」而详情是「FT 6-1」。已清空并在 `scripts/deploy.sh --local-build` 中加 `rm -rf .next/cache`（commit `ef414d7`）。

## 五、已知限制

- 「昨天/明天」等非今日页签不轮询（按需求「零无效请求」），其分钟数以进入该页签时的抓取为准（TTL 120s）。
- Safari/bfcache：`pageshow` 已覆盖；若浏览器整页重载则走正常水合校正。
- 北京凌晨的 LIVE 需要切到「昨天」页签查看（FotMob 数据按 UTC 日历日分组，属上游语义）。
