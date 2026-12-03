# Round 26：站内播放稳定性根治 + 清晰度切换

## 一、两个问题的根因

### 1. 连续点开第二场（费耶诺德 vs 波尔图，matchId 6106307）弹「暂无法站内播放」

**根因：6s 抓取超时对 435KB 的 hoofoot 详情页太紧，且生产机到 Cloudflare 的跨境链路波动极大。**

| 证据 | 数据 |
| --- | --- |
| 生产 `GET /api/highlights/stream?pageUrl=…feyenoord…` 第一次 | **6.88s** → `{"ok":false,"reason":"fetch_failed"}` |
| 同一请求立即重试 | **5.39s** → ok，preferred `b8n3nfucv03k`（另有 S-EXT ES、SH） |
| Mac 直连详情页 5 次（435,516B） | 5.76 / 3.71 / 8.02 / 11.04 / 6.59 s → 2/5 超旧 6s |
| token 位置 | `data-token="r2:` 首现于未压缩偏移 **239,521**，3 个 token 集中在 239k–240.5k，gzip 全页仅 80,255B |
| 阿里云服务器抓同页 | 5 次 25s 尝试只收到 35–62KB（gzip）；一次 60s 尝试 **0 字节 TTFB=0**；偶尔 20s 收 392KB |
| 旧代码生产基线抽检 12 场 | **3 场 fetch_failed**（6106243 / 6106256 / 6106325，均为 Champions League） |

结论：不是冷却锁、不是加密、不是版本失效，而是「单次 6s 全量读」在跨境链路上必然随机失败。

### 2. 缺少清晰度切换

上游 `master.m3u8` 本身提供 4 档（1080p / 720p / 480p / 360p，实测 BANDWIDTH 9.78M / 5.46M / 1.81M / 1.14M），前端此前只用 hls.js 默认自适应，没有暴露档位给用户。

## 二、修法

### 后端（`lib/sources/hoofootStream.ts`）

1. **三次抓取 + 退避**：首次 20s → 退避 0.6s → 10s → 退避 1.4s → 12s；4xx/5xx/网络错误/body 流中断都触发下一次。三次全失败才 `fetch_failed`，且**不写负缓存**（下次仍会重抓）。
2. **流式早停**：`getReader()` + `TextDecoder` 边读边数 `data-token="r2:`，凑够 3 个或读到 300,000 字符立即 `reader.cancel()`（实测 Mac 0.8–2.1s 即可拿到全部 token，而不是 2.17s 全量）。无视频页（341KB、0 token）不会被 300KB 规则误伤。
3. **版本可播性回退**：按 `EXT > S-EXT > 含 EXT 非本地 > 含 EXT 本地 > 其它` 排序后，依次用 `GET master.m3u8` + `Range: bytes=0-0` 探测（2.5s 超时）：
   - `200/206` → 选它作 preferred；
   - `404/410` → 试下一个，全部 404 → `no_playable_variant`（附 variants）；
   - `401/403` → 视为 Worker 白名单拒绝（不是视频坏了），跳过探测、按原优先级返回，接口仍 `ok:true`；
   - 超时/网络错误/5xx → best-effort 视为可播（阿里云到 CF 的探测本身可能 12s 无响应）。
4. 缓存：成功结果写 SQLite `match_highlight_streams`，30 天有效；命中路径不探测，保持 <100ms。

### 前端（`components/match/HighlightPlayer.tsx`）

1. `MANIFEST_PARSED` 读 `hls.levels`，按高度降序去重（同高度保留最高码率）生成「自动 + 实际档位」，点击实时 `hls.currentLevel` 切轨（不中断播放）。
2. 偏好写入 `localStorage["of:hl-quality"]`（`auto` 或 `"720"` 等），下次打开其他比赛自动沿用；档位不存在时回落 auto 且不覆写旧值。
3. Safari/iOS 原生 HLS（`canPlayType` 非空）自动隐藏胶囊；单档或未拿到 levels 也不渲染、不留空位。
4. **布局**：胶囊放在 16:9 舞台**外面**、与右下角「来源：Hoofoot」同一行（左侧胶囊、右侧来源），因此不再压缩视频画面、也不遮挡原生控制条。

## 三、生产实测

### 1. 费耶诺德 vs 波尔图（修复目标场次）

