# Round 46：hoofoot 集锦站内播放「服务端浏览器解析器」实施记录

> 状态：本地实现/验证完成，待 Review + 部署 + 服务器 E2E。契约见 `00-spec.md`。

## 1. 为什么需要它

2026-12-02 hoofoot 改版：详情页视频按钮由 `data-token="r2:<videoId>"` 变成密封格式
`data-token="r2s:<seal>"`，真实 videoId 需在浏览器里过 Cloudflare Turnstile 后调
`/api/resolve` 换取。原服务端正则解析直接失效（`no_video`），用户侧表现为「所有比赛
集锦都无法站内播放」，旧缓存 videoId 也已被上游删除（Worker 404）。

**可行路径已验证**：阿里云服务器（Chromium 133）本机 headless 浏览器可通过 Turnstile，
拿到新 videoId 并落到现有 `match_highlight_streams` 缓存（30 天 TTL），播放器/Worker 不需要
任何改动。

## 2. 新增文件

| 文件 | 作用 |
|---|---|
| `scripts/resolve-highlight-streams.mjs` | 解析器主脚本（node 内置模块 + 全局 WebSocket + node:sqlite；无 npm 依赖） |
| `scripts/test-hoofoot-resolver.mjs` | 纯函数单测（16 用例，不联网不启动浏览器） |
| `scripts/install-highlight-resolver-cron.sh` | 服务器 cron 安装/卸载（幂等，带 `hl-resolver` 标记行） |
| `docs/round-46/00-spec.md` | 实施/Review 契约 |
| `docs/round-46/01-resolver.md` | 本文件 |

**不改动**：Next 运行时代码、播放器组件、`/api/highlights/stream` 路由、Worker、Nginx、
SQLite 表结构、`lib/sources/hoofootStream.ts`。

## 3. 工作流

1. 读 `.data/onefootball.db`，选出候选：
   - `match_highlights.payload.matched = 1` 且 `pageUrl` 为 hoofoot 页；
   - 无缓存行 → 需要解析（21 天内的比赛优先，久远无缓存页面跳过，避免每秒空跑）；
   - 有缓存行且 `updated_at` 超过 `--stale-hours`（默认 6h）→ 先探活 Worker
     `master.m3u8`：alive 只刷新 `updated_at`（滚动 30 天 TTL）；dead（404/410）→ 重新解析。
2. 用一个 headless Chromium 进程逐页处理：
   - `Page.navigate` → 轮询 `[data-token]`（Cloudflare 挑战通过后出现）→ 点击首个 token
     触发 `hf-enc.js` → 轮询 `HFEnc.checkInfo().ok`（实测 11–18s）→
     `HFEnc.checkedGet('/api/resolve?r=<r2s seals>&u=<us seals>')` 拿 `{ids}`。
   - 对每个 id 探活 `${NEXT_PUBLIC_HL_PROXY_BASE}/videos/<id>/master.m3u8`
     （`Range: bytes=0-0` + Origin/Referer，200/206 可播）；明确 404/410 的丢弃。
   - 组装 `variants`（label/videoId/masterUrl，preferred 按 EXT > S-EXT > … 排最前），
     单条 upsert 进 `match_highlight_streams`。
3. 结构化 stdout（单行 JSON）供 cron 日志/巡检：`{ok, scanned, fresh, resolved, failed,
   skipped, rows:[...], elapsedMs}`；stderr 打印页面级诊断。

## 4. 服务器运行（阿里云 <prod-server-ip>）

前置：`/usr/local/node24/bin/node`（node:sqlite + 全局 WebSocket）、`/usr/bin/chromium-browser`
（133.x，已存在）、`.env.local` 含 `NEXT_PUBLIC_HL_PROXY_BASE=https://hl.bwin369.fun`。

手工：

```bash
cd /www/wwwroot/onefootball
/usr/local/node24/bin/node scripts/resolve-highlight-streams.mjs --limit 2 --dry-run   # 先预演
/usr/local/node24/bin/node scripts/resolve-highlight-streams.mjs --limit 2             # 真写库
/usr/local/node24/bin/node scripts/resolve-highlight-streams.mjs --limit 1 --force     # 强制复核
```

安装周期任务（幂等）：

```bash
bash scripts/install-highlight-resolver-cron.sh    # */20 * * * *，日志 /www/wwwlogs/hl-resolver.log
bash scripts/install-highlight-resolver-cron.sh --remove
```

## 5. 本地实现期间的实测证据

- 本地 Chrome 158 + 真实 hoofoot 页：`--dry-run` 解析成功，`videoId=je7mlh33ozl6`，2 个 variants；
- 非 dry-run 写入 `/tmp` 库副本成功，variants JSON 结构正确；随后 Worker 探测
  `https://hl.bwin369.fun/videos/je7mlh33ozl6/master.m3u8` → **HTTP 206**；
