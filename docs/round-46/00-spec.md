# Round 46 Spec：hoofoot 集锦流「浏览器解析器」（服务端无头 Chromium）

> 状态：实施中（未上线）。本文件是实施/Review/验收的唯一契约来源。

## 1. 背景（为什么必须换解析方式）

Hoofoot 于 2026-12-02 改版：详情页 `<button data-token="r2:<videoId>">` 改为**密封 token**
`data-token="r2s:<seal>"`（另有 `us:` 变体）。真实 videoId 只能由站点 `hf-enc.js` 在浏览器内
过 Cloudflare Turnstile（sitekey `0x4AAAAAAFDjkHovvEY0dBDL`）后调 `/api/resolve?r=<seals>`
换取；服务端直接请求返回 `401 {"check":"0x4AAAAAAFDjkHovvEY0dBDL"}`。

因此原 `lib/sources/hoofootStream.ts` 的 `VIDEO_TOKEN_RE` 匹配不到 token → `no_video` →
前端「暂无法站内播放」。已有 30 天缓存里的旧 videoId 也已被上游删除（Worker 404）。

**已实测确认**：阿里云生产机上的 headless Chromium（133.0.6943.141）配合「与内核一致的 UA +
`--disable-blink-features=AutomationControlled`」可以通过挑战，`HFEnc.checkedGet()` 在
11–18s 内返回新 videoId；同一 videoId 在 Worker `hl.bwin369.fun` 上 `master.m3u8` 200。

## 2. 目标与非目标

目标：
1. 纯服务端（阿里云）离线任务：用 headless Chromium 为**已匹配到的 hoofoot 集锦页**解析出
   当前可用的 videoId，写入 `match_highlight_streams`（复用现有 30 天缓存与 Worker/播放器，
   前端零改动）。
2. 缓存失效自愈：缓存行的 videoId 上游 404 时自动重解析；定期刷新 `updated_at` 保持 30 天
   TTL 滚动，避免「过期后才现查」。
3. 由服务器 cron 周期执行（默认 20 分钟），把新出现/已失效的集锦补齐；**不在用户请求路径**。
4. 全部代码可在本机开发/单测/构建，运行时只依赖服务器：`/usr/local/node24/bin/node`
   （node:sqlite + 全局 WebSocket）、`/usr/bin/chromium-browser`（Chromium 133）。

非目标：
- 不改前端播放器、Worker、Nginx、SQLite 表结构；不新增 npm 依赖。
- 不做 `/api/highlights/stream` 的同步浏览器解析（避免拖慢/放大请求）；该接口仍走
  「缓存命中 → 服务端 GET 解析（当前仅对旧格式有效）→ 降级外链」。
- 不绕过任何登录/会员/DRM；只解析 hoofoot 公开页面自身允许浏览器执行的解析接口。

## 3. 架构

```
cron(*/20) → scripts/resolve-highlight-streams.mjs（node24，服务器）
   ├─ 读 .data/onefootball.db（node:sqlite）
   ├─ 选候选：match_highlights.payload.matched=1 的 hoofoot 页
   │    - 无缓存行 → 待解析
   │    - 有缓存行且 updated_at 超过 stale（默认 6h）→ 先探活 Worker master
   │         alive → 仅刷新 updated_at；dead(404/410) → 重解析
   ├─ 无头 Chromium（一次进程复用，逐页）：导航 → 等 Cloudflare 挑战通过
   │    → 点击首个 [data-token] → 等 HFEnc.checkInfo().ok → HFEnc.checkedGet('/api/resolve?r=…')
   │    → 得到 videoId 列表 → 逐个探活 Worker master → 组装 variants
   └─ upsert match_highlight_streams(page_url, video_id, variants, updated_at)
```

## 4. 数据契约（不可改）

`match_highlight_streams(page_url TEXT PRIMARY KEY, video_id TEXT NOT NULL,
variants TEXT NOT NULL, updated_at INTEGER NOT NULL)`；
`variants` = `HighlightStreamVariantRow[]` JSON：`{label, videoId, masterUrl}[]`，
preferred 排在第一；`masterUrl = ${NEXT_PUBLIC_HL_PROXY_BASE}/videos/${videoId}/master.m3u8`。
`match_highlights(match_id TEXT PRIMARY KEY, payload TEXT, fetched_at INTEGER, updated_at INTEGER)`，
payload 至少含 `{matched:true, pageUrl:"https://hoofoot.net/full-matches/..."}`。

## 5. 运行契约

- 入口：`node scripts/resolve-highlight-streams.mjs`（Node ≥ 22；生产用 node24 绝对路径）。
- 参数：`--limit N`（默认 6）| `--stale-hours H`（默认 6）| `--db PATH` | `--dry-run` |
  `--force`（忽略 fresh 判断，强制检查）| `--timeout-sec S`（单页预算，默认 75）。
- 环境：`NEXT_PUBLIC_HL_PROXY_BASE`（缺失时依次尝试脚本目录 `.env.local`；再缺 → 退出码 1，
  不写库）；`HL_RESOLVER_CHROME`（浏览器路径覆盖）；`HL_RESOLVER_HEADFUL=1`（本机调试）。
