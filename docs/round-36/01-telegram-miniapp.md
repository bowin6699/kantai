# Round 36：Telegram Mini App 原生手感适配（普通浏览器零影响）

站点：`https://kantai.bwin369.fun` · Mini App：`https://t.me/kantai_football_bot/app`

## 一、目标与红线

- 目标：在**完全不影响普通浏览器**运行、性能与现有功能的前提下，补齐 Telegram 小程序的原生交互
  （自动全屏、防下滑误关、原生返回键、顶栏配色联动、底部安全区、Web/Desktop 嵌入兼容）。
- 红线：不得触碰 Round 28/32/34 首页 LIVE 同步与跨零点桶、Round 25–27 集锦/iOS 播放、
  Round 29–30 ShotMap/完赛秒开、Round 35 骨架屏/教练排序、Round 31–32 品牌/头卡、
  防 AI 爬虫规则与缓存清理 cron。

## 二、只读审计结论（3 个子代理，task-62/63/64）

| 审计 | 结论 |
|---|---|
| layout / 主题机制 | 主题唯一开关是 `<html class="dark">`（`@custom-variant dark`），localStorage 键 `fm-theme`；主题切换**不派发事件**、无 storage 监听 → 桥接侧需 MutationObserver + `tg.onEvent("themeChanged")` 双通道 |
| 嵌入头（Nginx/Next） | **当前不拦截 iframe**：`/`、`/match/6106259`、`/teams/8455/overview` 均无 `X-Frame-Options`/`CSP`/`Permissions-Policy`；Next 配置与 Nginx 全量运行时配置也没有；真实 `web.telegram.org` 父页注入测试本站页面完整渲染（对照 google.com 被拒）→ **无需改 Nginx** |
| 路由/返回 | 四个实体页全为 Server Component，无 router.back/history/pushState/滚动监听；全站唯一 popstate 消费者是 `RouteScrollTop`；播放器是内联 16:9 卡片、没有自定义全屏，卸载 cleanup 已 pause → 无冲突，只需返回前清理媒体 |

审计还发现两处需要补强：① `window.history.length <= 1` 判定回退不可靠（WebView 会话恢复时会误判），
且深链进 tab 子路由时会直接回首页；② iOS WebView 未设 `viewportFit=cover` 时 `env(safe-area-inset-bottom)`
为 0，需要用 Telegram 提供的实际安全区兜底。

## 三、实现

### 1. SDK 异步加载 + 严格环境隔离
- `app/layout.tsx`：
  - `<Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />`
    —— 异步、非阻塞，普通浏览器 TTFB 零增加；
  - `<TelegramMiniAppBridge />` 挂在 body 最前，`return null`，SSR 输出为空。
- `components/layout/TelegramMiniAppBridge.tsx`（新增，约 360 行）：
  - 严格判定：`Boolean(tg.initData || (tg.platform && tg.platform !== "unknown"))`；
    普通浏览器加载 SDK 后 `window.Telegram.WebApp` 存在但 `initData` 为空、`platform === "unknown"` → **直接 no-op，不写任何 DOM/样式/主题**；
  - SDK 可能晚于组件挂载：最多 40×150ms = 6s 轮询等待，就绪即初始化；全部 try/catch + 可选链。

### 2. 原生全屏 / 防下滑
确认 TG 环境后依次调用（均带防护）：`tg.ready()`、`tg.expand()`、`tg.disableVerticalSwipes?.()`。

### 3. 原生返回键（防重复绑定 + 更稳的回退判定）
- 维护**站内导航深度** `depthRef`：只在 `pathname` 真正变化时 +1，`popstate` 时 -1
  （替代不可靠的 `window.history.length`）。
- 每次绑定前 `offClick` 旧 handler，cleanup 再解绑一次；点一次只回退一层。
- 回退策略：
  1. `depthRef > 0` → `router.back()`；
  2. 深度 0 且落在 tab 子路由（`/teams/:id/squad` 等）→ `router.replace(父页)`，不新增历史；
  3. 其余 → `router.push("/")`。
- 首页 `BackButton.hide()`；子路由 `BackButton.show()`。
- 返回前 `releaseMediaBeforeBack()`：暂停 `video[data-hl-video="1"]` 并退出 Android 原生全屏/webkit 全屏，避免切页黑屏或残留播放。

### 4. 顶栏配色联动 + 底部安全区
- 仅在 TG 环境给 `<html>` 加 `data-tg-webapp="1"`。
- 主题同步采用**单一写入方**：桥接层派发 `of-theme-request` 事件，`ThemeProvider` 监听后走自己的
  `setTheme()`（React 状态 + class + localStorage 一起改），避免图标/设置页分段控件与真实主题不同步。
  - 首次进入且用户未选过主题（`fm-theme` 为空）→ 按 `tg.colorScheme` 初始化；已选过则一律不覆盖。
- 亮/暗变化：`MutationObserver` 监听 `<html class>` → `tg.setHeaderColor()` / `setBackgroundColor()`
  （亮 `#FFFFFF` / `#F5F7FA`，暗 `#171D26` / `#0F131A`）。
