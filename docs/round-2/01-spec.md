# Round 2 需求书 v1.1

> 第 1 棒（需求指令官）· 2026-11-11 · 基线自 `docs/round-1/00-closure.md` §六 升级
> **本文所有数字都是本次亲自跑出来的**，命令与输出见 §一-0、§三 各条「实测」。没实测的断言不写进本文。
> 环境：dev server :3000（pid 15874，未重启）；`html.class = "dark"`（实测，本轮所有对比度均在暗色下测量）；探针 1280×900，settle 2500ms。

**本轮只做三件事**：R2-1 基线更正、R2-2 `scripts/accept.mjs`、R2-3 三项图形修复。其它一律进 §四「本期不做」。

---

## 一、上轮遗留的裁定与更正（B2 / B8 的正确口径）

### 1.0 复验证据（本次实测，非引用）

| # | 命令 | 输出 | 含义 |
| --- | --- | --- | --- |
| e1 | `probe /players/1071179/career` 取 `polyline.points` | `n=66`，`x: 34→314`，步长 `stepMin 4.30 / stepMax 4.31`，`uniqueSteps=2` | 横轴**按索引等距**，66 点全部 4.3 一格 |
| e2 | `GET /api/fm/data/playerData?id=1071179` 算峰值位置 | 峰值 `2021-10-31 / €50.25m`，真实时间占比 `26.83%`，索引占比 `6.15%`；相邻间隔 `4–184 天`，`11 种` | 曲线把「早期」压缩了 **4.4 倍** |
| e3 | `probe /players/1071179/stats` 取球场线与底色 | `stroke rgb(56,56,56)` / `fill rgb(47,47,47)` | 对比 **1.14:1**（WCAG 非文本要求 3:1） |
| e4 | 同页 13 个 `circle[data-p8=shot]` | `r 4.04–6.20`，`opacity 0.55/1`，两两 `d<r_i+r_j` 的 **25 对 / 78 对**，最小中心距 **1.23**（半径和 8.08，比值 **0.15**）；`data-goal=true` 的下标 `4,7,12`，非进球最大下标 `11` | 13 个点糊成一团，且 2 个进球点被后画的非进球点盖住 |
| e5 | `probe /match/6420192/lineups` 取 `.fm-pitch` 边框 | 底色 `rgb(15,122,74)`；线 `white/35` → **1.94:1**，`white/30` → **1.76:1** | `LineupPanel` 球场线同样不达标 |
| e6 | 临时把 `[data-p8=tabs]` 的 `top` 改成 `0` 再滚 1200px | `tabTopAfter=0`、`hitAt_10 = A（tab 链接）`、`header.top=-385` | **B2 的新口径可达**，且 header 本来就会滚走，`top:56` 是在补一个不存在的遮挡 |
| e7 | 串行点 `/players/1071179/matches` 的 chips | 初始 `8 行 / 7 chips / 显示全部 46 场` → Ligue 1 `8 行 / 显示全部 10 场` → 展开 `10 行` → Bundesliga `8 行 / 显示全部 19 场` → 展开 `19 行` | 现实现**完全符合** §3.3 的更正口径 |

### 1.1 B2（顶栏）——**更正：删掉 54–58px 这个数字**

- **作废**：「滚 900px 后 `tabs.top ∈ [54,58]`」。这个数字是上轮把「sticky 生效」误编码成具体值，反而锁死了正确修法（`PlayerTabs.tsx:34` 写死 `top: 56`）。
- **新口径（唯一有效）**：
  1. 视口 1280×900，`window.scrollTo(0, 1200)`，settle ≥300ms；
  2. `[data-p8=tabs].getBoundingClientRect().top ≤ 2`；
  3. `document.elementFromPoint(300, 10)` 的命中元素满足 `el.closest('[data-p8=tabs]') !== null`（顶部**不得**露出正文）。
