# Round 37：首页 / 详情页 ISR 旧快照滞后 + 刚开球「未开赛」根治

> 依据 Round 36 三路只读排查（task-65/66/67）确认的文件行号与线上实测，逐项落地修复。
> 全程未触碰 HLS 播放、ShotMap、完赛秒开缓存、品牌/头卡、TG 桥接、防爬虫与缓存清理规则。

## 1. 根因（排查结论摘要）

| # | 现象 | 根因层 | 证据 |
|---|------|--------|------|
| A1 | 首页 LIVE 分钟比详情页慢 7–10 分钟 | **Next Full Route Cache（ISR）stale-serve** | `app/page.tsx:21` `revalidate = 20` 只是后台重建节奏；过期后请求立即返回旧 HTML（`x-nextjs-cache: STALE`），重建仅在请求到来时触发。事故样本：21:03:13 生成的首页（Valencia 2'），21:13:06 的请求间隔 593s → 原样返回 2'；同秒详情页 MISS 现场渲染为 9'。 |
| A2 | 低流量时段放大 | 请求间隔分布 | 11-28 18:20→11-29 21:39 共 188 次 `GET /`：中位 14s、p90 1884s、最长 **7628s（2h07m）**，47% >20s。 |
| B1 | 刚开球点进详情页显示「未开赛」 | 同一 ISR 语义 + 数据层长 TTL + 无客户端补刷 + nginx 第二层 | `app/match/…/page.tsx:44` `revalidate=30`；`matchDetails` 走 Next Data Cache（未开赛 60/600/1800s）；页面 0 处 `router.refresh`/轮询；nginx `proxy_cache_valid 200 15s`。实测 `/match/5795528` STALE 页 76' vs 上游 90'。 |
| B2 | 直播 TTL 分支失效 | 大小写 bug | `lib/matchTtl.ts:95` 判 `t.status === "live"`，而 `lib/matchIngest.ts:192` 写入 `"LIVE"` → 直播 20s 分支永不命中（实际 30s）；`hasRecentLiveMatches()` 的 SQL 同样小写。 |
| B3 | 上游挂起时页面永久旧 | 无 fetch 超时 | `lib/fotmob.ts` 的 `direct()/fm()/fmRefresh()` 均无 `signal`。 |
| — | 客户端轮询健康（排除项） | — | 停留首页 120s 轮询 1→6；38'→HT 上游 21:48:41.257 → DOM 21:48:41.569（+0.35s）；无 chunk 404。 |

## 2. 修复清单

### 2.1 `lib/matchTtlPure.ts`（新增，纯函数可单测）
- `normalizeMatchStatus()`：`LIVE/FT/CANCELLED/NS/OTHER` 归一化，兼容 `live`、`AET/PEN/InPlay/NotStarted` 等写法。
- `matchDetailsRevalidateFor(status, kickoffMs, now)`：
  - **LIVE → 20s**；FT → 6h；CANCELLED → 30min；无开球时间 → 120s；
  - **开球前后 15 分钟（含「已过开球但仍未 started」）→ 20s**（原 60s/30s）；
  - 开赛前 15–30min → 60s；30min–3h → 600s；>3h → 1800s；状态异常且已过开球 → 30s / 1800s。
- `matchDetailsTtlMs()`：进程内 SWR 的毫秒 TTL（5s 下限）。

### 2.2 `lib/matchTtl.ts`
- 委托纯函数（修复大小写 bug）；`lookups` 微缓存改为**动态 TTL**（20s 档只缓存 ≤20s，不再被 30s 查询缓存拖住）。
- `hasRecentLiveMatches()` SQL 改 `UPPER(status) = 'LIVE'`。
- 新增导出 `matchDetailsTtlMs(matchId)`。

### 2.3 `app/page.tsx`：首页退出 Full Route Cache
- 删除 `export const revalidate = 20` → `export const dynamic = "force-dynamic"`。
- 数据层不变：`matchesSingleflight`（20/25s 进程内微缓存 + singleflight + 跨零点合并）继续兜住上游额度。
- 效果：冷开首页第一眼滞后从「距上次请求间隔」降到 **≤25s**；`.next/server/route-cache` 不再被首页反复写入。

### 2.4 `app/match/[matchId]/[[...tab]]/page.tsx`：详情页改动态 + 进程内 SWR
- `export const revalidate = 30` → `export const dynamic = "force-dynamic"`，移除 `generateStaticParams`。
- 两处取数（`generateMetadata` / 页面体）统一走 `loadMatchDetail()`：
  `fmCached('data/matchDetails?matchId=', { revalidate: matchDetailsRevalidate(id) ?? 20, ttlMs: matchDetailsTtlMs(id) })`
  - **FT：6h 内存缓存**（Round 30 秒开红线）；
  - **LIVE / 开球窗口：20s 内存缓存 + 20s Next Data Cache**；
  - 其它：按分级 TTL。
- 页头后插入 `<MatchLiveSync />`（仅未完赛时生效）。

### 2.5 `components/match/MatchLiveSync.tsx`（新增，客户端）
- 仅「未完赛」时调度：开球前 15 分钟起静默轮询 BFF（25s；已过开球仍未 started 时 5s 重试、最多 2 分钟，随后降为 25s）。
- 发现 `started/finished` 变化 → `router.refresh()`；回前台/`pageshow` ≥8s 节流立即补刷。
- 已过开球仍未开赛时显示轻提示「比赛已到开球时间，正在等待比分数据…」（`data-match-live-sync="waiting-kickoff"`）。
- **FT 场次零轮询**（effect 直接 return）。

