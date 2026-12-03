# Round 39 · Telegram 小程序左边缘右滑返回手势（方案一）

- 日期：2026-12-01
- 基线：Round 38 热修 `e674b4d`（线上 `BUILD_ID=h7ZjLUiykzuy_yU1No9gs`）
- 范围：仅「TG 小程序内、二级页面、屏幕左边缘右滑 = 返回上一页」；**单层 `BottomNav` 保持不变**；普通浏览器 100% 零影响
- 未动红线：`app/layout.tsx`、`app/globals.css`、`app/page.tsx`、`BottomNav.tsx`、Nginx、SQLite 表结构、`lib/fotmob.ts`、`lib/entityData.ts`、`MatchLiveSync.tsx`、首页/详情页业务逻辑、防 AI 爬虫规则

## 1. 实现结构（只改 2 个业务文件 + 1 个测试）

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `lib/tgSwipeBackPure.ts` | 新增 | 纯函数层：起滑门槛 / 方向锁 / 速度与触发判定 / 指示器夹断 / 横滑容器判定，无 DOM 无 React |
| `components/layout/TelegramMiniAppBridge.tsx` | 修改 | 复用既有返回逻辑 `goBack()` + 仅 TG 环境挂 4 个 document 触摸监听 + 跟手指示器 |
| `scripts/test-tg-swipe-back.mjs` | 新增 | 87 条纯函数正反例断言（`node --experimental-strip-types`） |

### 1.1 纯函数契约（`lib/tgSwipeBackPure.ts`）

| 常量 / 函数 | 值 / 语义 |
| --- | --- |
| `EDGE_START_MAX_X` | 32：触点 `startX <= 32` 才算左边缘起滑 |
| `DIRECTION_ABANDON_DY` | 24：未锁定水平右滑时 `|dy| > 24` 立即放弃 |
| `DIRECTION_RATIO` | 1.8：`dx <= |dy| * 1.8` 放弃（防斜滑误触） |
| `TRIGGER_DISTANCE` | 72：松手 `dx >= 72` 触发返回 |
| `FAST_TRIGGER_DISTANCE` / `FAST_TRIGGER_VELOCITY` | 48 / 0.45 px·ms⁻¹：快速轻扫组合触发 |
| `INDICATOR_MAX_OFFSET` / `INDICATOR_MIN_DX` | 56 / 12：指示器位移夹断 0~56px，`dx > 12` 才渲染 |
| `canStartSwipe` | `isSubpage && startX ∈ [0,32] && 单指`，非有限坐标一律 false |
| `evaluateSwipeMove` | 左滑/原地放弃；未锁定且 `|dy|>24` 放弃；`dx <= |dy|*1.8` 放弃；否则锁定水平右滑 |
| `computeVelocityX` / `isSwipeTriggered` | `dt<=0` 或非有限 → 0；`dx>=72` 或（`dx>=48` 且 `v>=0.45`）触发 |
| `clampIndicatorOffset` / `shouldShowIndicator` / `isIndicatorArmed` | NaN/Infinity/负值统一归 0；夹断 0~56；`dx>12` 显示；`dx>=72` 高亮 |
| `isActiveHorizontalScroller` | `scrollWidth > clientWidth + 2 && scrollLeft > 0` 视为「正在使用的横滑容器」 |

### 1.2 返回逻辑（与原生 BackButton 完全同源）

`TelegramMiniAppBridge` 内把原 `bindBackButton` 里的返回闭包抽成 `goBack = useCallback(...)`：

1. `releaseMediaBeforeBack()`（停止视频/媒体，沿用原逻辑）；
2. `depthRef > 0` → `router.back()`；
3. 深链直达 tab 子路由 → `router.replace(parentRoute)`（不新增历史）；
4. 其余 → `router.push("/")`。