- **修法**：`components/player/PlayerTabs.tsx` 的 `style.top: 56` → `0`。**只改这一处数值**，不要动 `z-30`、不要加新的 sticky 容器。
- 已实测（e6）：改 `0` 后 `top=0`、顶部命中 tab 链接，达标。

### 1.2 B8（比赛筛选）——**更正：删掉「筛 Ligue 1 直出 10 行」**

- **作废**：「筛 Ligue 1 → 10 行」。它与需求正文 S5-3 互斥，且诱导实现写出「`league==='all'` 时直出 19 行」的特例。
- **新口径（唯一有效）**：任何视图（默认 / 任意 chip）都先渲染 8 行；`筛选后条数 > 8` 才出现按钮「显示全部 N 场」，点击后全量；`≤ 8` 无按钮。
- 复验序列（实测 e7，全部通过 → **本轮 B8 不允许改代码**）：
  `全部 → 8 行 + "显示全部 46 场" → 46 行`；`Ligue 1 → 8 行 + "显示全部 10 场" → 10 行`；`Bundesliga → 8 行 + "显示全部 19 场" → 19 行`；`chips = 7`。

### 1.3 连带更正：闭环书 §6-3 给的球场修法**本身不达标**（我的错，一并改）

闭环书建议「球场线改 `--fm-ink-4` + `opacity .35`」。我算了：

| 方案 | 暗色实测 | 判定 |
| --- | --- | --- |
| 现状 `--fm-line` #383838 on `--fm-hover` #2f2f2f | **1.14:1** | ✗ |
| 闭环书建议：`--fm-ink-4` #7d7d7d @ opacity .35 → #4a4a4a | **1.51:1** | ✗ **建议错** |
| `--fm-ink-4` @ opacity 1 | 3.25:1（亮色 3.78:1） | ✅ 贴线 |
| **`--fm-ink-3` @ opacity 1（采纳）** | **5.06:1**（亮色 4.48:1） | ✅ 有裕度、两主题单 token 通吃 |
| `LineupPanel` 现状 `white/30`、`/35` on #0f7a4a | 1.76 / 1.94:1 | ✗ |
| `LineupPanel` 改 `var(--fm-ink)`（暗 #ededed / 亮 #1a1a1a） | **4.60 / 3.23:1** | ✅ |

→ **R2-3③ 的指定修法改为 `--fm-ink-3`（灰底球场）与 `var(--fm-ink)`（绿底球场），不透明度一律 1**。禁止再出现 `opacity < 1` 的线条（半透明会把对比度直接打回 1.5:1）。

---

## 二、新基线指标（可量化、可脚本判定）

上轮教训是「验收指标一旦是可直接编码的数字，就会取代需求」。本轮所有指标都设**两个面**：`用户看到什么`（因）+ `脚本读什么`（果）。脚本读数是护栏，不是需求。

### 2.1 G1 时间序列等比性（新增，最高优先）

| 编号 | 指标 | 判定式 | 阈值 |
| --- | --- | --- | --- |
| G1-a | 横轴按真实日期线性排布 | 对每点 `i`：`|(x_i−x_0)/(x_n−x_0) − (t_i−t_0)/(t_n−t_0)|` | `≤ 0.005` |
| G1-b | 不得退化为索引等距 | `round(x_i−x_{i−1}, 2)` 的去重个数 | `≥ 30`（当前 2） |
| G1-c | 峰值位置 | `(x_peak−x_0)/(x_n−x_0)` | `∈ [0.25, 0.29]`（真值 0.2683） |
| G1-d | 悬停按日期命中 | 指针落在绘图区 26.8% 处 → tooltip 月份 | `= 2021-10` |

> `x_0 / x_n` 从 polyline 首末点读，`t_0 / t_n` 从 `/api/fm/data/playerData` 读 —— 脚本**不写死** 34 / 314 等常量。
> G1-b 是 G1-a 的反向护栏：防「按日期算了一遍又 fallback 回索引」却被 G1-a 放过（不会放过，但成本几乎为零）。

### 2.2 G2 非文本对比度

