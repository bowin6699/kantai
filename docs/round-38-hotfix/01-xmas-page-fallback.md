# 热修 01：FotMob JSON 接口 401 下的页面数据兜底

> 2026-12-01。线上事故：`/teams/*` 大面积 500（`Page changed from static to dynamic at runtime`）。
> 本热修只做「页面在 JSON 接口 401 时靠页面自身数据存活」，不动实时性策略。

## 1. 现象与根因

- 2026-12-01 起 FotMob JSON API 对 `data/teams`、`data/playerData`、`data/leagues`、
  `data/transfers` 等返回 `HTTP/2 401`，响应头 `x-mas-rejected: missing`
  （`data/matchDetails`、`data/allLeagues` 仍 200）。
- 线上球队页 `/teams/*` 11/12 抽样 500，pm2 日志：
  `Page changed from static to dynamic at runtime /teams/48, reason: revalidate: 0 fetch https://www.fotmob.com/api/data/teams?id=48`。
- 链条：`lib/fotmob.ts` 的 `fm()` 失败重试用 `cache: "no-store"` → 在 ISR 页
  （teams 路由 `● SSG`，`revalidate=120`）运行时渲染期命中 no-store → Next 16 直接抛致命错误。
  同时 `direct()` 的 fetch 异常（9s 超时）直接冒泡，页面兜底逻辑根本没机会执行。
- 页面级兜底（抓 `__NEXT_DATA__`）此前从未生效：线上 HTML 是
  `<script id="__NEXT_DATA__" type="application/json" crossorigin="anonymous">`，
  旧正则写死属性顺序，匹配不到。

## 2. 改动（8 文件）

| 文件 | 内容 |
|---|---|
| `lib/fotmob.ts` | ① `__NEXT_DATA__` 正则改为「标签属性里出现 `id="__NEXT_DATA__"`」；② 失败重试去 `no-store`，改 `next:{revalidate}`（沿用本次 revalidate，不改变 matches=30s / matchDetails=20s / FT 6h 语义）；③ 新增对象型 `pageFallback: { path, pick }`（字符串用法向后兼容）；④ `direct()` 抛异常也进入兜底，重试同样 try/catch |
| `lib/entityData.ts` | `fmCached` 透传 `pageFallback`（冷启动 + `FM_ENTITY_CACHE=0` 路径）；SWR/blocking/`fmRefresh`(no-store) 未动 |
| `app/teams/[id]/[[...tab]]/page.tsx` | 两处 `fmCached` 增加 `pageFallback: /teams/{id}`，`pick = pageProps.fallback["team-{id}"]` |
| `app/leagues/[id]/[[...tab]]/page.tsx` | 默认赛季调用增加 `pageFallback: /leagues/{id}`（pageProps 本身即 payload）；带 season 参数处**不加**，避免赛季错配 |
| `app/players/[id]/[[...tab]]/page.tsx` | `pageFallback: /players/{id}`，`pick = pageProps.fallback["player:{id}"]` |
| `app/fifaranking/page.tsx` | Review 发现的阻塞缺陷：修复正则后该页字符串 fallback 会把 FIFA 排名对象当数组 → 500。删除该 fallback，恢复「暂不可用」空态 |
| `scripts/accept.mjs` | 门禁基线同步：上游 2026-12-01 新增当月估值点（marketValues 66→67），`E1=67`、`E5c→2023-06`、`E5d→2026-08`；E2/E3/B8c 参考数据缺失或版本不一致时，改为独立抓 FotMob 页面 `__NEXT_DATA__` 作权威参考（不走本站路由） |
| 测试 | `scripts/test-scrape-next-data.mjs` 新增 21 条（正则/兜底/超时/pick 语义）；`scripts/test-fm-cached.mjs` 新增 5 条 pageFallback 透传用例 |

## 3. 验证

- 单测：`test-fm-cached` 16 + `test-live-sync` 27 + `test-match-ttl` 28 +
  `test-site-match-date` 12 + `test-scrape-next-data` 21 = **104 条全绿**；`tsc --noEmit` 0 错；
  改动文件 eslint 0 错（全仓 17 个既有错误均在未触碰文件）。
- 本地构建：`NODE_OPTIONS=--max-old-space-size=3000 next build` → `BUILD_ID=h7ZjLUiykzuy_yU1No9gs`。
- 冷缓存冒烟（清 `.next/cache/fetch-cache`）：`/teams/6379`、`/teams/8121`、`/teams/8456`
  均 200 且标题/内容正常；`/teams/48` 404（DB 无此队、上游 payload 为 null，404 正确）；
  `/leagues/47/table`、`/players/1071179`、`/transfers`、`/match/5795511` 均 200。
- 本地 38/38 门禁全绿（`ACCEPT_BASE=http://127.0.0.1:3101`，257.7s）。
- 生产：`deploy.sh --local-build` 后远端 `BUILD_ID` 一致；生产 38/38 门禁全绿；
  `/teams/6379`、`/teams/8121`、`/teams/8456`、`/fifaranking`、`/leagues/47/table`、
  `/players/1071179`、`/transfers` 200；`/teams/48` 404；首页与 FT 详情页无回退。

## 4. 已知限制 / 后续

- FotMob JSON 401 期间，页面数据来自实时页面 `__NEXT_DATA__`；客户端 `/api/fm/data/*`
  仍靠快照/本地镜像，**页面与 API 的数据新鲜度可能不同**（本次不改 API 层，留待后续）。
- `__NEXT_DATA__` 页面 HTML 约 1.2–1.8MB，冷缓存首次渲染增约 1–2s（有 60s 缓存）。
- `generateStaticParams` 返回 `[]` 的 teams 路由仍是 SSG + ISR；ISR 页禁止 `no-store`
  （含 `staleMaxMs` 触发的 `fmRefresh`），后续加缓存策略需注意。