### 2.6 `lib/fotmob.ts`：9s 硬超时
- `direct()/fm() 的 no-store 重试/fmRefresh()/scrapeNextData()` 全部加 `AbortSignal.timeout(9000)`；超时等同网络失败，走既有降级逻辑。

### 2.7 Nginx（服务器侧，`kantai.bwin369.fun.conf`）
新增 `location ^~ /match/`（位于 443 server，`location /` 之前）：
```nginx
location ^~ /match/ {
    limit_req zone=of_ip burst=60 nodelay;
    limit_req zone=of_bot burst=5 nodelay;
    if ($of_bot_deep) { return 403; }
    proxy_cache off;
    proxy_pass http://127.0.0.1:3100;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 120s;
    proxy_hide_header Cache-Control;
    add_header Cache-Control "no-store, must-revalidate, max-age=0" always;
    add_header X-Page-Cache "BYPASS" always;
}
```
备份：`/root/nginx-backup/20261130-match-bypass/`；`nginx -t` 通过后 reload。未触碰 `location = /` BYPASS、防爬虫 403、限流、SSL、`ds.bwin369.fun`。

## 3. 验收

### 3.1 单元测试（`scripts/test-match-ttl.mjs`）
```
SUMMARY  pass=20 fail=0 total=20
```
覆盖：`LIVE/live/InPlay` 归一化、FT 6h、CANCELLED 30min、无记录 120s、开球窗口 ±15min = 20s、窗口外 60/600/1800、已过开球状态异常 30/1800、内存 TTL 20s/6h/下限。

### 3.2 构建与门禁
| 项 | 结果 |
|---|---|
| `tsc --noEmit` / eslint | 0 错 / 0 error |
| 干净构建 | `BUILD_ID=nxWLGoAG9R5fKywAyztDY` |
| 本地门禁 | **38/38**（60.2s） |
| 生产门禁 | **38/38**（69.1s） |
| 部署 | commit `cae5120`，`deploy.sh --local-build` 成功，远端 BUILD_ID 一致 |

### 3.3 受控间隔测试（生产，间隔 95s）
| 对象 | 结果 |
|---|---|
| 间隔前 API | 1000022855 = 22'，1000024766 = 93' |
| 间隔 95s 后 | `/match/1000022855` 页面 **22'** = 详情 API **22'**（差 0） |
| 详情页 vs 详情 API | `/match/1000024766` 页面 95' = `matchDetails` 95'（差 0；此前「页面落后列表 API」已消除） |
| 首页 hero「正在进行 N 场」 | 3 轮同时刻对比：hero=2 / API=2，完全一致 |
| 响应头 | `/`、`/match/*` 均 `x-page-cache: BYPASS` + `cache-control: no-store`，无 `x-nextjs-cache: STALE` |

### 3.4 浏览器 E2E（Chrome 158，生产）
| 场景 | 客户端 `matchDetails` 请求 | 结论 |
|---|---|---|
| FT `/match/5795528` | **0** | 零轮询；页面 190KB 正常，无 console error |
| LIVE `/match/1000022855` | 3 次（间隔 25.0s / 25.0s） | 分钟 22'→24' 推进 |
| 开球前 90min 场次 | **0** | 未到窗口不轮询 |
| 首页 `/` | 0 | 无 console error |

### 3.5 性能（首页 force-dynamic）
| 位置 | TTFB |
|---|---|
| 服务器 loopback `/` | 27ms / 31ms / 77ms |
| 公网 `/` TTFB | 0.198–0.283s（跨境，含 TLS） |
| 服务器 loopback `/`（改前 ISR HIT） | —（本次为 SSR 现场渲染，同量级） |
| FT 详情页 `/match/5795528` | TTFB 0.246s / total 0.32s；二次 total 0.283s |

### 3.6 关键接口 TTL 复核
- 直播：`/api/fm/data/matchDetails?matchId=1000022855` → `cache-control: public, s-maxage=20`
- 完赛：`/api/fm/data/matchDetails?matchId=5795528` → `cache-control: public, s-maxage=21600`

## 4. 改动文件
- 新增：`lib/matchTtlPure.ts`、`components/match/MatchLiveSync.tsx`、`scripts/test-match-ttl.mjs`、`docs/round-37/01-isr-stale-fix.md`
- 修改：`lib/matchTtl.ts`、`lib/fotmob.ts`、`lib/entityData.ts`（`fmCached` 支持 `ttlMs`）、`app/page.tsx`、`app/match/[matchId]/[[...tab]]/page.tsx`
- 服务器：`/www/server/panel/vhost/nginx/kantai.bwin369.fun.conf`（新增 `location ^~ /match/`）

## 5. 已知限制 / 后续
- **详情页首访**（内存缓存为空，例如发版/重启后）仍需一次上游 `matchDetails`：本地约 0.8s，公网跨境 1–3s；用户点击后由 `loading.tsx` 骨架先到（TTFB 8–120ms），不再「点了没反应」。
- 首页 SSR 每次请求一次 BFF 调用；BFF 命中 20/25s 微缓存（loopback 27–77ms）。若未来并发上量，可再评估「Static Shell + 客户端取数」方案。
- `MatchLiveSync` 的「等待开赛数据」提示只在「已过 `utcTime` 且服务端仍 `started:false`」时出现；上游开球时间临时改动时可能短暂出现，随下次轮询自动消失。
- 子代理并发纪律遵守：本轮未开子代理（改动集中在主 Agent 收口文件，且 5 项修复互相关联，逐项手改更可控）。