统一规则：`对比度 ≥ 3.0:1`，取 **线条实测色 vs 球场实测底色**，半透明先按 `α` 合成到实色再算。范围两处：

| 编号 | 位置 | 取样 | 过渡值 |
| --- | --- | --- | --- |
| G2-a | `PitchPanel` SVG 球场线（`components/player/PitchPanel.tsx:26`） | `g[stroke] > line` 的 `stroke` vs 首个 `rect` 的 `fill` | 1.14 → `--fm-ink-3` = 5.06 |
| G2-b | `LineupPanel` 球场边框（`components/match/LineupPanel.tsx:180-194`） | `.fm-pitch` 内所有 `div` 的 `border*Color` vs `.fm-pitch` 背景 | 1.76 / 1.94 → 4.60 |

亮度用 WCAG 相对亮度（`0.2126R+0.7152G+0.0722B`，sRGB 线性化），脚本内置，不引依赖。

### 2.3 G3 射门点可分辨

| 编号 | 指标 | 判定式 | 阈值 |
| --- | --- | --- | --- |
| G3-a | 半径区间 | `r = clamp(1.3 + √xG × 2.4, 1.3, 2.6)` | 全部 `r ∈ [1.3, 2.6]`（现 4.04–6.20） |
| G3-b | 不糊团 | 对全部 78 对：`d ≥ 0.85 × (r_i + r_j)` | 违反对数 `= 0`（现最小比值 0.15、25 对重叠） |
| G3-c | 有边界 | `stroke-width ≥ 0.4`，且 `描边色 vs 自身填充色` 对比 `≥ 3:1` | 全点满足 |
| G3-d | 不叠糊 | 非进球点 `opacity ≥ 0.85`；进球点 `= 1` | 现 0.55 |
| G3-e | 进球不被盖 | 所有 `data-goal=true` 节点在 DOM 中**晚于**所有非进球节点 | 现 4、7 早于 11 |
| G3-f | 信息不丢 | 按 `xG` 升序排序后 `r` 单调不减 | 严格单调不减 |
| G3-g | 位置不被伪造 | 每点 `(cx,cy)` 与原坐标位移 `≤ 3.0` svg 单位（≈14px） | 实测松弛只需 1.43 |

> G3-a/g 是配套的：半径从 ~4.5 降到 ~2.0 后，密集区才有空间；G3-g 允许做确定性去重叠，但**位移上限写死**，防止用「随机散开」伪造数据。
> 我按 G3-a/b/g 在 Node 里预演过一遍（13 点、迭代 400 次）：收敛，最小比值恰 `0.85`，最大位移 `1.43`，`r ∈ [1.64, 2.54]`。**断言可成立，不是拍脑袋。**

### 2.4 G4 数据与文案一致性（沿用上轮，固化进脚本）

脏字符集固定 6 个 token：`undefined / NaN / [object Object] / null / €NaN / Infinity`，在 6 个 fixture URL 的 `body.innerText` 上计数，期望 `0`（实测当前 `0`）。

---

## 三、需求清单

### R2-1 需求基线 v1.1（本文件）

| 项 | 内容 |
| --- | --- |
| 做什么 | ① B2 改「吸附 top ≤ 2 + 顶部无正文露出」，删除 54–58；② B8 改「任意视图先 8 行 + >8 给按钮」，删除「Ligue 1 直出 10 行」；③ 更正闭环书 §6-3 的错误修法（见 §1.3）；④ 新增 G1/G2/G3 三组图形可读性硬指标；⑤ A3 色值正则扩到 `#[0-9a-fA-F]{3,8}\|text-white\|bg-white\|rgba?\(\|hsl\(`；⑥ 作废 S5-5 死文案（不计入验收） |
| 位置 | `docs/round-2/01-spec.md`（本文件，已就位） |
| 验收 | 上述 6 项全部落在本文；**逐条对照表**：每条验收断言都能在正文里找到依据，且没有任何一条与正文冲突（见 §五 表尾「口径自检」三行） |

