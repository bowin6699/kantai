# Round 40 · FotMob x-mas 签名恢复 + 降级链止血 + 详情 UI 兜底

- 日期：2026-12-02
- 基线：Round 39 `889ee9f`（线上 `BUILD_ID=ltzZQ4iu68bOGfhQEZyI7`）
- 范围：A 复刻上游 x-mas 签名（含自愈/开关）+ B 降级链止血（快照时效 / 401 计失败 / 首页兜底）+ C 详情页 HTML 兜底与 `LocalMatch` 时间戳修复 + D 杯赛左栏空态
- 未动红线：`app/layout.tsx`、`app/globals.css`、Nginx、SQLite 表结构、种子脚本、HLS/iOS 播放、ShotMap、Round 38/39 全部特性；未新增预热 cron；`.env.local` 未提交

## 1. 事故与根因（Round 40 只读排查结论）

2026-12-01 白天起，FotMob 对 `/api/data/*`（`matches`、`matchDetails`、`teams`、`playerData`、`leagues`…）新增 `x-mas` 签名门禁：无签名一律 `401` + 响应头 `x-mas-rejected: missing`。由此引发的线上症状与根因：

| 症状 | 根因 |
| --- | --- |
| 首页「正在进行 0 场」、比分冻结 | BFF 回退到 7 天有效的旧快照（`data/matches?date=` 命中 13:59 开球前快照，全部 `NS/0-0`）；快照命中先于 ESPN 实时源 |
| 比赛详情 502 / 软 404 | `data/matchDetails` 无快照、无 ESPN 分支、无本地镜像；渲染期 401 使 `fmCached` 失败，页面 catch 后 `localMatchExists()` 为假 → `notFound()` |
| 健康检查显示上游正常 | `route.ts` 中 401 落进 `else` 被记成 `recordOk("fotmob")`，熔断与 `/api/health/sources` 永远看不到故障 |
| `/leagues/151/overview`（土耳其杯）左栏空白 | 上游 `table:null`、`playoff:null`，页面左栏仅 `tables.all.length > 0` 时渲染 → 杯赛整格缺失（UI 缺口，非取数问题） |
| 「本地镜像」页日期显示 `6/15` / `11/16` | `LocalMatch.tsx` 把毫秒级 `updated_at` 再次 `×1000` |

### 1.1 `x-mas` 协议（从 FotMob 前端 bundle 逆向并实测）

```text
signature = md5(JSON.stringify({ url, code, foo, buildTime }) + salt).toUpperCase()
x-mas     = base64(JSON.stringify({ body: { url, code, foo, buildTime }, signature }))
```

- 常量来源：`https://static.fotmob.com/_next/static/chunks/_app-*.js`（`foo`、`buildTime`、`salt` 三段正则提取）——本轮抓取时 `foo=production:209cc7cf6914ff1861d761c688b4e41373288c51`、`buildTime=1796135052330`、`salt=78857cb2…247e`
- `code` 为毫秒时间戳；上游 401 时 `x-mas-rejected` 可能为 `missing` / `code-expired` / `bad-signature` / `build-too-old`
- `pub.fotmob.com`（热区）使用独立头 `fotmob-client = md5(UTCyyyymmdd + "nnarbfotmob").toUpperCase()`
- 实测（本机 + 生产服务器 IP 均 200）：带签名后 `matches` 200（live=11）、`matchDetails` 200、`teams` 200、`leagues` 200、`playerData` 200、`pub heatmap` 200

## 2. 实现（4 部分）

### 2.1 A · `lib/fotmobXmas.ts`（新增，签名器与自愈）

| 导出 | 语义 |
| --- | --- |
| `DEFAULT_XMAS_CONSTANTS` | 冷启动内置常量（本轮已验证值），零出网 |
| `parseXmasConstants(bundle)` | 从 `_app-*.js` 文本提取 `foo/buildTime/salt/version`，失败返回 null |
| `xmasToken(url, constants, code)` / `fotmobClientToken(date)` | 生成头值；纯 JS md5 + base64（客户端安全，无 `node:crypto`） |
| `signedHeaders(url)` | 按 host 返回 `{ x-mas }` 或 `{ fotmob-client }`，非法 URL / `FM_XMAS=0` 返回 `{}` 且不抛 |
| `fetchWithXmas(url, init)` | 注入签名后 fetch；401 且 `code-expired` 用响应 `date` 头校正时间偏移重试 1 次；`bad-signature`/`build-too-old` 触发常量刷新（懒、单飞、30s 节流）后重试 1 次；其余透传 |
| `resetXmasCache()` / `getXmasState()` | 测试与运维观测用 |

