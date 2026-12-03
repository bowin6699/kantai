# Round 26 追加：清晰度胶囊在真实 Chrome 158 下不显示 + 中国拼音名乱译成乱码

## 一、清晰度胶囊不显示

### 现象
用户在真实 Chrome（`158.0.8127.89`，macOS）硬刷新后播放 Galatasaray vs Aston Villa 等场次：视频有声有画面，但「来源：Hoofoot」左侧完全没有清晰度按钮。Electron 自动化（Chromium 142）与主代理本地验证均复现不出。

### 根因（证据链）
1. Chrome 158 已**内置原生 HLS**：`video.canPlayType("application/vnd.apple.mpegurl")` 返回 `"maybe"`。
2. 旧实现把「原生可播」当作优先路径：`video.src = masterUrl` 直接播，同时 `nativeHls = true`，而 `qualityBarVisible` 里有 `!nativeHls` 条件 → 胶囊按设计被隐藏；同时 hls.js 从未加载，也就没有 `hls.levels`。
3. 生产 chunk 与本地构建逐字节一致（`31in2_szvh9oe.js` sha1 `1a4d…`），BUILD_ID 与 HTML/buildId 一致，16 个 chunk 全 200 → 排除旧构建/旧 chunk。
4. 访问日志：用户 UA 为 Chrome/158，当天多次播放接口 200，但 **hls.js 动态 chunk 请求数全天为 0**；Chrome/131 与 Electron 自动化每次播放都会请求该 chunk。
5. 反向验证：注入 `canPlayType` 返回 `''` 后，同一生产页胶囊立即出现 → 唯一阻塞点就是原生分支。

### 修法（仅 `components/match/HighlightPlayer.tsx`）
- **原生 HLS 只给真 Apple 环境**：`nativeSupport && /Apple/i.test(navigator.vendor)` 才走原生；桌面 Chromium 即使原生可播也优先 hls.js，仅当 `Hls.isSupported() === false` 且原生可播时才回退。
- 选项刷新统一为 `MANIFEST_PARSED + LEVELS_UPDATED + LEVEL_LOADED` 三事件，全部从 `hlsInstance.levels` 实时读取；新增 `qualityOptionsRef`/`selectedQualityRef` 消除闭包旧值；进入播放 800ms 后若选项仍 ≤1 再刷新一次。
- 不再按高度去重：每个 level 保留，`key = level-${levelIndex}`、`data-q` 用稳定标识（`1080`、`1080-3`、`level-N`），同高度第二档起 label 带码率（`1080p·8.0M`），`title` 始终带码率；height 缺失用 Mbps 兜底。
- `qualityBarVisible = playing && !nativeHls && qualityOptions.length >= 2`。
- 新增 `data-hl-levels` 调试属性（= `hls.levels.length`）。

### 生产验证（真实 Chrome 158 + Puppeteer/CDP，1440×900 与 390×844）
| 场次 | 结果 |
| --- | --- |
| `/match/6106339` Galatasaray vs Aston Villa | `playing`、`levels=4`、胶囊 5 项（自动/1080p/720p/480p/360p）、video `native=false`（走 hls.js） |
| `/match/6106307` Feyenoord vs FC Porto | `playing`、`levels=4`、胶囊 5 项；点 1080p 后 `store=1080`、`video 1920×1080`、播放不中断 |
| `/match/6106259` Arsenal vs Dortmund | `playing`、`levels=4`、胶囊 5 项；切档后 `store=auto`、`video 854×480` |
| `/match/5795445`（完赛但无集锦） | SSR 无 `data-hl-stage`、无 hoofoot 引用 |
| `/match/6106421`（未完赛） | SSR 无 `data-hl-stage` |

截图：`docs/round-26/fix/play-quality-chrome158-1440.png`、`play-quality-chrome158-1440-1080.png`、`play-quality-chrome158-390.png`（Chrome 158 实拍，含胶囊与「来源：Hoofoot」）。

## 二、中国拼音名被欧美音译器硬译