**本轮不新增任何一次「重跑整轮」的需求。** R2-1 是文档交付，0 行代码。

---

### R2-2 `scripts/accept.mjs` —— 一条命令出 PASS/FAIL

**做什么**：单文件 ESM，零新依赖，只复用 `scripts/probe.mjs`（Electron 内核已在 `~/.cache/qa-shot/`）。把 §五 的 30 条断言固化，输出表格 + `exit code`，CI 可直接用。

**必须满足的形态**（逐条可判）：

1. **入口**：`node scripts/accept.mjs`，无参数即全跑；`--only=ID,ID` 跑子集；`--verbose` 打印每个 metric 的原始 JSON 与它执行的 probe 命令；`--self-test` 见第 7 点。
2. **输出格式**（列宽固定，便于肉眼看）：
   ```
   ID    RESULT  EXPECT               ACTUAL               SAMPLE
   E2    PASS    maxΔratio<=0.005     0.0000               /players/1071179/career
   ...
   SUMMARY  pass=30 fail=0  耗时 63.4s  exit=0
   ```
3. **退出码**：`0` 全 PASS；`1` 有 FAIL；`2` 环境不可用（dev server 连不上 / 找不到 Electron 内核 / probe 超时）——`2` 必须打印一句可执行的修复建议。
4. **探针预算**：全跑 `probe.mjs` 调用 **≤ 9 次**（当前单次 7.0s）。做法是一次 eval 内返回多个 metric；路由码用页面内 `fetch(url,{redirect:"manual"})` 批量取（实测一次拿 15 条）。总耗时：`≤ 150s`（冷）/ `≤ 90s`（热）。
5. **硬编码禁令**：断言的期望值**只能**以常量表形式写在脚本顶部（`const EXPECT = {...}`），禁止 `--update` / 快照文件 / 读环境变量覆盖期望值。数字是护栏，不能被实现方重写。
6. **失败信息必须可执行**：每条 FAIL 打印 `期望 / 实际 / 样本 URL / 复现命令`，例如
   `FAIL G2-a 线/底对比 1.14 < 3.0 — node scripts/probe.mjs /players/1071179/stats '...'`
7. **自证能红**（闭环书 §6-2 的硬要求）：`node scripts/accept.mjs --self-test` 在内存里把 `EXPECT.bars` 由 41 改成 40（不改脚本文件），重跑 B5，**必须** `exit 1`；否则打印「自检失败：护栏不灵敏」并 `exit 1`。
8. **不改产品代码**，不写 `/tmp` 以外的文件。

**固化的数字表**（全部为本次实测值，脚本照抄）：

| 键 | 值 | 样本 |
| --- | --- | --- |
| `bars` / `groups` | 41 / 5 | `/players/1071179/stats` |
| `bars6` / `groups6` | 43 / 6 | `/players/534670/stats`（含 `group-physical_metrics`） |
| `shots` / `goals` | 13 / 3 | `/players/1071179/stats` |
| `keeperShots` | 56 | `/players/1200984/stats` |
| `heatCells` | 186 | `/players/1071179/stats`（点「热区」后） |
| `matchRows` / `chips` | 8 / 7 | `/players/1071179/matches` |
| `expandAll` / `expandL1` / `expandBL` | 46 / 10 / 19 | 同上，逐级展开 |
| `seasonRows` / `dupSeason` | 9 / 2（`2023/2024`） | `/players/1071179/career` |
| `mvPoints` | 66 | 同上 polyline |
| `keyStats` | 8 | `/players/1071179` |
| `routes200` | 7 条 URL | 见 §五 B1 |
| `routes404` | 4 条 URL | `999999999 / abc / 0 / -1` |
| `dirty` | 0 | 6 fixture |
| `pitchContrast` | ≥ 3.0 | 2 处 |
| `minPairRatio` | ≥ 0.85 | 13 点 78 对 |
| `maxΔratio` | ≤ 0.005 | 66 点 |

---

### R2-3 三项图形修复

