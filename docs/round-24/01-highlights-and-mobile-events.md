# Round 24：比赛集锦（hoofoot）与手机端换人区块对齐

日期：2026-11-25 · 代码 commit `883eec8` · 构建 `BUILD_ID=Zw3Q8kKUgw3C32lKOID8L`

## 一、hoofoot 探察结论（实测）

| 问题 | 结论 |
| --- | --- |
| 列表页结构 | `https://hoofoot.net/full-matches/` 服务端渲染 1,306,448 B，180 张比赛卡全部在 HTML 里（160 张带 `hidden` 属客户端分页，无 `?page=` 请求）；无需 cookie / JS |
| 有视频 vs 无视频 | **唯一可靠信号是卡片底部 CTA**：`Highlights`（实心播放图标 + 渐变底，33 张）vs `View Details`（描边 chevron，147 张）。两种卡片标题都写 `… Highlights - November 24, 2026`，标题文字不可用作判断 |
| 视频承载 | 详情页 0 个 `<iframe>`；客户端 JS（ArtPlayer + hls.js）播放，JSON-LD `VideoObject.embedUrl` 指向 `https://hoofoot.thertstv.com/?v=…` |
| 能否站内嵌入 | **不能**。详情页返回 `x-frame-options: SAMEORIGIN` + CSP `frame-ancestors 'self'`；播放器 host 也返回 `x-frame-options: SAMEORIGIN` → 跨域 iframe 会被浏览器拦死。因此本轮**只输出 `pageUrl` 外链**，`embedUrl` 恒为 `undefined` |
| 缩略图 | 固定规律，无需额外请求：`/full-matches/<league>/<slug>/` → `/og/<league>/<slug>.png`（HEAD 200 image/png，141 KB，`access-control-allow-origin: *`） |
| 防盗链 | 图床按 Referer 防盗链：带本站 Referer 请求返回 403，所以客户端 `<img>` 必须 `referrerPolicy="no-referrer"` |
| 详情页开销 | 详情页 434,904 B，且通过列表页 CTA 已能判断有无视频 → **完全不抓详情页**，正常情况每 7 分钟最多 1 次 hoofoot 请求 |

## 二、匹配与缓存实现

- `lib/sources/hoofoot.ts`（876 行，唯一导出 `getMatchHighlights(query)`）：
  - 只抓列表页并解析 `/full-matches/<league>/<home>-vs-<away>-highlights-<month>-<day>-<year>/` 的 anchor；从 slug 得到主客队、日期，从 URL 推导 `pageUrl` / `thumbnailUrl` / `title`。
  - 匹配：仅完赛比赛；日期 `±1 天` 容错；两侧队名标准化（去音调、去 `fc/cf/sc/afc/if` 等后缀、~90 条常见简写别名：`man utd / psg / barca / inter / bayern / psv / wolves / spurs`…），要求**双侧同时命中**且唯一最高分；青年队/预备队有 guard（`Galatasaray U19` 不会命中一线队视频）。
  - 缓存（SQLite 表 `match_highlights(match_id PK, payload, fetched_at, updated_at)`，懒建表、老库零迁移）：
    - 命中 + 完赛 ≤24h → **45 分钟**
    - 命中 + 完赛 >24h / 无法判断 → **30 天**
    - 未命中 → **6 小时负缓存**
  - 节流与超时：任意两次外网请求间隔 **≥20s**（有旧缓存时降级用旧数据，不排队阻塞）；列表页解析结果进程内缓存 7 分钟（约 30 KB，不缓存 1.3 MB 原始 HTML）；`fetch` 6s 超时、桌面 UA、失败只 `console.warn` 并返回 `NO_HIGHLIGHT`，永不 throw。
- `app/api/highlights/route.ts`：`GET /api/highlights?matchId&home&away&date&league&finished`，参数不全/非法/内部异常一律 **200 + `NO_HIGHLIGHT`**（绝不 500），成功带 `cache-control: public, max-age=300, stale-while-revalidate=600`。
- 主代理修复的一处集成问题：模块最初用 `fetch(..., { cache: "no-store" })`，与比赛页的 ISR（`revalidate = 30`）冲突，Next 运行时报
  `Page changed from static to dynamic at runtime … reason: revalidate: 0 fetch https://hoofoot.net/full-matches/`，
  导致整块被静默吞掉。改为 `next: { revalidate: 300 }`（fetch 级缓存 + 模块内 SQLite/内存缓存叠加）后恢复静态生成，卡片正常 SSR。

## 三、UI（`components/match/HighlightCard.tsx` + `HighlightSection.tsx`）