- 旧的久远无集锦页面（Portsmouth vs West Ham, 11-24）确认 `data-token=0` → 脚本按
  `skipped / no_video_button` 处理（不写坏缓存），不再误报 failed；
- 单测 16/16 通过；`node --check` 语法通过；
- 注意：单页解析约 1–2 分钟（挑战等待为主）；`*/20` 一轮最多 6 页，靠 `.data/hl-resolver.lock`
  防重叠，日志可查。

## 6. 安全与合规

- 解析在本机（阿里云）浏览器内完成，不引入第三方代理解析服务；
- 不持久化 Turnstile token / Cookie / 页面 HTML；日志只含脱敏 pageUrl 与 videoId；
- 不下载/转存视频；只更新我们自己数据库里的播放地址缓存，播放仍走现有 Worker 代理；
- 浏览器每次运行使用临时 `--user-data-dir`，结束后删除。

## 7. 已知限制 / 后续

- 挑战等待使单页成本较高；若 hoofoot 收紧反爬，脚本会整页 failed 并保留旧缓存，不影响外链兜底；
- 无视频按钮的旧页面每次会被探测一次（约 5–10s），21 天后自然退出候选；
- 浏览器崩溃未做自动重启（当前单进程单次运行）；若日志出现连续 failed 需人工检查 chromium 是否被杀；
- 监控：`grep -E '"ok":false|failed' /www/wwwlogs/hl-resolver.log`；`/api/highlights/stream`
  对坏缓存仍会返回 `no_video`（30 天内不会重抓），若需即时修复可对该 pageUrl 手工跑解析器。

## 8. 评审修复与上线记录（v2）

- r46-review 阻塞项已全部处理（候选饿死/锁泄漏/CDP 挂死/退出码/预算与无 token 早退），P1-P3 已修或记入 §7。
- 单测 `scripts/test-hoofoot-resolver.mjs` 18/18 通过；`node --check`、`bash -n` 均通过。
- 部署方式：push 裸库（hook 只检出，不重启应用、不构建），然后在服务器手工跑一次解析器写入生产库并安装 cron。
- 待回填：线上解析结果与验收证据（见 git 提交随附的 §9）。

## 9. 服务器部署与线上验收（2026-12-03 22:12–22:20 UTC+8）

### 9.1 部署
- commit `557a5fc` 已 push 到服务器裸库（hook 仅检出 `/www/wwwroot/onefootball`，不重启应用、不构建、无应用代码变更）。
- 服务器环境确认：`/usr/local/node24/bin/node v24.22.3`、`/usr/bin/chromium-browser`（133.0.6943.141）、内存 1.9GB。

### 9.2 首次手工运行（写生产库）
```
/usr/local/node24/bin/node scripts/resolve-highlight-streams.mjs --limit 6 --stale-hours 6 --db .data/onefootball.db
```
- 汇总：`scanned=32 resolved=3 failed=1 skipped=2 elapsedMs=136935`。
- 成功 3 场（各 2 variants，约 29–39s/页）：
  - Chelsea 2-1 Crystal Palace（5795538）→ `je7mlh33ozl6`（+SH `05ym1gruh2re`）
  - Newcastle 2-1 Man Utd（5795543）→ `639w6yr1ri6f`（+SH `7g9mm101z9fn`）
  - Hull City 1-1 Nottm Forest（5795540）→ `3s3xd1l02l6o`（+SH 变体）
- `skipped=2`：11-24 的旧比赛页面已无视频按钮 → `no_video_button`（写入 `.data/hl-resolver-state.json`，12h 退避，不再白跑）。
- `failed=1`：首场（Arsenal-Dortmund）Chromium 冷启动 `Page.navigate` 15s 超时 → 已加 30s 超时 + 超时重试一次；其余页面均正常（该行下轮会重试）。

### 9.3 验收证据（生产）
- DB：`match_highlight_streams` 3 行新记录，`updated_at` 2026-12-03T14:14–14:15Z，`json_array_length(variants)=2`。
- 接口：`GET /api/highlights/stream?pageUrl=<新页>` → `{"ok":true,...,"cached":true}`；`/videos/<id>/master.m3u8` 带浏览器 Origin/Referer → 206、master 含 720p/1080p 档（无头裸 curl 403 属 Worker 设计，浏览器/播放器自带头，不影响）。
- 真实 Chrome（服务器侧无头，但走公网同链路）3 页实测：点击 `[data-hl-play]` 后 `[data-hl-state]="playing"`，`<video>`（hls.js blob）`readyState=4`、`duration=552/566/597s`、`currentTime` 持续推进、0 console error；截图 `docs/round-46/shots/prod-5795538-playing.png` 等。
- cron：`5,25,45 * * * * cd /www/wwwroot/onefootball && /usr/local/node24/bin/node scripts/resolve-highlight-streams.mjs --limit 6 --stale-hours 6 >> /www/wwwlogs/hl-resolver.log 2>&1 # hl-resolver`（幂等安装器 `scripts/install-highlight-resolver-cron.sh`，`--remove` 卸载）。