#### R2-3① 身价曲线横轴按真实日期

| 项 | 内容 |
| --- | --- |
| 做什么 | `MvChart` 的 `xs(i)` 改为按时间戳线性映射：`x = PAD.l + ((t_i − t_0)/(t_n − t_0)) × (W − PAD.l − PAD.r)`；`area` / `polyline` / hover 竖线 / 游标点全部改用同一个 `xs`；**指针 → 点**的映射由 `round(ratio×(n−1))` 改为「取日期比例最接近的点」 |
| 位置 | `components/player/MvChart.tsx:30`（`xs`）、`:33-37`（line/area）、`:150-152`（hover 反查） |
| 边界 | `t_n === t_0` 或日期不可解析 → 回落索引等距、不得抛错（防御分支，**不计入验收**）；`pts.length < 2` 继续 `return null` |
| 验收 | E1 `polyline` 点数 `= 66`；E2 `max|Δratio| ≤ 0.005`；E3 峰值占位 `∈[0.25,0.29]`（现 0.0615）；E4 x 步长去重 `≥ 30`（现 2）；E5 指针落 26.8% → tooltip `2021-10`（现命中索引 17 ≈ 2022-11） |

#### R2-3② 射门点可分辨

| 项 | 内容 |
| --- | --- |
| 做什么 | ① 半径 `r = clamp(1.3 + √xG × 2.4, 1.3, 2.6)`；② 每个点加 `stroke = var(--fm-card)`、`strokeWidth = 0.45`、`strokeOpacity = 1`；③ 非进球 `opacity 0.55 → 0.85`；④ 绘制顺序：非进球先、进球后（`visible` 排序后再 map）；⑤ 对 `d < 0.85×(r_i+r_j)` 的点对做确定性排斥松弛，单点累计位移上限 `3.0` |
| 位置 | `components/player/PitchPanel.tsx:188-214`（`visible.map`） |
| 不做 | 不改坐标数据源（`s.x/s.y` 仍是上游值，位移只发生在绘制层且 ≤3.0）；不动门将分支的 chip 逻辑 |
| 验收 | G3-a 半径 `∈[1.3,2.6]`；G3-b 违反对数 `= 0`、最小比值 `≥ 0.85`（现 0.15 / 25 对）；G3-c 描边 `≥0.4` 且 描边/填充对比 `≥3`；G3-d 非进球 `opacity ≥ 0.85`；G3-e 进球节点全在后；G3-f 半径随 xG 单调不减；G3-g 位移 `≤3.0`；且 B7 的 `13 / 3 / 186` 零回退 |

#### R2-3③ 球场线对比度 ≥ 3:1（两处）

| 项 | 内容 |
| --- | --- |
| 做什么 | ① `PitchPanel` 的 `g[stroke]` 由 `var(--fm-line)` → **`var(--fm-ink-3)`**（`strokeWidth` 0.4 保持不变；`<g fill>` 的中心点/开球点同步换）；② `LineupPanel` 的 `border-white/30`、`border-white/35` → **`var(--fm-ink)`**，`borderWidth` 保持 2px；③ 两者都**不得**再叠加 `opacity < 1` |
| 位置 | `components/player/PitchPanel.tsx:26`、`:38`；`components/match/LineupPanel.tsx:180-194` |
| 不做 | 不改 `app/globals.css` 的 token（白名单外）；不新增语义 token；不动 `ShotMap` 的点（见 §四） |
| 验收 | G2-a `PitchPanel` 线/底 `≥ 3.0`（`--fm-ink-3` = 5.06）；G2-b `LineupPanel` 边/底 `≥ 3.0`（`var(--fm-ink)` = 4.60）；且球场结构（外框/中线/中圈/禁区/小禁区/球门）元素数量不变 |

---

## 四、本期不做

