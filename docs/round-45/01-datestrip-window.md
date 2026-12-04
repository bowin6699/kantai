# Round 45 · 首页日期条（DateStrip）显示窗口固定不动 bug 修复

## 0. 结论摘要

- 根因：`components/match/DateStrip.tsx` 的 10 天窗口写死为「today-3 … today+6」，`useMemo` 只依赖 `today`，与选中日期 `date` 无关；点箭头把选中日期翻出窗口后，选中格子不再渲染（下方赛程仍正确），且原有的 `scrollTo` 定位因找不到目标元素而失效。
- 修复：窗口改为纯函数 `computeDateStripWindow(today, date)`：
  - `date` 在默认窗口 `[today-3, today+6]` 内 → 窗口不变（与旧版体验完全一致）；
  - `date` 越界 → 窗口以 `date` 为锚平移为 `[date-3, date+6]`，选中日期固定落在窗口第 4 格（index 3），始终可见并高亮；
  - 窗口恒为连续 10 天、无空洞；首次越界时勾选格「跳到第 4 格」（向右 7 天 / 向左 4 天），此后每点一次箭头窗口随选中日期平移 1 天（条带跟随滑动，选中格始终在第 4 格）；
  - 纯函数无额外状态：窗口只由 `(today, date)` 决定，连续快速点击不会漂移/重复渲染。
- 今天/昨天/明天标签逻辑未改：仍由渲染层按真实日历日期比较（`d === today` / `shiftDate(today, ±1)`），不参与窗口计算。
- 未改箭头交互、格子视觉、标签文案，未新增任何手势/滑动交互。

## 1. 边界合约

| 场景 | 规则 |
|---|---|
| `date === today` | 默认窗口 `[today-3, today+6]` |
| `date === today-3` 或 `today+6`（窗口边缘） | 仍在默认窗口内，窗口不变 |
| `date === today-4` | 窗口平移为 `[today-7, today+2]`，选中日期 index=3 |
| `date === today+7` | 窗口平移为 `[today+4, today+13]`，选中日期 index=3 |
| 连续右箭头 15/30 次 | 每一步窗口都包含选中日期；首次越界右移 7 天，之后每步右移 1 天；跨月/跨年正常 |
| 连续左箭头 15/30 次 | 同上（首次越界左移 4 天，之后每步左移 1 天） |
| 快速左右交替点击 | 纯函数计算，无状态漂移，无空白/重复格子 |
| 今天/昨天/明天标签 | 只按真实日历日期判断；窗口平移不改变判定逻辑 |

实现细节：`ymd` 字符串格式为 `yyyymmdd`，可直接字典序比较；`addDays()` 用 `new Date(y, m-1, d+n)` 归一化，跨月/跨年/闰日安全（单测另用 UTC 毫秒独立 oracle 交叉验证）。

## 2. 改动清单

- `components/match/DateStrip.tsx`（修改）：
  - 新增 `import { computeDateStripWindow } from "./dateStripWindow"`；
  - `days = useMemo(() => computeDateStripWindow(today, date), [today, date])`（原为 `for (let i = -3; i <= 6; i++)`）；
  - 其余（箭头 onClick→`shift`、`scrollTo` 居中 effect 依赖 `[date]`、格子样式/标签文案）均未改动。
- `components/match/dateStripWindow.ts`（新增）：纯窗口计算逻辑 + 边界合约注释，无 React/DOM 依赖。
- `scripts/test-datestrip-window.mjs`（新增）：纯函数单测。
- `scripts/test-round45-datestrip.mjs`（新增）：真实 Chrome (CDP) 验收脚本。

## 3. 单测（纯函数）

`node --experimental-strip-types scripts/test-datestrip-window.mjs` → **8 passed, 0 failed**：

- A 默认窗口 = `[today-3, today+6]`，恰好 10 天、连续无重复；
- B 选中日期在窗口内（today / today-3 / today+6）→ 窗口不变；
- C 越界（today+7 / today+30 / today-4 / today-30）→ 选中日期固定 index=3、窗口连续；
- D 连续右箭头 30 次，每一步窗口包含选中日期；
- E 连续左箭头 30 次，同上；
- F 跨月/跨年（2026-12-28 起 15 步到 2027-01-12）每一步正常；
- G 快速左右交替 40 步：窗口始终健康、无漂移；
- H 今天/昨天/明天都在默认窗口内（特殊标签的日期前提）。

## 4. 真实 Chrome 验收（本地 dev 3102）

`node scripts/test-round45-datestrip.mjs --base=http://localhost:3102` → **ALL PASS（222 断言）**：

