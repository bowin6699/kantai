# Round 25：比赛集锦从「外链卡片」升级为「站内 HLS 播放」

> 目标：点击集锦后**不跳转 hoofoot**，在比赛页原地播放；右下角极小字标注来源；**零阿里云服务器视频流量**（全部由浏览器直连 Cloudflare Worker 边缘代理）。
> 本轮上线：commit `74eec9b`，生产 `BUILD_ID=Xd-UDA0LDt34zUCqnwTPx`；本地门禁 38/38（87.5s）、生产门禁 38/38（64.3s）。

## 1. 为什么是「边缘中转」而不是直连

Round 24 的只读探查结论（详见对话记录）：

| 检查项 | 结果 |
| --- | --- |
| 流格式 | HLS：`master.m3u8` → `<quality>/index.m3u8` → `seg_XXXX.ts`，4 档 1080p/720p/480p/360p，抽样无 `#EXT-X-KEY` |
| 上游防盗链 | 仅 `Referer` 含 `hoofoot.net` 放行，空 Referer / 本站 Referer → Cloudflare 403 |
| CORS | 只有 `Origin: https://hoofoot.net` 才回 `access-control-allow-origin`；本站 Origin 无 ACAO |
| 签名/时效 | m3u8 与 .ts 路径无 token、不绑 IP；`?t=` 只是 10 分钟缓存桶；至少 2 天可播 |
| CDN | `cdn.dailyvid.click`（Cloudflare / R2 自定义域），阿里云服务器拉取约 293 KB/s |
| 分级 | **C 类**：分片也强验 Referer 且无 CORS，浏览器直连不可行，必须服务端/边缘中转 |

因此采用 **Cloudflare Worker 自定义子域 `https://hl.bwin369.fun`** 做边缘中转：

- 路径与上游一致：`/videos/<id>/master.m3u8`、`<quality>/index.m3u8`、`.ts`；
- Worker 自动补 `Referer: https://hoofoot.net/` + CORS 响应头；
- 仅放行来自 `https://onefootball.bwin369.fun` 的请求（Origin/Referer 双校验），本地 `localhost` 直连 403 属预期；
- 阿里云服务器**不参与任何视频字节转发**，视频流量全部走 Cloudflare 边缘。

## 2. 架构

```
浏览器 ──点击播放──▶ GET /api/highlights/stream?pageUrl=…      （我们服务器，仅 ~220B JSON）
                         │ 命中 SQLite(30d) → 直接返回
                         └─ 未命中：抓 hoofoot 详情页(≈430KB) → 正则取 data-token="r2:<videoId>"
                             → 选英文完整版（EXT > S-EXT > 其它）→ 拼 Worker masterUrl → 写缓存
浏览器 ──hls.js/native HLS──▶ https://hl.bwin369.fun/videos/<id>/…  （Cloudflare Worker → CDN）
```

## 3. 后端（task-38）

| 文件 | 说明 |
| --- | --- |
| `app/api/highlights/stream/route.ts`（新，53 行） | `GET ?pageUrl=`：缺参 400 `{ok:false,reason:"missing_page_url"}`；其余一律 200（`bad_page_url`/`no_proxy`/`fetch_failed`/`no_video`/`error`），成功 `cache-control: private,max-age=3600`，失败 `no-store` |
| `lib/sources/hoofootStream.ts`（新，236 行） | `resolveHighlightStream(pageUrl)`：前缀校验（SSRF）→ 缓存 → 6s 超时 fetch → 正则解析 `data-token` → 版本排序 → 写缓存；异常全部收敛成 reason，绝不 throw |
| `lib/db.ts`（+140 行） | 懒建表 `match_highlight_streams(page_url PK, video_id, variants JSON, updated_at)`，`getHighlightStreamRow` / `upsertHighlightStreamRow`，30 天 TTL；`no_video` 不写负缓存 |
| `lib/highlights.ts`（+30 行） | `HighlightStreamVariant` / `HighlightStreamResult` 类型 |

- 版本选择优先级：`EXT`(4) > `S-EXT`(3) > 其它非本地化 `EXT`(2) > 本地化 EXT(1) > 其它(0)，`S-EXT ES` 这类西语解说不会被选为默认。
- 缓存命中时**一次外网请求都不发**（实测首次 `cached:false` → 二次 `cached:true`，fetch 计数 1→0；37ms 返回）。
- 解析实测：Arsenal vs Dortmund → preferred `hv8x2r7lcpnz`(EXT)，另有 `rxi79imwwge4`(S-EXT)、`5zwa3kjepjzb`(SH)、`886bal3reutj`(S-EXT ES)；Man City vs Napoli → preferred `qb6fxpwv72tc`(EXT)。

