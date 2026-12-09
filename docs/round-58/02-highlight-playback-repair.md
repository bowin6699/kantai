# Round 58 · 集锦「暂无法站内播放」复发修复

日期：2026-12-09｜BUILD_ID：`-KmVupE8Gg8YXPq18L3kx`｜代码 commit：`bcea09e`（含 `ba871ff`、`f318dc5`）

## 1. 现象

用户截图：`/match/6106241`（Bayern Munich vs Slavia Prague，12-08 欧冠）集锦块显示「暂无法站内播放 / 重试播放」。此前一天同机制视频可播。

## 2. 根因（三层叠加）

1. **视频 id 轮换**：`match_highlight_streams` 以 pageUrl 为键缓存 30 天，值里是 hoofoot 的 video id（如 `vt04g3x6c8td`）。hoofoot 侧会轮换/回收 id，Worker 对旧 id 返回 403；30 天缓存让播放端一直拿旧 id。
2. **高光负缓存**：09:38 的 `/api/highlights` 查询失败（Cloudflare/网络）把 `match_highlights.payload.matched` 写成了 `false`；虽然近期负缓存 TTL 已缩到 60 分钟，但解析器 `--page-url` 只解析 `matched=1` 的行，导致按需修复也走不通。
3. **解析超时偏短**：12-07 起 hoofoot 的视频 token 需要浏览器过 Turnstile 后才出现；`--page-url` 定向解析在 25s 内经常还没过挑战（本次 60s 才成功），于是被判 `no_video_button`。

## 3. 修改

| 层 | 改动 |
|---|---|
| `lib/sources/hoofootStream.ts` | `resolveHighlightStream(page, { fresh })`：`fresh` 跳过 30 天缓存 |
| `app/api/highlights/stream/route.ts` | `?refresh=1`：先 Node 直抓，`no_video` 时按需 spawn `scripts/resolve-highlight-streams.mjs --force --page-url … --timeout-sec 60`（同页并发单飞、60s 节流、90s 超时），完成后再读 SQLite |
| `components/match/HighlightPlayer.tsx` | HLS 致命错误（403/404 旧 id）自动 `refresh=1` 重试一次；降级态「重试播放」强制 `refresh=1`；refresh 请求超时 15s→90s |
| `scripts/resolve-highlight-streams.mjs` | `--page-url` 无 `match_highlights` 行时合成行继续解析（负缓存不再挡住修复）；定向模式不受 matches 状态过滤；提前解析窗口 `--stale-hours 6→1`（crontab） |

## 4. 验证

| 项 | 结果 |
|---|---|
| BUILD_ID | `-KmVupE8Gg8YXPq18L3kx`（本地=线上） |
| 本地门禁 | 38/38 PASS（134.7s） |
| 线上门禁 | 38/38 PASS（148.6s） |
| 页面 | `/match/6106241` 含 `data-hl-stage`（视频块在位） |
| 播放（1440 Chrome） | `playing`、currentTime 5.3s、`blob:` 源、6 个 `.ts` 段 200、0 console error |
| `refresh=1` 端到端 | 32.6s，`ok:true, cached:true`，videoId `vt04g3x6c8td`（按需拉起解析器成功） |

截图：`docs/round-58/shots/prod-match-6106241-playing.png`

## 5. 已知限制

- 按需解析依赖服务器 IP 过 Cloudflare Turnstile，通常 25–35s，偶发失败；失败仍会落回「重试播放」，不会跳外站。
- 若源站彻底撤下视频（如 12-02 的 8 场），任何解析都不会成功，页面将不显示视频块，而不是给一个播不了的播放键。