- `tg.onEvent("themeChanged")`：TG 客户端切日夜时重新同步（仅在用户未手动选过主题时跟随站点主题）+ 顶栏色。
- 安全区：读取 `tg.contentSafeAreaInset?.bottom ?? tg.safeAreaInset?.bottom` 写入
  `--tg-safe-bottom`，`app/globals.css` 仅对 `html[data-tg-webapp="1"]` 生效：
  ```css
  html[data-tg-webapp="1"] body {
    padding-bottom: max(12px, env(safe-area-inset-bottom), var(--tg-safe-bottom, 0px));
  }
  ```
  `BottomNav` 的 `paddingBottom` 同步改为 `max(env(safe-area-inset-bottom), var(--tg-safe-bottom, 0px))`；
  `viewportChanged` 时更新该变量。

### 5. 嵌入头
审计确认生产站未被 `X-Frame-Options` / `frame-ancestors` 拦截，**按需求未改动 Nginx**
（避免误伤 `of_html` 缓存、`/` BYPASS、爬虫 403、限流与 SSL）。

### 6. 顺带修复（proxy.ts）
- `decodeURIComponent` 包 try/catch：畸形 `%` 编码不再抛 URIError 变 500，直接 404；
- id 校验改 `/^\d{1,9}$/`，避免 `Number("1e3"/"0x10"/"005")` 宽松放行。

## 四、验收实测

### 1. 普通浏览器（生产，1440×900 与 390×844 × 亮/暗）

| 视口 | data-tg-webapp | --tg-safe-bottom | body padding-bottom | 横向溢出 | console error |
|---|---|---|---|---|---|
| 1440 亮 | 无 | 未定义 | 0px | 1440/1440 | 0 |
| 1440 暗 | 无 | 未定义 | 0px | 1440/1440 | 0 |
| 390 亮 | 无 | 未定义 | 0px | 390/390 | 0 |
| 390 暗 | 无 | 未定义 | 0px | 390/390 | 0 |

TTFB（生产首页，改前/改后各 3 次）：改前 `0.170–0.177s`，改后 `0.174–0.182s`（均在噪声范围内）。

### 2. 模拟 Telegram Mini App（注入 `Telegram.WebApp` mock：`initData` 非空、`platform: "ios"`）

- 初始化调用链：`ready → expand → disableVerticalSwipes → setHeaderColor → setBackgroundColor`
  → 注册 `onEvent: themeChanged` / `onEvent: viewportChanged` → `BackButton.hide`（首页）。
- `<html data-tg-webapp="1">`；`--tg-safe-bottom = 34px`，`body padding-bottom = 34px`，底部导航 `padding-bottom = 34px`。
- 首页 → 点球队进入 `/teams/9825/overview`：`BackButton.show()`、绑定 1 个 handler；
  触发返回 → 回到 `/`，`BackButton.hide()`，handler 清理为 0。
- 深链 `/teams/8455/squad`（深度 0，`colorScheme: dark`）：首帧即暗色，顶栏色 `#171D26`；
  触发返回 → `router.replace` 到 `/teams/8455/overview`（父页），不直接回首页。
- 主题切换：点击顶栏主题按钮 → 站点转暗，并自动调用 `setHeaderColor("#171D26")`、
  `setBackgroundColor("#0F131A")`。

截图（生产实拍）：
- `docs/round-36/fix/prod-home-1440-light.png` / `prod-home-1440-dark.png` / `prod-home-390-light.png`
- `docs/round-36/fix/tg-mock-390-light.png` / `tg-mock-390-dark.png`（TG mock 环境下的手机端）

### 3. 门禁

- 本地：`ACCEPT_BASE=http://127.0.0.1:3101 node scripts/accept.mjs` → **38/38（62.9s）**
- 生产：`ACCEPT_BASE=https://kantai.bwin369.fun node scripts/accept.mjs` → **38/38（63.7s）**

## 五、上线

- commit：`cf09700`
- 生产 `BUILD_ID`：`zY_1W-_TChgxlJ9rPBXHl`
- 部署：`bash scripts/deploy.sh --local-build`（push 源码 → rsync `.next` → 清 `of_html` → pm2 restart → 校验远端 BUILD_ID）

## 六、已知限制

1. 本轮无法在真实 Telegram 客户端（iOS/Android/Desktop）上实机验证，验收基于官方 SDK 行为一致的 mock
   （`initData`/`platform`/`safeAreaInset`/`onEvent`/`BackButton` 全接口）；实机表现为 Telegram 客户端负责。
2. 按「普通浏览器零影响」红线，**没有**给全局 viewport 加 `viewportFit: "cover"`（那会改变所有 iPhone Safari
   的 safe-area 布局）；改用 Telegram 提供的 `safeAreaInset` 兜底，若某客户端不提供该字段则仅有 12px 最小留白。
3. 未添加 `Content-Security-Policy: frame-ancestors …`：当前站本就允许被嵌（Telegram Web/Desktop 可正常加载），
   按需求「未拦截则不改 Nginx」处理。如需收紧为只允许 Telegram，可按文档在 Nginx 两个 HTML location
   各加一行 `add_header Content-Security-Policy "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org" always;`
   （仅 reload Nginx，无需重构建）。
4. 每个 Mini App 首次打开时若用户未选过主题，会先以浅色渲染一帧再切到 TG 深色（安全初始化已由 ThemeProvider
   承载，首帧无 `dark` class）；`tg.colorScheme` 只在首次进入时用于初始化，之后以站内选择为准。
5. `RouteScrollTop` 在「仅 query 变化的 popstate」下可能保留上页滚动位置的既有边界情况本轮未改（与本次需求无关）。