## 4. 前端（task-39）

| 文件 | 说明 |
| --- | --- |
| `components/match/HighlightPlayer.tsx`（新，459 行） | `"use client"`，状态机 `idle → loading → playing → fallback` |
| `components/match/HighlightCard.tsx`（重写为薄壳） | 16:9 舞台 + 播放器 + 右下角 11px 弱化来源行 |
| `components/match/HighlightSection.tsx`（+19 行） | 服务端读 `NEXT_PUBLIC_HL_PROXY_BASE` 得 `streamEnabled` 布尔下传 |

- **首屏零开销**：默认只渲染 16:9 封面（`referrerPolicy="no-referrer"`，绕开图床 Referer 防盗链）+ 居中播放钮；`<video>` 与 hls.js 在点击前都不存在/未加载（`grep` 确认全仓库无静态 `from "hls.js"`，唯一加载点是 `playing` 状态 effect 内的 `await import("hls.js")`）。
- **播放**：点击 → `loading`（原地转圈「正在准备播放…」）→ 请求 `/api/highlights/stream` → 拿到 `masterUrl` → Safari 原生 HLS 直接 `video.src`，其它浏览器 `new Hls({maxBufferLength:30})`；`<video controls playsInline preload="metadata">` 与外层均**不设** `no-referrer`（保留本站 Referer 过 Worker 白名单）。
- **降级**（任一都不黑屏）：未配置代理 / 接口 `ok:false` / 超时 / 非 Safari 且 `!Hls.isSupported()` / hls.js fatal / 原生 error → 原位提示「暂无法站内播放」+ 11px「去原站观看」弱链接。
- **来源标注**：卡片右下角 `来源：Hoofoot`，11px、`var(--fm-ink-3)`（浅 `#647084` / 深 `#8E9BAE`）。
- **可测试钩子**：`data-p8="match-highlight"`、`data-hl-stage`、`data-hl-state`、`data-hl-play`、`data-hl-video`、`data-hl-fallback`、`data-hl-source`。

## 5. 环境与构建

- 本地 `.env.local` 与服务器 `/www/wwwroot/onefootball/.env.local` 均配置 `NEXT_PUBLIC_HL_PROXY_BASE=https://hl.bwin369.fun`（两处 600 权限）；未配置时代码自动退回外链/降级，无硬编码。
- `NEXT_PUBLIC_*` 在 `next build` 时内联，因此**本地构建环境必须带该变量**（本地 `.env.local` 已带）；服务器构建会 OOM，仍沿用「Mac 构建 + `scripts/deploy.sh --local-build` 同步产物」流程。
- 新增依赖：`hls.js@1.7.4`（仅客户端动态 chunk，不进首屏/SSR 主包）。
- 安装踩坑：`~/.npm` 属于另一个 uid，普通 `npm i` 报 EACCES，改用 `npm i --cache /tmp/npm-cache-r25`。

## 6. 生产端到端实测（2026-11-25 14:16）

对象：`https://onefootball.bwin369.fun/match/6106259`（阿森纳 1-1 多特蒙德，完场）。

| 项目 | 实测 |
| --- | --- |
| 播放按钮/舞台 | `[data-hl-play]` 存在；舞台 760×427.5（16:9） |
| 点击后起播 | **4s 后 `readyState=4`**，`duration=536.55s`，`paused=false`、`currentTime` 递增，画面 854×480 |
| 视频源 | `blob:https://onefootball.bwin369.fun/…`（hls.js MediaSource），非直链、未跳转 |
| 发往 `hl.bwin369.fun` 的请求 | `.m3u8` ×4 全部 **200**；`.ts` ×10 全部 **200**，合计 30,443,592 B（~29MB，缓冲 480p 段） |
| 来源标注 | `来源：Hoofoot`，`font-size:11px`，`color:rgb(100,112,132)`（浅色主题 `--fm-ink-3`） |
| 阿里云服务器侧 | nginx 日志最近 4000 行：`.ts/.m3u8` 命中 **0**、`hl.bwin369` 命中 **0**；同期 `/api/highlights/stream` 仅 4 次（每次 219B）→ **零视频字节过我们服务器** |

截图（生产实拍，均真实点击播放后截图）：