接入点：`lib/fotmob.ts`（`direct()`、失败重试分支、`fmRefresh()`）、`app/api/fm/[...path]/route.ts`（`upstream()`）、`lib/sources/heatmap.ts`（`signedHeaders()` 注入 www 端点）。

**关键实现细节（审查发现的阻塞点，已修复）**：Next 16 的 Data Cache key 由 `generateCacheKey(url, init)` 计算，`init.headers` 全量参与哈希（`node_modules/next/dist/server/lib/incremental-cache/index.js` 的 `cacheString`）。`x-mas` 的 `code` 是毫秒时间戳 → 每个请求 key 不同 → Data Cache 永不命中，且每次 miss 都会在 `.next/cache/fetch-cache/` 新写一个无过期文件（无界增长）。因此 `fetchWithXmas` 改为走 Next 的**原始 fetch**（`globalThis.fetch._nextOriginalFetch`，Next 在 patch-fetch 时挂在 patched fetch 上）：签名请求不参与 Data Cache，也**不会**像 `cache:"no-store"` 那样在 ISR 页里触发 static→dynamic 500（Round 38 事故根因）；缓存职责仍由 route 的 25s 单飞微缓存、`lib/entityData` 的 `fmCached`/SWR、页面 ISR 与磁盘快照承担。另：提取阶段的网络请求与调用方 9s signal 取并集（`AbortSignal.any`），避免「首页 9s + bundle 9s」串行超预算。

### 2.2 B · 降级链止血

- `lib/fmSnapshot.ts`：新增 `TODAY_SNAPSHOT_MAX_AGE_MS = 120_000`；`readSnapshot(key, { maxAgeMs })` 只给「今天 `data/matches`」视图传 120s 门槛，过期视作无快照 → 继续走 ESPN 实时源；历史日期/其它 key 仍 7 天。
- `app/api/fm/[...path]/route.ts`：`CoalescedResult` 增加 `xmasRejected`；401 改为 `recordFail("fotmob", "HTTP 401 (x-mas-rejected: …)")`，403/429 行为不变，404/5xx 语义不变。
- `app/page.tsx`：SSR 取 `data/matches` 失败时改读同 key ≤120s 快照兜底（客户端 30s 轮询仍会静默覆盖），不再直接空首屏。

### 2.3 C · 详情页 HTML 兜底 + 时间戳

- `app/match/[matchId]/[[...tab]]/page.tsx` 的 `loadMatchDetail`：

```ts
pageFallback: { path: `/match/${matchId}?cb=1`, pick: (pp) => pp }
```

FotMob 比赛页 HTML 的 `__NEXT_DATA__.pageProps` 与 `data/matchDetails` 返回体逐键同构（仅多 `fetchingLeagueData/ssr/canonicalUrl/appFallback` 4 个键，实测 6050017 的 `general`/`header`/`content`/`matchFacts`/`teams` 完全一致），仅在 JSON 非 2xx 时触发；未引入 `no-store`，FT 6h 秒开与 LIVE 20s + `staleMaxMs=60s` 语义不变。
- `lib/localMatchTime.ts`（新增）+ `components/match/LocalMatch.tsx`：`formatLocalMirrorUpdatedAt()` 自动识别秒/毫秒（>1e12 视为毫秒），`Asia/Shanghai` 时区格式化，异常值回退「未知」。

### 2.4 D · 杯赛左栏空态

`app/leagues/[id]/[[...tab]]/page.tsx`：`tables.all.length === 0 && !hasBracket` 时渲染「赛事概览」空态卡片（淘汰制杯赛、暂无积分榜、引导查看右侧赛程），配色只用既有 CSS 变量，`min-w-0`/`break-words` 保证 390×844 零横向溢出；有积分榜或有淘汰赛树的赛事行为不变。

## 3. 单测与静态检查