- 桌面 1280×900：初始窗口 10 格、高亮=今天、今天/昨天/明天标签齐全、标题含今天日期；
- 连续点「下一天」30 次（2026-12-04 → 2027-01-03，跨月+跨年）：每一步断言 10 格、高亮日正确、高亮格完全在滚动视口内、下方标题 `M月D日…共 N 场` 与高亮一致；
- 连续点「上一天」30 次回到今天：逐步断言同上；回到今天后「今天/昨天/明天」标签恢复且日号正确；
- 移动端 390×844：日期条 10 格、零横向溢出、日期条可横向滚动；
- 全程 0 pageerror / 0 console error；
- 截图全集（17 张）已保存在 `docs/round-45/shots/`：`01-initial.png`；`02-fwd-{01,06,07,08,15,27,28,30}-*.png`（含 12-11 首次越界、12-12=用户反馈的 457 场、12-31、2027-01-01 跨年、01-03）；`03-back-{01,10,20,25,29,30}-*.png`；`04-back-to-today.png`；`05-mobile-390.png`。
- 部署前线上旧构建复现证据（`docs/round-45/shots/before-prod-*.png`）：点 7 次后 `[data-active="true"]` 在生产页面消失（第 7 步起选中格不渲染），标题仍正确显示 12 月 11/12 日（与用户反馈一致）。

## 5. 静态检查

- `npx tsc --noEmit`：0 错误；
- `npx eslint components/match/DateStrip.tsx components/match/dateStripWindow.ts`：0 错误。

## 6. 构建 / 门禁 / 部署

- 本地构建：`NODE_OPTIONS=--max-old-space-size=3000 npx next build` → **BUILD_ID `Tv59fNS4awpFxS_RH9la6`**（exit 0）；
- 本地生产构建 Chrome 验收（`next start -p 3101`）：`scripts/test-round45-datestrip.mjs` **ALL PASS（226 断言）**；
- 本地 38/38 门禁：**PASS 38/38（164.4s）**；
- 提交：代码+测试+文档 **`34e50de`**（4 个代码/测试文件 + docs/round-45，43 files）；
- 部署：`DEPLOY_KEY=… DEPLOY_HOST=root@<prod-server-ip> bash scripts/release.sh --local-build` → push `7fc3fe6..34e50de`，hook 检出 `/www/wwwroot/onefootball`，**远端 BUILD_ID = `Tv59fNS4awpFxS_RH9la6`（与本地一致）**，home=200；
- GitHub 镜像同步：`e172137..0bec66f`（https://github.com/<user>/kantai）；
- 本次只改了 `components/match/DateStrip.tsx` + 新增 `components/match/dateStripWindow.ts`，无共享核心文件改动。

## 7. 线上验收

- 线上真实 Chrome 同一脚本复跑（`--base=https://kantai.bwin369.fun`）：**ALL PASS（226 断言）**，与本地生产构建结果一致；
  - 连续右箭头 30 次（2026-12-04 → 2027-01-03，含 12-12 用户反馈场景、12-31、跨年 2027-01-01）：每一步窗口 10 格、选中格高亮且完全在视口内、标题「M月D日…共 N 场」与高亮一致；
  - 连续左箭头 30 次回到今天：逐步断言同上，回到今天后「今天/昨天/明天」标签恢复且日号正确；
  - 无等待快速连点 25 次正向 + 25 次反向：最终高亮/标题/窗口均正确，无丢点击/漂移；
  - 移动端 390×844：10 格、零横向溢出、可滚动；
  - 全程 0 pageerror / 0 console error。
- 线上 38/38 门禁：**PASS 38/38（142.5s）**。
- 部署前后对比证据：部署前线上旧构建点 7 次后选中格消失（`shots/before-prod-07-no-active.png`、`before-prod-08-1212-no-active.png`，此时标题已显示「12月12日…共457场」但日期条无高亮格）；部署后同场景 `shots/prod-02-fwd-08-20261212.png` 选中格正常显示/高亮。

## 8. 已知限制 / 回滚

- 窗口每次「越界一步」整体平移 7 天，相邻两次窗口不是平滑滚动；这是「固定 10 天窗口 + 维持相对位置」策略的固有表现，不影响可见性与高亮。
- 移动端箭头的显示继续由原 `md:flex` 控制，本轮未改（用户明确本轮不加手动滑动切换日期范围的新交互）。
- 跨月/跨年每次越界后的「窗口滑动 1 天」会让 10 格内容整体平移；这是「固定 10 天窗口 + 维持相对位置」策略的固有表现。
- 既有问题（本轮未引入、未修复）：DateStrip 的 `today` 取浏览器本地时区，而 HomeClient 的日期统计按 `Asia/Shanghai`；海外浏览器/服务端 TZ 非 CST 时「今天/昨天/明天」可能与 hero 统计差 1 天（默认窗 ±3/+6 可覆盖 1 天偏移，不会丢格子）。建议后续把 `todayStr` 由 HomeClient 以 prop 传入。
- 既有问题：跨零点且停留在未来日期视图时，父组件不触发 tick，DateStrip 的 `today` 可能短暂滞留旧值（低影响）。
- 回滚：`git revert <本次 commit>` 后重新 `deploy.sh --local-build` 即可；无数据/DB 变更。