| # | 项 | 理由（含实测） |
| --- | --- | --- |
| N1 | `OverviewPanel` 的 `mv-spark` 迷你走势改日期轴 | 实测取末 12 点按日期重排，最大比例偏差仅 **0.41%**（0.2727→0.2687），低于可感知阈值；改它属加戏 |
| N2 | `LineupPanel` 的 `ShotMap` 圆点重做 | 该处是双队合并视图、尺寸语义不同（`8+xG×26`），且不在闭环书三项之内；本轮只修它的**球场线对比** |
| N3 | `/teams`、`/match`、`/leagues` 的 `typeof id === "number"` 守卫 | 闭环书列为「附加建议、不计入 3 件」，且 `lib/` 侧更合适 —— 本轮不动 |
| N4 | 亮色主题观感调优 | app 实际只跑暗色（`html.class="dark"`）；本轮只保证 token 在两个主题下**数值**都 ≥3:1，不做视觉重设计 |
| N5 | 给图表加新交互（峰值标记、区域缩放、图例点击过滤） | 需求外 |
| N6 | 改 `globals.css` 新增球场专用 token | 白名单外；`--fm-ink-3` 已够用（5.06:1） |
| N7 | 重跑 31 条全量 UAT / 出截图报告 | 本轮是「修 3 处 + 立护栏」，不是重跑整轮；`accept.mjs` 已覆盖回归面 |

---

## 五、验收清单（给 3/4/5 棒逐条勾选）

**跑法**（唯一）：`env -u NODE_OPTIONS npx tsc --noEmit` + `node scripts/accept.mjs` + `node scripts/accept.mjs --self-test`。禁止 `next build`，禁止重启 dev server。

