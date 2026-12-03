# Round 44：iPad 横屏三栏比例修复 + 首页视觉设计微调

> 范围：只动三栏**比例**与首页视觉 token/局部样式，不改三栏结构、不改队徽、不改数据与交互逻辑。
> 基线：`f9fef68`（Round 43 收尾）。生产 BUILD_ID：待部署回填。

## 1. 需求与根因

### 1.1 iPad 横屏中间列过窄（lg 断点）

三栏栅格定义在 `components/home/HomeClient.tsx`：

```text
[212px, minmax(0,1fr), clamp(368px, 25%, 430px)]
```

右栏 `clamp(368px, 25%, 430px)` 在 1024–1279px（lg 断点、iPad Pro 10.5 横屏 1112px 可视宽）下，25% 的实际值低于 368px 下限 → 被强制拉到 368px，中栏只剩约 412px（1112 视口实测）。

### 1.2 首页视觉微调

按设计定稿的精确色值/字号/字重实现「今日焦点」横幅数字层级、比赛列表信息层次（比分/联赛名/状态 chip）与暗色模式直播 chip 可读性。

## 2. 实现

| 文件 | 改动 |
| --- | --- |
| `components/home/HomeClient.tsx` | 栅格改为 `lg:grid-cols-[212px_minmax(0,1fr)_clamp(280px,25%,430px)] xl:grid-cols-[212px_minmax(0,1fr)_clamp(368px,25%,430px)]`；首屏统计区改为「数字行 + 脉冲点」，去掉内联色值 |
| `app/globals.css` | 新增 `--garnet-bright / --garnet-bright-dark`、直播/完场 chip token；头卡 `::before` 换为左深右透精确渐变；新增 `.fm-hero-stat-num--live/--idle/--comps`、`.fm-hero-pulse-dot`（2s 呼吸）；新增 `.score-pill--list`（桌面 19px/800）；新增 `.status-chip` 系列（桌面 chip，移动端保持纯文字） |
| `components/match/MatchRow.tsx` | `StatusCell` 直播/完场改为 chip（带 `data-status-chip` 观测钩子）；桌面 `ScorePill` 加 `score-pill--list` |
| `components/match/LeagueSection.tsx` | 联赛名颜色 `--fm-ink-4`、字重 500 |

## 3. 边界合约（断点）

| 视口宽 | 生效右栏规则 | 右栏下限 | 中栏 |
| --- | --- | --- | --- |
| < 1024（移动/平板竖屏） | 单栏，无栅格 | — | 全宽 |
| 1024 ≤ w < 1280（lg） | `clamp(280px, 25%, 430px)` | **280px** | 1fr（自动变宽） |
| w ≥ 1280（xl） | `clamp(368px, 25%, 430px)` | **368px（与旧版一致）** | 1fr |

- 验证边界：1279px 仍是 lg（右栏 <368）；1280px 起进入 xl（右栏 =368）。桌面回归脚本对 1112 / 1279 / 1280 / 1440 四个宽度断言。
- 左栏 212px、三栏结构、`gap-6` 均未改动。

## 4. 规格对照（设计定稿 → 实现）

| 项 | 规格 | 实现位置 |
| --- | --- | --- |
| 「正在进行」数字 | `#ff6f8f` / 30px / 800 | `.fm-hero-stat-num--live`（`--garnet-bright`） |
| 脉冲圆点 | 8px / 2s / `0 0 0 0 rgba(255,111,143,.55)` → `0 0 0 8px transparent` | `.fm-hero-pulse-dot` + `@keyframes fm-hero-breath`（`prefers-reduced-motion` 关闭） |
| 「覆盖赛事」数字 | `rgba(255,255,255,.75)` / 17px | `.fm-hero-stat-num--comps` |
| 头卡遮罩 | `linear-gradient(90deg,#15213a 0%,#1d2a44 42%,rgba(29,42,68,.55) 70%,rgba(29,42,68,.15) 100%)` | `.fm-hero-card::before`（移除旧的 95deg 蓝渐变与手机端覆盖） |
| 比分 | 19px / 800 / `--fm-ink` / 等宽数字 | `.score-pill--list`（仅桌面列表行；移动端 compact 保持 14px 防挤压） |
| 联赛名 | `--fm-ink-4` `#8b96a8` / 500 | `LeagueSection.tsx` 分组标题 |
| 直播 chip | 底 `rgba(200,54,95,.12)`、字 `#b3294f`、圆角 `--fm-radius-chip` | `.status-chip--live` / `--chip-live-*` |
| 完场 chip | 底 `#eef1f6`、字 `--fm-ink-3` | `.status-chip--ft` / `--chip-ft-bg` |
| 暗色直播 chip | 底 `rgba(255,111,143,.18)`、字 `#ff9db3` | `.dark` 下 `--chip-live-*` |
| 新 token | `--garnet-bright`、`--garnet-bright-dark`（仅派生强调色，不新增主色） | `app/globals.css` `:root` / `.dark` |

## 5. 回归检查

`scripts/test-round44-layout.mjs`（零依赖，真 Chrome + CDP，27 断言）：

```bash
node scripts/test-round44-layout.mjs --base=http://localhost:3101 --shots=/tmp/r44-after
```

覆盖：lg/xl 左右栏宽度与断点边界（1112/1279/1280/1440）、390×844 零横向溢出、0 console error，以及 computed style 精确核对（比分 19px/800、联赛名 rgb(139,150,168)/500、首屏数字 #ff6f8f/30px、脉冲点 8×8 + 动画名、覆盖赛事 17px/rgba、日间/暗色直播 chip 底色与文字色、头卡渐变起点）。

