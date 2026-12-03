# Round 27：iOS 站内播放、事件时间轴补全、队徽空白占位

上线信息：代码 `d940028`（含 `2da03a6` 三个子代理改动、`db4911d` 看门狗放宽、`30d7154` 静音兜底），生产 `BUILD_ID=nIgxgOxsa2A887Jtw6ak8`；本地门禁 38/38（67.9s）、生产门禁 38/38（64.1s）。

## 一、iOS Safari 原生 HLS 黑屏（子代理 `ios-hls`，`components/match/HighlightPlayer.tsx`）

根因：旧实现里「原生可播」分支虽然存在，但播放按钮点击后才发 `/api/highlights/stream`（跨境 8–15s），拿到 `masterUrl` 时 iOS 的**用户手势授权已过期**，`video.play()` 被拒 → 黑屏无限转圈、`--:--`。

修法：
1. **视口预热**：`IntersectionObserver`（`rootMargin: 260px`）在卡片进入视口时静默预取 `/api/highlights/stream`，结果写入 `prefetchRef`，不改 UI、不显示 loading；命中 30 天 SQLite 缓存时几乎瞬时。
2. **手势内同步起播**：`handlePlay()` 里用 `flushSync` 同步完成 `state → playing` 的 DOM 挂载，随后**同一调用栈**内 `video.src = masterUrl` + `play()`；`syncNativeStartRef` 在 `flushSync` 前赋值，避免 effect 二次载入。
3. **iOS 原生兼容**：原生分支 `<video>` 不设 `crossOrigin`（AppleCoreMedia 原生请求无 Origin/Referer，Worker 已按 UA 放行）；保留 `playsInline` / `controls`。
4. **12s 起播看门狗**：原生分支 12s 内 `readyState < 2` 或 `error` → 原位降级「暂无法站内播放 + 去原站观看」，不再无限转圈。
5. **桌面零影响**：`prefersNativeHls()` 仅当 `navigator.vendor` 含 Apple 时走原生分支；桌面 Chromium（含 Chrome 158 原生 HLS）继续走 hls.js + 5 项清晰度胶囊。hls.js 起播看门狗放宽到 30s，且首个分片加载成功即解除（避免跨境弱网误降级）；`play()` 被自动播放策略拒绝时静音重试一次，画面不会停在首帧。

验证（本机跨境环境，生产）：
- 预热：页面加载后 **13–90ms** 内即发出 `/api/highlights/stream`，点击前已在缓存；
- 播放器状态 `playing`、`data-hl-levels=4`、胶囊 5 项（自动/1080p/720p/480p/360p）、切 1080p 后 `store=1080`；
- Worker：`AppleCoreMedia` UA 无 Origin/Referer → `master.m3u8` **200**、`seg_0000.ts` 200（91KB）；
- 真机 iPhone 的「手势内起播」仍建议用户实测一次（自动化环境无法模拟 AppleCoreMedia 解码）。

## 二、事件时间轴空白灰点行（子代理 `event-timeline`）

根因（`/match/5795517`）：
- `38'` 是上游 `type: "VAR"`（`VAR.decision.key = ["var_yellow_card_removed"]`），旧 `iconFor` 不认 VAR → 只剩灰点 + 球员名；
- `40'` 的 `type: "Comment"` 与 `90+2'` 的 `type: "Comment"` 是**空内部事件**（`player.name` 为空格、`swap` 为空对象）→ 渲染成只有灰点的空白行；
- `45'`/`90'` 的 `AddedTime`（补时 11/3 分钟）也没有文案。

修法：新增 `components/match/eventLabels.ts`（`describeEvent()` 返回 `{kind, icon, text, note, separator}`）：
- VAR（含判罚取消/改判/维持/进球/点球/红黄牌等 10+ 种 decision key）→ 黄色「VAR」徽标 + 「VAR 回看：黄牌取消」；
- `AddedTime` → 「补时 +N 分钟」；`Half` → 半场结束 / 全场结束；
- `Card` 的 `Yellow/SecondYellow/Red`、`Substitution`、`OwnGoal`、`Penalty`（missed/won）、`Offside`、`Injury`、`Period` 等补齐中文与图标；
- 无有效文本的 `Comment` 直接过滤，杜绝孤立灰点行（23 → 21 行）。
- 手机端沿用既有三列对称网格（`et-*` 钩子类）不回归。

验证（生产 SSR `/match/5795517`）：「VAR 回看：黄牌取消」1 处、「补时 +11」「补时 +3」各 1 处、`90+2` 0 处、空白行 0；390×844 截图 `fix/prod-events-390.png` 主客左/右对齐正常。

## 三、首页队徽空白占位（子代理 `crest-fallback`）

根因（有故障注入证据）：`/api/img` 对上游 4xx/空 body 会返回 **HTTP 200 + 透明 SVG 占位**（343B，7 天缓存）；`<img>` 视为成功 → `load` 而非 `error` → `TeamCrest` 的 `onError` 兜底永不触发 → 页面上是一个看不见的白框。另有两处小缺陷：SSR 阶段失败时 hydration 后已错过 error 事件；失败态是裸布尔，`teamId/src` 变化不重置。

修法：
- `lib/fotmob.ts`：`teamLogo()` 给走 `/api/img` 的队徽追加 `&nf=1`（只对队徽生效）；
- `app/api/img/route.ts`：`nf=1` 时上游缺失 → **真 404**、其他错误 502，全部 `no-store`（其它图片仍走原占位逻辑）；
- `components/ui/TeamCrest.tsx`：失败态改为按 `teamId\0src` 记录（天然随切换重置）；失败后带 `&_r=1` 重试一次；挂载后 ref 检查 `complete && naturalWidth === 0` 补 hydration 前的漏网失败；兜底升级为**中性盾牌 + 队名首字**（按队名 hash 取低饱和底色，不改队徽原色）。

验证（生产）：首页 156 个队徽 `<img>` 全部 `nf=1`、`bad=0`、盾牌占位 0；本地故障注入（3 队强制 404）→ 盾牌 B/V/A 可见、重试一次后落占位、双主题清晰；对照 6 支球队队徽仍正常 PNG。

## 截图

`fix/prod-highlight-1440.png`（集锦卡 + 来源行）、`fix/prod-events-390.png`（手机端时间轴：红牌图标、补时、换人左右对齐）、`fix/prod-home-crests-1440.png`（首页赛程队徽）。

## 已知限制

- 跨境网络下 hls.js 首片可能 10s+（本机实测 8–20s），故 hls.js 看门狗设为 30s 且首片加载即解除；若真实弱网仍偶发降级，可再放宽。
- iPhone 真机手势起播需用户最终确认；Safari 走原生 HLS 仍不显示清晰度胶囊（系统播放器接管档位，属预期）。