### 9.4 已知限制与运维
- 每页需过 Turnstile（~10–20s），6 页/轮 ≈2–2.5min；cron 20 分钟一轮。
- 浏览器冷启动首场可能超时（已加重试）；连续 2 次 CDP 失败自动重启 Chromium；整轮有超时与目录锁，重入安全。
- 视频按钮消失的老比赛记 `no_video_button` 并退避 12h；缓存命中但 Worker 404（视频被上游删）会重解析一次。
- 回滚：`bash scripts/install-highlight-resolver-cron.sh --remove`；脚本/文档删除不影响应用；DB 缓存行删除后按需重解析。

### 9.5 cron 自动运行验证（2026-12-03 22:25，无需人工）
- 22:25 cron 触发：`candidates=32 toProcess=6 backedOff=2`，运行期间目录锁生效，`elapsedMs=112880`。
- 汇总：`{"ok":true,"resolved":2,"failed":0,"skipped":4}` —— 新解析巴萨 vs 马竞 `pfz18qkdqu04`、布伦特福德 vs 阿森纳 `gx9m6wn5hrec`；4 场旧比赛无视频按钮跳过（12h 退避）；锁正常释放。
- `/api/highlights/stream` 复查两场均 `ok:true, cached:true`；首场冷启动超时问题在 cron 轮中未再出现（30s + 重试生效）。

## 10. 追平 backlog（2026-12-03 23:55 起）
- 现象：上线初期只缓存了 26/53 场有集锦的页面，其余页面点击播放会走「无缓存→慢速兜底」，用户侧看到「暂无法站内播放」。
- 新增 `--no-cache-only`：只处理「matched=1 但尚无流缓存」的页面，不动已有缓存；用于一次性追平。
- cron 调整为 `*/10 * * * * --limit 12`：backlog 期每 10 分钟补 12 场，追平后每轮只做少量新比赛 + 探活，开销很低。
- 追平后应满足：所有近期 matched 页面都有 `match_highlight_streams` 行，播放不再依赖现场解析。

## 11. 死缓存清理与「假播放按钮」修复（2026-12-03 23:58）
- 排查发现：`match_highlight_streams` 26 条缓存中 **19 条 videoId 已 404**（均为 11-22~11-25 的旧比赛，Round 45 时期缓存），7 条可用；用户点击旧比赛时接口返回 `ok:true` 但播放器拉 master 404 → fallback「暂无法站内播放」，形成「有视频界面却点不开」。
- 根因：旧比赛上游视频被删，解析器重试得到 `no_video_button` 后只写退避状态，未清死缓存、未隐藏卡片。
- 修复：`no_video_button` 时若存在缓存 → 删除该 `match_highlight_streams` 行并把 `match_highlights.payload.matched` 置 0（同时写 `unavailable:true`），前端不再渲染诱饵播放按钮；无缓存但无视频的页面同样隐藏卡片。
- 预期：可播放的比赛（11-29 之后解析出的 7 场+后续新比赛）正常站内播放；上游已删视频的旧比赛不再出现假播放按钮。

## 12. 上线后用户反馈排查与最终状态（2026-12-04 00:20）
- 用户反馈「只有切尔西能播，曼城等其他比赛点开有视频界面但加载不出来，跳原站」。
- 排查结论（两个独立原因）：
  1. **死缓存**：11-22~11-25 的 19 场旧比赛（含 Man City vs Napoli 11-24）上游视频已被删，但 Round 45 留下的缓存行仍返回 `ok:true` 的旧 videoId → 播放器拉 master 404 → fallback。已全部清理并隐藏卡片（`matched=0`、`unavailable=1`），不再出现诱饵播放按钮。
  2. **补录时差**：12-02 新比赛在 22:14–23:55 陆续解析，用户 23:45 点击时部分页面尚未补录（无缓存 → 慢兜底 → fallback）。现 10 分钟一轮追平，新比赛完赛 10–20 分钟内可播。
- 清理结果（生产库）：`cleaned=19`、`skipped/hidden=20`，`match_highlight_streams` 26→7；`matched=1` 从 53→7（= 全部有可播放流），`matchedWithoutStream=0`。
- 最终 7 场可站内播放：Chelsea-Crystal Palace、Newcastle-Man Utd、Hull-Nottm Forest、Man City-Leeds、Barcelona-Atlético、Brentford-Arsenal、Liverpool-Sunderland（真实 Chrome 逐场点播验证 readyState=4、时长 500–1000s、0 console error）。
- 运维：cron `*/10 * * * * --limit 12`；旧比赛（无视频）不再重试；新比赛自动进入候选。