- 互斥：脚本内 `.data/hl-resolver.lock`（原子创建；持有者 pid/host；stale 30 分钟自动回收）。
- 输出：stdout 单行 JSON `{ok, scanned, fresh, repaired, resolved, failed, elapsedMs, rows}`；
  stderr 诊断日志；退出码 0 = 跑完（含部分失败），2 = 前置条件失败（无浏览器/无 env）。
- 每次最多处理 `limit` 个需要动作的页；中断安全（逐页写库，不依赖进程内存）。

## 6. 失败与降级

| 情况 | 行为 |
|---|---|
| 浏览器缺失/启动失败 | 退出码 2，不改库 |
| 单页导航/挑战超时 | 该页记 failed，继续下一页；不写库 |
| `/api/resolve` 返回 ids 为空/解析失败 | 重试 1 次（重载页面）；仍失败记 failed |
| 所有 id 在 Worker 上均 404/410 | 记 failed，**不写库**（避免坏缓存） |
| 部分 id 可播 | 按 EXT 优先级取 first playable 为 preferred，仍然写库 |
| 运行中浏览器崩溃 | 重启浏览器，失败计数 +1，继续 |
| DB 写失败 | 记 failed，继续；退出码仍 0（日志可查） |

## 7. 安全与合规

- 解析本机（阿里云）居民网络出境；不依赖住宅代理；不伪造他人身份。
- 不缓存/不记录 Turnstile token、Cookie、HTML；日志只记 pageUrl（去 query）与 videoId。
- 浏览器以 `--no-sandbox` 在服务器运行（现有部署以 root 跑 node，Chromium 需该参数）；无外网
  下载、无扩展、无用户数据目录（临时目录每次运行创建并删除）。
- 仅用于「我们已获得合法授权/使用的基础数据链路」；不改变版权属性，不下载视频、不转存。

## 8. 测试与验收

- 单测 `scripts/test-hoofoot-resolver.mjs`：env 解析、token 提取/分类、labels 清洗、
  resolve 响应解析、masterUrl 拼接、变体排序、探活状态分类、候选筛选、锁与参数解析。
- 本机真机 E2E：本地 Chrome 158 + 真实 hoofoot 页 → 写 `/tmp` 库副本（不碰 `.data`）。
- 服务器 E2E：部署后 `--limit 2` 手工跑一次（写生产库），再用 `--limit 1` 复跑验证
  fresh 跳过；`pm2 restart` 后 cron 仍能继续（无进程内状态）。
- 线上验收：`/api/highlights/stream?pageUrl=<新集锦页>` 返回 `ok:true`；`/match/<id>` 页面
  「比赛集锦」可播放；旧坏缓存（如 5795538 切尔西）重解析后 200。

## 9. 回滚

脚本是独立文件 + cron，不改运行时代码：回滚 = 停用 cron 行 + 删除
`match_highlight_streams` 中由本脚本写入的行（按 `updated_at` 筛选）即可；应用本身无感。

## 7. 评审后修订（2026-12-03 v2，r46-review PASS_WITH_FIXES 收口）

- 候选规划：改为「stale 缓存优先占半 + 无缓存仅近 21 天终态 + no_video 退避 12h（`.data/hl-resolver-state.json`）」；新增 `--page-url <url>` / `--match-id <id>` 定向修复（绕过候选与退避）。
- 锁：`mkdir .data/hl-resolver.lck` 原子锁，前置检查（env/chrome/db）通过后才获取；owner 进程不存在视为失效锁可回收；只允许 owner 释放。
- 浏览器：CDP 每次 send 带超时 + `Browser.getVersion` 健康检查；单行失败不换浏览器，连续 2 次失败才重启 Chromium。
- 预算：`--timeout-sec` 从 navigate 起覆盖 load/挑战/resolve/probe 全流程（默认 75s）；load 事件先注册再 navigate；无挑战且页面 complete 却无 token → 6s 内返回 `no_video_button`（不计失败），挑战超时单独 `challenge_timeout`。
- 退出码：0=跑完（含单页失败）；2=前置条件失败（env/chrome/db/SQLite/启动）；1=未捕获异常；lock 冲突输出 `{"ok":false,"skipped":true,"reason":"locked"}`。
- summary 字段：`scanned/fresh/backedOff/resolved/failed/skipped/rows[]/dryRun/elapsedMs`（去掉了恒 0 的 repaired）。
- 表结构：`match_highlight_streams` 不存在时按 lib/db.ts 同 DDL 创建（不改变已有结构）。
- cron：`5,25,45 * * * *`（避开整点 prefetch 高峰），安装器修复了「仅本 tag 一行时 pipefail 丢 cron」问题，footer 注释含 `# hl-resolver` 可幂等卸载。
- 已知残留（P1/P2 接受项）：label 与 ids 按 DOM 索引对齐（若顺序不一致只影响显示标签，不影响播放）；`LIKE` 候选查询宽于 `/full-matches/`；状态文件上限 500 条按最近时间截断。