`bindBackButton` 现在先 `handlerRef.current = goBack` 再 `if (!back) return`，因此：
- 有原生 BackButton：`offClick(goBack)` / `onClick(goBack)` / `"/"` 时 `hide`，行为与改前逐条等价；
- 老客户端无 BackButton：原生返回键不存在，但手势仍复用 `goBack`；
- 手势触发路径：`touchend` → `isSwipeTriggered` → `handlerRef.current?.()`，天然与 BackButton 一致，**首页 `/` 由 `canStartSwipe` 与 `touchend` 双重拒绝**。

### 1.3 手势事件与视觉反馈（仅 TG 激活时）

- 挂载条件：`tgActive`（沿用既有 `isTelegramMiniApp` 判定：`initData` 或 `platform !== "unknown"`）为真后才挂 `touchstart(passive) / touchmove(passive:false) / touchend / touchcancel` 四个 document 监听；普通浏览器不挂任何监听。
- 防冲突（touchstart 时）：
  1. `hasActiveHorizontalScrollAncestor`：从 target 向上找「已滚动的横向容器」（`scrollWidth > clientWidth+2 && scrollLeft > 0`）→ 放弃，交还 DateStrip/TabsBar/表格/chips 等横向滚动；
  2. `isExcludedGestureTarget`：`video / [role=dialog] / [data-slot=dialog-overlay] / input[type=range] / [role=slider]` → 放弃，交还视频进度拖动、全屏弹窗、滑杆；
  3. 多指、首页、非左边缘 → 放弃。
- 跟手：`touchmove` 方向锁通过后 `preventDefault`（阻止页面横向回弹），`dx>12` 渲染指示器。
- 指示器：`fixed left-0 top-1/2 z-[80]`、`pointer-events-none`、`translate3d(0~56px, -50%, 0)`、`h-11 w-9`（36px），最大右缘 56+36=92px ≪ 390px，**零横向溢出**；配色 `--fm-card / --fm-line / --fm-ink`，达触发阈值时描边加粗 + 不透明度提升。
- 路由切换时 `gestureRef.current = null`，渲染层再用 `indicator.path !== pathname` 守卫，避免跨页残留。

## 2. 测试与验收

### 2.1 单测（纯函数层）

`node --experimental-strip-types scripts/test-tg-swipe-back.mjs` → **87/87 通过**，覆盖：

- 首页根节点（`isSubpage=false`）起滑必拒绝；`startX=33` 非左边缘拒绝；`dx=30,dy=35` 斜滑放弃；`dx<0` 左滑拒绝；
- `NaN`/`Infinity` 坐标不产出 `NaN`；`startX=12,dx=80,dy=10` 触发；`dx=52,velocity=0.6` 快速轻扫触发、`dx=52,velocity=0.3` 不触发；
- 方向锁比例边界、指示器夹断 0~56、横滑容器 `scrollLeft=0` 不误判等。

### 2.2 静态检查

- `npx tsc --noEmit`：0 错误
- `npx eslint components/layout/TelegramMiniAppBridge.tsx lib/tgSwipeBackPure.ts`：0 错误（全仓既有 17 处 error 均在未触碰文件）

### 2.3 真实 Chrome E2E（390×844，CDP 触摸事件）

本地 dev（localhost:3102）+ `/tmp/tg-e2e.mjs`：**23/23 PASS**

| 场景 | 结果 |
| --- | --- |
| 普通浏览器 `/` 与 `/match/[id]` | 无 `data-tg-webapp`、无手势 DOM、边缘右滑不导航、0 console error、`scrollWidth<=innerWidth` |
| 模拟 TG（注入 `Telegram.WebApp`） | `data-tg-webapp=1`；首页边缘右滑不触发；`/match/[id]` 中部（startX=160）右滑不触发；左边缘（startX=14→dx=90）拖拽中指示器出现（`left=56/right=92` 不溢出）、松手返回 `/`、返回后 DOM 消失、全程零横向溢出、0 console error |

> 注：E2E 用 `Page.addScriptToEvaluateOnNewDocument` 注入 TG stub，并通过 CDP `Fetch` 把 `telegram.org/js/telegram-web-app.js` 请求替换为空 JS，避免真实 SDK 覆盖 stub；dev 模式访问必须用 `localhost`（Next dev 对 `127.0.0.1` 的 `/_next/hmr` 做跨域拦截，会导致水合不执行）。