- 页面 `https://onefootball.bwin369.fun/match/6106307`：`data-hl-state="playing"`、`readyState=4`、`duration=630s`、`currentTime` 持续前进（0.76 → 2.08s）、`paused=false`。
- 清晰度胶囊 5 项：自动 / 1080p / 720p / 480p / 360p，均 23px 高；点击 1080p 后 active 切到 1080p、播放不中断（时间继续走）、`localStorage["of:hl-quality"]="1080"`。
- 几何：舞台 760×457（视频区 758×426 + 信息行 31），胶囊 y=740 与来源行 y=744 同行；来源行右缘 1093 = 舞台右缘；`documentElement.scrollWidth 1425 ≤ innerWidth 1440`（无横向溢出）。
- 截图：`docs/round-26/fix/play-quality-{light-1440,dark-1440,mobile-390}.png`、`play-quality-1080-selected-1440.png`。

### 2. 偏好持久化（换一场验证）

在 `/match/6106259`（阿森纳 vs 多特）打开前预置 `of:hl-quality="720"` → 播放后 active = **720p**、`store="720"`、`readyState=4`。

### 3. 批量抽检（只读脚本 `scripts/probe-hl-stream.mjs`）

| 轮次 | 场次 | 结果 |
| --- | --- | --- |
| 修复前（旧代码，生产） | 12 场 | ok 9 / **失败 3**（均 `fetch_failed`） |
| 修复后（生产，第一批） | 12 场 | **ok 11 / 失败 1**（6106256 连续两次 11.0s/10.5s 连接被重置） |
| 加第三次重试后（生产，第二批） | 10 场 | **ok 10 / 失败 0**；冷启动样本 Hull City vs Brighton **8.36s** 成功，其余缓存命中 32–125ms |

- 全部 22 场 preferred 均为 `EXT` 版本，Worker `master.m3u8` 均 200/206（401/403 为 0）。
- 失败全部是跨境抓取失败（`fetch_failed`），**没有发现加密 / 无源 / 版本全 404 的场次**。
- 注入测试（master 全 404）→ `no_playable_variant` 且带 4 个 variants；Worker 403 → `ok:true` 按优先级回退。

### 4. 门禁

- 本地 `ACCEPT_BASE=http://127.0.0.1:3101 node scripts/accept.mjs` → **38/38（76.2s）**。
- 生产 `ACCEPT_BASE=https://onefootball.bwin369.fun node scripts/accept.mjs` → **38/38（76.5s）**。

## 四、上线记录

- 代码 commit `ab7fbdb`（超时/重试/早停/版本回退 + 清晰度胶囊 + 布局收口）→ `BUILD_ID=wAsqc32cfPGNwY_55Jze8`。
- 追加 commit `993f37a`（第三次重试 + 退避）→ `BUILD_ID=ydqMFS-erlmMScjgq5Zu7`；`bash scripts/deploy.sh --local-build` 两次均成功，远端 BUILD_ID 与本地一致。

## 五、已知限制

1. **首次冷启动仍可能等 8–20s**（等待时显示「正在准备播放…」）：根因是阿里云 ↔ Cloudflare 跨境链路，非代码问题；缓存命中后 <100ms。后续可选优化：卡片进入视口时预热（`?warm=1`）或对热门场次夜间预解析。
2. 服务器侧对 Worker 的可播性探测常超时（12s 无响应），此时按「未知 → 可播」处理，只影响能否跳过坏版本，不影响播放。
3. 清晰度胶囊在 390×844 下换行成两行（44px 高），属于极窄屏取舍；未引入横向溢出。
4. 本批次抽检里多数场次已有缓存，冷启动样本有限（Hull City 8.36s 为唯一冷样本）。

## 六、改动文件

| 文件 | 变更 |
| --- | --- |
| `lib/sources/hoofootStream.ts` | +327 行：三次重试 + 退避、流式早停、版本探测与回退 |
| `lib/highlights.ts` | +16 行：失败分支可选 `variants`、reason 枚举注释 |
| `app/api/highlights/stream/route.ts` | 仅注释（逻辑未改） |
| `components/match/HighlightPlayer.tsx` | +224 行：清晰度胶囊、偏好持久化、Safari 隐藏、底部信息行 |
| `components/match/HighlightCard.tsx` | 来源标注移入播放器底部信息行（传 `sourceLabel`） |
| `scripts/probe-hl-stream.mjs` | 新增：只读批量抽检脚本 |