| ID | 断言 | 期望 | 实测（现状） | 谁勾 |
| --- | --- | --- | --- | --- |
| A1 | 白名单：`find app components lib -type f -newermt <T0>`，T0 = 本文件 mtime | 全部命中都在 `components/player/`、`components/match/LineupPanel.tsx`、`app/players/[id]/[[...tab]]/page.tsx`、`scripts/` | ✅ | 3/5 |
| A2 | `env -u NODE_OPTIONS npx tsc --noEmit` | `exit 0` | ✅ | 3/5 |
| A3 | `grep -rnE '#[0-9a-fA-F]{3,8}\|text-white\|bg-white\|rgba?\(\|hsl\(' components/player app/players`（**不含** `LineupPanel`） | `0` 命中 | ✅ 0 | 5 |
| A4 | 同上 + `brand-mid\|navy\|warn` | `0` 命中 | ✅ 0 | 5 |
| B1 | 7 条球员 URL + 4 条负例的状态码 | 7×`200`（`/players/1071179{,'/overview','/stats','/matches','/career','/bogus','/stats/extra'}`）+ 4×`404`（`999999999 / abc / 0 / -1`） | ✅ | 3 |
| B2 | 滚 1200px 后 `[data-p8=tabs].top`；`elementFromPoint(300,10).closest('[data-p8=tabs]')` | `≤ 2` 且 非 `null` | ❌ `56` / `null`（现 top:56） | 3 |
| B3 | `[data-p8=key-stats] [data-p8-item]` 数量 + 标题 | `8` + `2026/2027 · Ligue 1` | ✅ 8 | 3 |
| B4 | `/players/1355526` 正文 | 含「受伤」且含预计回归月份 | ✅ | 3 |
| B5 | `/players/1071179/stats` `[data-p8=stat-bar]` / `[data-p8^=group-]` | `41` / `5` | ✅ 41 / 5 | 3 |
| B6 | `/players/534670/stats` 同上 + 英文泄漏词 10 个 | `43` / `6`，泄漏 `0` | ✅ 43 / 6 / 0 | 3 |
| B7 | `/players/1071179/stats` `[data-p8=shot]` / `[data-goal=true]` / `[data-p8=heat-cell]` | `13` / `3` / `186` | ✅ 13/3/186 | 3 |
| B8 | `/players/1071179/matches` 序列 | 初始 `8`+`显示全部 46 场`；Ligue 1 `8`+`10`→`10`；Bundesliga `8`+`19`→`19`；chips `7` | ✅ 全通过 | 3 |
| B9 | `/players/1071179/career` | `season-row=9`、`2023/2024` 占 `2` 行、`mv-chart=1` | ✅ 9 / 2 / 1 | 3 |
| B10 | 同页文案 | 含 `€10.4m`、`峰值 €50.3m（2021-10）`、`66 次记录` | ✅ | 3 |
| C1 | `/players/2141047/stats` | `stats-empty=1`、`pitch=0` | ✅ 1 / 0 | 3 |
| C2 | `/players/1681822/career` | `200`（非 500） | ✅ 200 | 3 |
| G4 | 6 个 fixture 的 `innerText` 脏字符 | `0` | ✅ 0 | 3 |
| G2-a | `PitchPanel` 线/底对比（暗色） | `≥ 3.0` | ❌ **1.14** | 4 |
| G2-b | `LineupPanel` 边框/底对比（暗色） | `≥ 3.0` | ❌ **1.76 / 1.94** | 4 |
| G3-a | 13 点半径 | 全部 `∈ [1.3, 2.6]` | ❌ 4.04–6.20 | 4 |
| G3-b | 78 对最小 `d/(r_i+r_j)` | `≥ 0.85`，违反对数 `0` | ❌ 0.15 / 25 对 | 4 |
| G3-c | 描边宽 + 描边/填充对比 | `≥0.4` 且 `≥3.0` | ❌ 无描边 | 4 |
| G3-d | 非进球 `opacity` | `≥ 0.85` | ❌ 0.55 | 4 |
| G3-e | 进球节点 DOM 次序 | 全在非进球之后 | ❌ 4、7 在前 | 4 |
| G3-f | 半径随 xG 单调不减 | `true` | ✅（现公式单调） | 4 |
| G3-g | 单点位移上限 | `≤ 3.0` svg 单位 | ✅（0，未位移） | 4 |
| E1 | `/career` polyline 点数 | `66` | ✅ 66 | 4 |
| E2 | 66 点 `max|Δratio|`（日期 vs 渲染） | `≤ 0.005` | ❌ **0.207** | 4 |
| E3 | 峰值点占绘图区宽度 | `∈ [0.25, 0.29]` | ❌ **0.0615** | 4 |
| E4 | x 步长去重个数 | `≥ 30` | ❌ 2 | 4 |
| E5 | 指针落 26.8% → tooltip | `2021-10` | ❌ 约 `2022-11`（索引 17） | 4 |
| F1 | `node scripts/accept.mjs --self-test` | `exit 1` + 打印「自检：拦到 bars 40 ≠ 41」 | — | 5 |
| F2 | `node scripts/accept.mjs` 全跑 | `pass=30 fail=0`，`exit 0`，耗时 `≤150s` | — | 5 |

**口径自检（勾选前必读）**

1. B2 断言里**不再出现 54–58**；B8 断言里**不再出现「Ligue 1 = 10 行」**。
2. 本轮无任何一条断言要求「改 `lib/`、`globals.css`、`layout.tsx`、`components/layout/`、`app/api/`」。
3. 三条图形断言的期望值（5.06 / 4.60 / 0.85 比值 / 1.43 位移）都是**先在本机算出来再写进来的**，没有一条是「希望它成立」。

**第 3/4/5 棒的分工**

- 第 3 棒（实现）：只改 `MvChart.tsx`、`PitchPanel.tsx`、`PlayerTabs.tsx:34`、`LineupPanel.tsx:180-194` 四个文件；交付后自跑 A1/A2 + B1–B10 + C1/C2 + G4。
- 第 4 棒（审计）：写 `scripts/accept.mjs`，跑 G2/G3/E 全组；**必须**用自己的脚本抓出「改前 5 红、改后全绿」的对照，不许只看绿。
- 第 5 棒（门禁）：`--self-test` 必红、`tsc` 必 0、A1 白名单必清、F2 全绿；任一不满足即打回。