- `docs/round-25/fix/play-1440-light.png`（浅色 1440，视频帧+来源行+下方攻势图正常）
- `docs/round-25/fix/play-1440-dark.png`（深色 1440）
- `docs/round-25/fix/play-390-light.png`（390×844；`innerWidth 390 / scrollWidth 375`，无横向溢出）

## 7. 门禁

- 本地：`ACCEPT_BASE=http://127.0.0.1:3101 node scripts/accept.mjs` → **38/38 pass（87.5s）**
- 生产：`ACCEPT_BASE=https://onefootball.bwin369.fun …` → **38/38 pass（64.3s）**
- `tsc --noEmit` exit 0；改动/新增文件 eslint 0 error。

## 8. 已知限制

1. Worker 白名单只放行 `https://onefootball.bwin369.fun`，**本地 `localhost` 无法端到端播放**（点击后会走 fallback），本地只能验证接口与门禁，播放链路以生产为准。
2. hoofoot 列表页只有最近 1–2 天的条目带 `Highlights` 标签（≈180 条中 33 条），更早的比赛没有集锦可播——这也是 Round 24 就存在的上游限制。
3. 我们只缓存 videoId（约 1KB/场），不缓存视频文件；Worker 侧有防盗刷额度，额度耗尽时前端会平滑降级为「暂无法站内播放 + 去原站观看」。
4. hls.js 由浏览器自行选档（当前网络下选到 480p，854×480）；如需固定 720p 可在 `Hls` 初始化时加 `startLevel`，本轮未强制。

## 9. 修复：播放态封面层遮住画面与控制条（Round 25 验收后 真实 Chrome 反馈）

**现象**（用户真实 Chrome 实测）：点击播放后有声音、但画面被黑色 Hoofoot 封面盖住不动，底部原生控制条完全不可见，只有封面顶部边缘露出 2–3px 正在播放的绿色球场。

**根因**：`HighlightPlayer` 的封面 `<img>` 是**无条件渲染**，且用 `absolute inset-0` 绝对定位；而 `<video>` 当时是普通流内元素（未定位）。按 CSS 绘制顺序，绝对定位元素绘制在未定位的流内内容之上——所以进入 `playing` 后封面仍在 DOM 里、始终压在 `<video>` 上方（封面本身是带 CHAMPIONS LEAGUE 画面的 Hoofoot 图，等于把视频整块挡住，仅露出边缘）。

> 补充：Round 25 首轮 Electron E2E 只校验了 `readyState`/`currentSrc`/网络请求，截图里的画面其实来自**封面图**而非视频帧，因此漏掉了这个遮挡问题；本轮把 DOM 校验补齐。

**修复（commit `1f4e393`，生产 `BUILD_ID=9rJ00f9QE-jZcv1tgF0DX`）**

1. 封面 `<img>` 改为按状态渲染：`{state === "playing" ? null : coverImage}` —— 进入播放态即从 DOM **彻底卸载**（不是 `opacity`/`z-index` 遮盖）；
2. `<video>` 改为 `absolute inset-0 z-10 block h-full w-full bg-black`，独占 16:9 容器最顶层，原生进度条/暂停/音量/全屏完整可见可点；**不设置 `poster`**；
3. 遮罩层（`COVER_SCRIM`）与标题角标本来就只在非播放态渲染，逻辑不变；右下角 11px「来源：Hoofoot」与降级逻辑不变。

**生产实测（修复后，真实点击播放）**

| 检查项 | 结果 |
| --- | --- |
| 舞台状态 | `data-hl-state="playing"`，舞台 760×428 |
| 封面 `<img>` 数量（舞台内） | **0**（播放前为 1） |
| 遮罩层 | 已卸载（`hasScrim: false`） |
| `elementFromPoint(舞台中心)` | **`VIDEO`**（`hitIsVideo: true`） |
| `<video>` | `readyState=4`、`duration=536.55s`、`paused=false`、`controls=true`、854×480、rect 758×426 铺满舞台、`position:absolute`、`z-index:10`、`poster=null` |
| 画面 | 实拍可见 CBS Sports / UEFA Champions League 片头（0:02 / 8:56）与底部原生控制条 |
| 门禁 | 本地 38/38（71.6s）、生产 38/38（104.0s） |

截图：`docs/round-25/fix/play-fixed-1440.png`（修复后真实播放帧 + 原生控制条可见；对比 `play-1440-light.png` 为修复前的封面遮挡态）。