- 位置：summary tab 内 `OddsPanel` 之后、`MomentumChart`（攻势）**正上方**；`<Suspense fallback={null}>` 包裹，服务端取数。
- 未完赛 / `matched:false` / 取数异常 → `return null`，整块不渲染（页面内无 `hoofoot` 引用）。
- 主路径（当前实际生效）：`pageUrl` 外链整卡，`target="_blank" rel="noopener noreferrer"`；封面走 `thumbnailUrl`（`referrerPolicy="no-referrer"`），加载失败回退冷雾渐变；标题「比赛集锦」+ 说明 + 「在 hoofoot 观看 ↗」蓝胶囊 + 小字来源。
- 防御分支：若将来拿到可嵌入 `embedUrl`，卡片为 16:9 Facade，点击后才挂 `<iframe loading="lazy">`（本轮 hoofoot 不可嵌入，此分支仅保留代码与桩数据验证）。
- 宽度：`mx-auto w-full max-w-[760px]`，桌面为「封面 45% + 右侧文案」横向卡片，手机端自动上下堆叠。

## 四、手机端「换人」区块对齐（`components/match/EventTimeline.tsx` + `EventTimeline.css`）

- 根因：桌面为 flex「左主队 / 中轴分钟 / 右客队」，窄屏下长球员名把客队一侧挤到左侧。
- 修法：新增 `EventTimeline.css`，仅在 `@media (max-width: 639.98px)` 生效——行内层改为
  `grid-template-columns: minmax(0,1fr) 36px minmax(0,1fr)`，主队列 `justify-end`、客队列 `justify-start`，
  名字容器 `min-width:0` + `truncate`，分钟胶囊固定 36px 居中。桌面端 class 未改，零回退。
- 实测（`/match/6665007`，390×844，15 条主客队事件 + 2 条 neutral）：

| 断言 | 结果 |
| --- | --- |
| 行 display / 列宽 | 15/15 `grid`，`148.5px 36px 148.5px` |
| 主队列右边界 ≤ 中线 187.5 | 全部 169.5 ✅ |
| 客队列左边界 ≥ 中线 | 全部 205.5 ✅ |
| 分钟胶囊中心 = 中线 | 全部偏移 0.00px ✅ |
| 异常行 / 页面横向溢出 | 0 / `scrollWidth - innerWidth = -15px` ✅ |
| neutral（半场/全场） | 仍整行居中 ✅ |
| 桌面 1280px | agent 逐像素 diff `max diff 0 / nonzero 0`（桌面零回退） |

## 五、验证与上线

- `npx tsc --noEmit` 0 错；`eslint` 改动文件 0 error（1 条既有 `no-img-element` warning，因需要 `onError`/`referrerPolicy`）。
- 本地构建：`rm -rf .next && NODE_OPTIONS=--max-old-space-size=3000 ./node_modules/.bin/next build` → `BUILD_ID=Zw3Q8kKUgw3C32lKOID8L`。
- 本地门禁：`ACCEPT_BASE=http://127.0.0.1:3101 node scripts/accept.mjs` → **38/38（73.7s）**。
- 本地浏览器实测：
  - `/match/6106259`（Arsenal 1-1 Dortmund，完赛）→ 集锦卡片存在、`pageUrl` 指向 hoofoot 原页、封面图 200 加载、位置在「攻势」上方（card top 294 < momentum top 513）；
  - `/match/5795445`（完赛但 hoofoot 无该场）→ 不渲染；
  - `/match/6106421`（未完赛 Sabah FK vs Barcelona）→ 不渲染，SSR 内 `hoofoot` 引用 0。
- 截图：`docs/round-24/fix/{highlight-1440-light,highlight-1440-dark,highlight-390,events-390-after}.png`。

## 六、已知限制

- hoofoot 只有 `Highlights` CTA 的场次才收录（当前列表 180 场里 33 场有视频），其余完赛比赛不会出现集锦卡片，这是数据源覆盖度而非匹配失败。
- 站点仅 1 条列表页、且带客户端分页的 `hidden` 卡片，列表页改版时解析会失效——已有「解析 0 卡片 → 不写负缓存、保留旧缓存」的保护。
- 播放器不可嵌入，用户点击后跳出到 hoofoot 原页（新窗口），站内无播放器。

## 七、上线记录（生产实测）

- 部署：`bash scripts/deploy.sh --local-build`（push `883eec8` → rsync `.next` → 清 `of_html` → pm2 restart → 校验远端 `BUILD_ID=Zw3Q8kKUgw3C32lKOID8L`），冒烟 `home=200`。
- 生产门禁：`ACCEPT_BASE=https://onefootball.bwin369.fun node scripts/accept.mjs` → **38/38（66.3s）**。
- 生产浏览器实测（同本地结论）：
  - `/match/6106259` → 集锦卡片存在，`pageUrl` 指向 hoofoot 原页，封面图加载成功，卡片在「攻势」上方（top 294 < 513），`scrollWidth - innerWidth = -15px`；
  - `/match/5795445`（完赛、hoofoot 无该场）→ 不渲染；
  - `/match/6106421`（未完赛）→ 不渲染；
  - `/match/6665007` 390×844 → 15 行全部 grid，主队右边界 169.5 ≤ 中线 187.5、客队左边界 205.5 ≥ 中线、分钟中心 187.5、异常 0、页面零横向溢出。
- 生产截图：`docs/round-24/fix/{prod-highlight-1440-light,prod-highlight-1440-dark,prod-highlight-390,prod-events-390-after,prod-events-390-before-after}.png`（其中 before/after 为手机端换人区块 60'–90' 段对比）。