| 检查 | 结果 |
| --- | --- |
| `scripts/test-xmas.mjs`（新增） | 32 用例 / 296 断言全绿（离线，md5/base64 与 node:crypto 交叉验证、签名解析、自愈节流、FM_XMAS=0、单飞、原始 fetch 绕开 Data Cache 与回退） |
| `scripts/test-fm-snapshot.mjs`（新增） | 12/12 全绿（120s 门槛、7 天默认、秒/毫秒格式化） |
| 既有单测 78 条 + Round 39 87 条 | 全绿（fm-cached 16 / live-sync 27 / match-ttl 28 / site-match-date 12 / scrape 21 / tg-swipe 87） |
| `npx tsc --noEmit` | 0 错 |
| 改动文件 eslint | 0 error（1 个既有未使用 `fm` warning） |
| dev 模拟 401（`FM_XMAS=0`）实测 | `/match/6831645` 200 且渲染「塞尔维亚 4-2 中国」；`/match/5795511` 200 完整 FT 页；`/leagues/151/overview` 200 出现杯赛空态；首页 200 快照兜底 |

## 4. 部署与验收

- 构建：`NODE_OPTIONS=--max-old-space-size=3000 npx next build` → 本地 `BUILD_ID=HIuLaPsGT_0Crw0im3G8b`
- 本地 38/38 门禁：**_38/38 PASS_（`ACCEPT_BASE=http://127.0.0.1:3101 QA_SHOT_ENGINE=/tmp/qa-engine/qa-engine node scripts/accept.mjs`，耗时 311.6s）**
- 部署：`DEPLOY_KEY=<user-home>/.ssh/<ssh-key> DEPLOY_HOST=root@<prod-server-ip> bash scripts/deploy.sh --local-build` → 远端 `BUILD_ID` 一致
- 生产 38/38 门禁：**38/38 PASS（284.6s）**（`ACCEPT_BASE=https://kantai.bwin369.fun QA_SHOT_ENGINE=/tmp/qa-engine/qa-engine node scripts/accept.mjs`）
- 生产实测：首页 `/` 200，正文「今日共 127 场 / 覆盖 48 项联赛」并出现「正在进行」与 LIVE 徽标；`/api/fm/data/matches?date=20261202` 响应头 `x-data-source: fotmob`、`x-upstream-fetch: 1`（签名直连生效），共 127 场、live=3（如 USA (W) 0-0 Jamaica (W) HT、Real Potosí 0-1 Universitario de Vinto 100'）；`/match/6831645`（塞尔维亚U17 vs 中国U17）、`/match/6050017`（浦项钢铁 vs 上海海港）、`/match/6561765`（阿里奥·伊斯拉姆沙赫 vs 尼罗耶扎米尼）均 200 且标题/数据完整、无「本地镜像」横幅；`/leagues/151/overview` 200 且出现「淘汰制杯赛，暂无联赛积分榜」「查看全部赛程」；`/api/health/sources` 中 fotmob `fails:0 / trips:0 / lastOkAt 2026-12-02T02:26:56Z`（401 不再被记为 OK）；FT 秒开抽检 `/match/5795511`：生产服务器 loopback 渲染 TTFB 0.029–0.037s、nginx 页缓存 0.0002s，Chrome 实测 nav TTFB 142ms、加载后 2s 内仅路由预取与一次性 `/api/predict`、`/api/odds` 请求、无 matchDetails 轮询/定时器（本机 curl 的 1.4–2.3s 由办公网 DNS 解析 1.19–1.68s 主导，非服务端）。
- commit：`6d497d5`（实现 + 文档初版）

## 5. 已知限制与回滚

1. 上游若变更 `_app-*.js` 结构导致正则失配：签名自愈失败后保留旧常量并告警一次，`FM_XMAS=0` 可一键退回无签名模式（此时依赖 B 的降级链兜底）。
2. HTML 兜底依赖 FotMob 页面结构稳定；若改版则 matchDetails 重新回落 502/镜像链。
3. `?cb=1` 只稳定 CDN 缓存键（HTML 侧 60s 可缓存），不追求秒级最新；LIVE 比分仍以签名 JSON（20s）为主。
4. 首页「今天」快照兜底阈值 120s：极端情况下首屏可能比实时慢 ≤2 分钟，客户端轮询会覆盖。
5. 签名请求依赖 Next 内部属性 `_nextOriginalFetch` 绕开 Data Cache：若未来 Next 版本移除该属性，会回退到 patched fetch（功能不变，但 x-mas 时间戳会再次污染 fetch-cache key）。升级 Next 时需回归检查 `.next/cache/fetch-cache` 的条目增速与 `x-mas` 缓存命中情况；必要时用 `FM_XMAS=0` 临时退回无签名模式（依赖 B 降级链兜底）。
6. 回滚：`git revert <round40-commit> && DEPLOY_KEY=<user-home>/.ssh/<ssh-key> DEPLOY_HOST=root@<prod-server-ip> bash scripts/deploy.sh --local-build`。
