# 冷雾钛白追加：全宽头图 / 顶栏零跳动 / 深色联赛图标

本轮针对冷雾钛白上线后的三处反馈，只动首页头图容器、顶栏布局与联赛图标底衬，不改功能、
不改三栏骨架、不改队徽颜色与独立 `scale` 悬停。

## 一、首页头图改为 full-bleed 铺满

| 项 | 改前 | 改后 |
| --- | --- | --- |
| 容器 | 与三栏同宽的居中 `max-w` 容器内 | 背景层脱离内容容器，撑满视口宽 |
| 高度 | 桌面固定 178px / 移动 132px | `clamp(140px, 13.5vw, 210px)`（1280→173px、1440→194px、1920→210px、移动 140px） |
| 取景 | `object-position: right bottom` | 桌面 `50% 80%`（草皮+蓝红灯带）；≤639px 用 `50% 62%`（矮头图仍能露出灯带） |
| 左侧遮罩 | `--fm-page` 94%→透明（球场发白） | 「--fm-page」86%/68%/38%/12% 五段柔和过渡，草皮可见 |
| 底部 | 56px 融底 | 保留 56px 融底 |
| 深色 | 夜场暗幕 0.58 | 夜场暗幕 0.52 |

实现要点：

- `app/globals.css` 的 `.fm-hero` 用对称负外边距铺满：`width: auto; margin-inline: calc(50% - 50vw);`。
  必须 `width: auto`，`width: 100%` 会被父容器宽度锁死。
- 文字层 `.fm-hero-inner` 复制 `<main>` 的内容盒：`max-w-[1400px] mx-auto` + `px-5 md:px-9`，
  因此标题左缘与下方三栏完全对齐（实测 1440/1920 时 h1 x = 三栏 x = 48.5 / 288.5；1280 时补 8px）。
- `100vw` 含传统滚动条宽度，会比可视区宽 ~15px；在 `app/layout.tsx` 的 `<main>` 外新增
  `<div className="w-full overflow-x-clip">`：`clip` 不创建滚动容器，`sticky` 导航不受影响，
  横向溢出被裁掉 —— 实测 `document.documentElement.scrollWidth === clientWidth`，`scrollTo(120,0)` 后 `scrollX = 0`。
- 新图：`public/images/hero-stadium.webp`，2160×926（21:9），WebP q0.68，**146,552 字节（143KB）**，
  继续吃 `/images/*` 一年 `immutable` 强缓存。

## 二、顶栏加载前后零跳动

- 导航项加 `shrink-0 whitespace-nowrap`，间距 1280–1439 收紧（容器 `gap-3`、`gap-0.5`、`px-2`，`xl` 恢复），
  右侧操作区 `shrink-0 whitespace-nowrap`。
- `AuthMenu` 会话请求返回前的占位骨架由 `h-8 w-8`（32px）改为 **`h-[34px] w-[44px] sm:w-[70px]`**，
  与未登录「登录」按钮实测宽度 70px / 高度 33.7px 一致；登录按钮同样加 `min-w-[44px] sm:min-w-[68px]`。
- 实测 1280 / 1440 / 1920：8 个导航项同一行（`navRows = 1`），`whiteSpace = nowrap`，折行元素 0，头部高度 57px。

## 三、深色模式联赛图标统一浅色底衬

- 赛程分组标题行（`components/match/LeagueSection.tsx`）的 19px 联赛图标补 `data-league-logo`，
  与左栏「顶级联赛」共用 `.dark img[data-league-logo]`（`#f4f3ef` 圆底、1.5px 内距、999px 圆角）。
- 同步补齐：`components/team/TeamPanels.tsx`、`app/leagues/[id]/[[...tab]]/page.tsx`、
  `app/search/page.tsx`、`app/all-leagues/page.tsx`（两处）。
- 实测深色模式：分组头图标计算样式 `background: rgb(244,243,239)`、`border-radius: 999px`。

## 四、验证

- 对比度（真实截图逐像素采样，文字区背景 vs 墨色）：浅色 h1 p50 **13.94:1**、标签 **13.29:1**、数据胶囊 **10.66:1**；
  深色 h1 **16.10:1**、标签 **15.61:1**、胶囊 **15.68:1** —— 全部远超 WCAG AA 4.5:1。
- 头图几何：1440 → `w=1440 h=194.4`；1920 → `w=1920 h=210`；1280 → `w=1280 h=172.8`；移动 390 → `w=390 h=140`，四档均左右铺满。
- 无横向溢出：`scrollWidth = clientWidth`，无法横向滚动；`sticky` 导航滚动 1200px 后仍 `top = 0`。
- 本地门禁 **38/38（66.7s）**。

## 五、截图

`docs/round-21/fix/`：`hero-fullbleed-1280.png`、`hero-fullbleed-1440.png`、`hero-fullbleed-1920.png`、
`hero-fullbleed-dark-1440.png`、`hero-fullbleed-mobile.png`、`hero-fullbleed-mobile-dark.png`。

## 六、上线记录

- 代码 commit `cd90257`，文档 `e89bb01`；部署走 `deploy.sh --local-build`（本地打包 → push 源码 → rsync `.next` → 清 `of_html` → pm2 restart）。
- 生产 `BUILD_ID = kCnpcPB5qpzVvTe-jshjM`；生产门禁 **38/38，exit=0，60.9s**。
- 生产实测：1440 `hero.w=1440 h=194.4`、1920 `w=1920 h=210`、1280 `w=1280 h=172.8`；`scrollWidth = clientWidth = 1425`（无横向溢出）；
  深色分组图标 `background rgb(244,243,239)` / `border-radius 999px`；顶栏 8 项单行、`nowrap`、登录按钮 70px。
- 生产截图：`docs/round-21/fix/prod-hero-1440.png`、`prod-hero-1920.png`、`prod-hero-dark-1440.png`、`prod-hero-mobile.png`。