### 2.4 门禁与线上验收

- 本地 38/38 门禁：`ACCEPT_BASE=http://127.0.0.1:3101 QA_SHOT_ENGINE=/tmp/qa-engine/qa-engine node scripts/accept.mjs` → **38/38 PASS（243.7s）**
- 本地环境说明：上游 FotMob JSON 仍 401 期间，`/match/[id]` 的 G2-b（球场边框对比度）依赖 `.next/cache/fetch-cache` 里的 matchDetails 快照；该缓存从生产同步（生产 `.next/cache` 在 `deploy.sh --local-build` 中通过 `rsync --exclude cache` 保留），用于复现生产数据状态。
- 部署：`bash scripts/deploy.sh --local-build`（本地构建产物 rsync 到服务器，不在 1.8GB 服务器构建）
- 生产 38/38 门禁 + 生产浏览器 E2E：见下节回填

## 3. 部署记录（发布后回填）

- 本地 `BUILD_ID`：`ltzZQ4iu68bOGfhQEZyI7`（`NODE_OPTIONS=--max-old-space-size=3000 next build`，约 2 分钟）
- 代码 commit：`58ec298`（3 files, +617/−37）；文档提交见 `git log -- docs/round-39/`
- 部署：`DEPLOY_KEY=<user-home>/.ssh/<ssh-key> DEPLOY_HOST=root@<prod-server-ip> bash scripts/deploy.sh --local-build` → `e674b4d..421fdfc` → hook 检出 `/www/wwwroot/onefootball` → 远端 `BUILD_ID=ltzZQ4iu68bOGfhQEZyI7`，与本地一致 ✅
- 生产 38/38 门禁：**38/38 PASS（256.7s）**（`ACCEPT_BASE=https://kantai.bwin369.fun`）
- 生产 Chrome TG E2E（390×844）：**23/23 PASS**——普通浏览器 `/`、`/match/[id]` 均无 `data-tg-webapp`/无手势 DOM/边缘右滑不导航/零横向溢出/0 console error；模拟 TG 下首页边缘滑不触发、`/match/[id]` 中部（startX=160）不触发、左边缘（startX=14→dx=90）拖拽中指示器出现（`left=56/right=92/width=36/overflow=0`）→ 松手成功返回 `/` → 返回后 DOM 消失，全程零溢出、0 console error

## 4. 已知限制与后续可选增强

1. **iOS/Android 真机原生边缘手势**：Telegram iOS 客户端左缘右滑可能被原生 ViewController 先接管，WebView 未必收到 `x<=32` 的 touch；实现监听 `touchcancel` 可优雅放弃。需真机回归（Round 36 文档已记录 Mini App 从未真机验证）。
2. **`scrollLeft=0` 的横滑容器不避让**：右滑本无可消费内容，让位给返回是合理语义（需求明确「已滚动才避让」）。
3. **TabsBar 下划线 2.5px 覆盖带**：`span.fm-underline` 是横滑容器的兄弟节点（绝对定位覆盖其上），在该 2.5px 带起滑不会被祖先扫描拦截；影响面极小，后续可给下划线加 `pointer-events-none`（本轮未改 `TabsBar.tsx`，避免越界）。
4. **既有缺陷未动**：`depthRef` 对 `router.replace(parent)` 也会 +1、浏览器前进也会触发 `popstate` 递减；原 BackButton 同样存在，属既有行为，本轮不修以免回归。
5. 后续可引入统一 `data-tg-no-back-swipe` 属性 + `document.elementsFromPoint(x,y)` 做更通用的防冲突（本轮未做）。

## 5. 回滚

纯前端改动，无 DB/缓存结构变更：`git revert <commit>` → `bash scripts/deploy.sh --local-build` 即可回滚；普通浏览器本就不加载任何手势逻辑，回滚不影响既有功能。