### 现象
China U17 阵容/替补出现 `Xu Zhengpeng → 克斯乌·兹亨彭`、`Zhang Junhao → 兹杭·君哈奥`、`Liu Zhisheng → 利乌·兹希曾`、`Shuai Weihao → 舒阿伊·韦哈奥`，主教练 `Bin Ukishima` 被译成「本乌基希马」。

### 根因
`zhPlayer()` 未命中静态词典时直接走 `translitName()` 的欧美音译规则，把汉语拼音当成欧洲姓氏硬拆音节。

### 修法（`lib/zhPlayers.ts` +204 行）
- 新增 `isPinyinName(name)`：ASCII 字母+空格、2–3 段、每段能完全切分为合法拼音音节（约 410 个无调音节）、首段或末段为常见中文姓氏（约 190 个含复姓）、名字 1–2 段且总音节 ≤3；`van/von/de/del/dos/ibn/jr/sr` 等 particle 与 `Ben` 名字位直接否定；连字符/撇号/重音字母一律 false。
- `zhPlayer()` 顺序改为：精确词典 → 教练专条 → **拼音名保留拉丁原名** → 其余音译。
- `ZH_COACHES` 增补 `Bin Ukishima` / `Ukishima Bin → 浮嶋敏`（独立于 `ZH_PLAYERS`，不污染搜索反查索引）。
- 新增 `scripts/fix-pinyin-player-names.mjs`：Node 24 原生 `node:sqlite`，扫描 `players`，`isPinyinName(name)` 且 `zh_name` 命中乱码特征（间隔号「·」为主）时把 `zh_name` 改回拉丁原名；支持 `--dry/--limit/--db`，不更新 `updated_at`。

### 验证
- 全库回归（本地 34,383 名）：拼音命中 512、`zhPlayer` 输出变化 511、**词典命中项变化 0**（英超/西甲/意甲/德甲/法甲 0 命中）。
- 生产 API 实时名单（19 队 505 名）：拼音误判 0、输出变化 0（阿森纳/曼城/切尔西/热刺/利物浦/皇马/巴萨/拜仁/多特/巴黎/尤文/国米/马竞/曼联/勒沃库森/皇家社会/阿贾克斯）。
- 生产页面：`/teams/5966/squad` 与 `/teams/5966/overview` 显示 `浮嶋敏`、`Shuai Weihao`、`Liu Zhicheng` 等拉丁名，`本乌/舒阿伊/克斯乌/兹杭/利乌` 计数全部 0；`/teams/9825/squad`（阿森纳）中文译名无退化（萨卡/厄德高/拉亚/萨利巴/加布里埃尔 均在）。
- 生产库清理：备份后 `node scripts/fix-pinyin-player-names.mjs` → **更新 522 条**；复跑 `--dry` 显示「将更新 0 条」。
- 搜索：`/api/search/local?q=Shuai` 返回 `Shuai Weihao`（中国U17，拉丁名）；`q=浮嶋敏` 命中教练 `Bin Ukishima`。

## 三、上线记录
- 代码 commit `a2c45ce`（`HighlightPlayer.tsx`、`zhPlayers.ts`、`scripts/fix-pinyin-player-names.mjs`）。
- 本地干净构建 `BUILD_ID=hrKwZ29SUBxwFSQNGeH6D`；本地门禁 38/38（81.1s）。
- `bash scripts/deploy.sh --local-build` → 生产 `BUILD_ID=hrKwZ29SUBxwFSQNGeH6D`；生产门禁 **38/38（64.2s）**。
- 生产库 `.data/onefootball.db` 已备份到 `/tmp/onefootball-before-pinyin-*.db` 后清理 522 条乱码 `zh_name`。

## 四、已知边界
- `Hali Long`（菲律宾/美国籍，Long 作姓氏）仍判为拼音，显示拉丁名属可接受代价；`Zihan Gui`、`Shaoziyang Liu`、`Zheng'ao Sun` 等因姓氏表/音节数/撇号规则显示拉丁原名，不会乱码。
- 历史 `news_zh` 与 `articles` 译文缓存不受本次影响；新数据由守卫保证不再写乱码 `zh_name`。