## 6. 门禁与部署

- [x] 本地 `NODE_OPTIONS=--max-old-space-size=3000 next build` → BUILD_ID `4gs8wSlzDcirHDGI4vaHs`
- [x] 本地视觉回归 `test-round44-layout.mjs` 27/27（localhost:3101 生产构建）
- [x] 本地 38/38 门禁（142.5s）
- [x] `DEPLOY_KEY=<user-home>/.ssh/<ssh-key> bash scripts/release.sh --local-build`：GitHub 镜像 `e2749a8..75bee8c`；服务器 `f9fef68..29b4e8c`；远端 BUILD_ID=`4gs8wSlzDcirHDGI4vaHs` 与本地一致
- [x] 线上 38/38 门禁（150.1s）

### Review 反馈处理（P1-1）

md 断点（768–1023）头卡只有 120px，而统计胶囊在 column 布局下会被卡底裁切（30px 数字让裁切从 12.3px 增至 22.3px）。已把 `.fm-hero-inner` 的 row 断点从 1024 下放到 768（`app/globals.css`），768/800/1023 实测 `statsBottom` 均在卡底之上（无裁切）；1024+ 行为不变。

## 7. 验收记录（待回填）

- [ ] iPad Pro 10.5 横屏（1112×834）中间列表明显变宽（before/after）
- [ ] 桌面 ≥1280 右栏视觉与改动前一致
- [ ] 390×844 零横向溢出
- [ ] 日间/夜间首页焦点区 + 比赛列表 before/after
- [ ] 暗色直播 chip 文字 #ff9db3（对比度提升）
- [ ] 关键数值核对：比分 19px/800、联赛名 #8b96a8、「正在进行」#ff6f8f

## 8. 已知限制与回滚

- 移动端（<lg）状态仍为纯文字、比分为 compact 14px：避免 52px 状态列与窄行比分溢出（设计规格面向桌面列表）。
- 280px 右栏下限仅作用于 lg；1280 起任何内容若依赖 368 宽度，行为与旧版完全一致。
- 回滚：`git revert <round44 代码 commit>` → `bash scripts/deploy.sh --local-build`。

## 7. 上线验收

### 7.1 线上真实数值（https://kantai.bwin369.fun）

| 项目 | 改动前 | 改动后 |
|---|---|---|
| 1112×834 三栏宽度 | `[212, 412, 368]` | `[212, 500, 280]`（右栏 280 下限生效，中栏 +88） |
| 1279 右栏 | 368（25% 低于下限） | 302（贴合 `clamp(280px,25%,430px)`） |
| 1280 / 1440 右栏 | 368 | 368（xl 不变） |
| 390×844 | 无横向溢出 | 无横向溢出（`scrollWidth=390`） |
| 比分（桌面） | 16px/600 | 19px/800，颜色仍 `--fm-ink`（19px 宽度比 16px 多 17px，比分列 62px 容纳 58px 上限，已实测不溢出） |
| 联赛名 | `--fm-ink` 16px/520 | `--fm-ink-4`（#8b96a8）/500 |
| 状态 | 纯文字 | 直播 chip（日间 `#b3294f`/`rgba(200,54,95,.12)`；暗色 `#ff9db3`/`rgba(255,111,143,.18)`）、完场 chip（日间 `#eef1f6`/`--fm-ink-3`）；< lg 保持纯文字 |
| 首屏数据 | 数字内联 `#FDA4AF`、标签 16px、无脉冲点 | 数字 `#ff6f8f` 30px、标签 17px、8px 呼吸脉冲点（2s） |
| 头卡遮罩 | 95deg 深蓝渐变 | `linear-gradient(90deg,#15213a 0%,#1d2a44 42%,rgba(29,42,68,.55) 70%,rgba(29,42,68,.15) 100%)` |

### 7.2 线上自动化验收

- 视觉回归 `scripts/test-round44-layout.mjs --base=https://kantai.bwin369.fun`：**27/27 PASS**（断点 1112/1279/1280/1440、computed style 数值、390 零溢出、0 console error）。
- 38/38 验收门禁全绿（150.1s）。
- 线上截图（`docs/round-44/shots/`）：`before-1112-day.png` / `after-1112-day.png` / `after-1112-dark.png` / `after-1280-day.png` / `after-390-day.png`。

### 7.3 已知限制

- 1279→1280 存在右栏宽度台阶（302→368），属需求规格（lg vs xl）固有，Review 已记录。
- 联赛名对比度 2.9:1（#8b96a8 于白底）低于 WCAG AA，但这是 Round 44 规格指定值，按规格执行并记录。
- 极端比分（如 `10 - 10`）在 62px 比分列内可能贴近队名，暂无实际数据触发；已于 Review 记录，后续可把桌面比分列加宽 2px 或降字号。
- 顺带修复：`.fm-hero-inner` 的 row 布局断点从 1024 下放到 768（Review P1-1：md 断点头卡高度 120px 会裁切统计胶囊；30px 数字使裁切从 12.3px 增至 22.3px）。该改动只影响 md 断点的头卡内部排列，不影响 ≥1024 视觉。

### 7.4 回滚方式

`git revert 29b4e8c && DEPLOY_KEY=<user-home>/.ssh/<ssh-key> bash scripts/release.sh --local-build`。
