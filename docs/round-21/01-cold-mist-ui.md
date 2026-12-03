# Round 21：冷雾钛白（Cold Mist Titanium）视觉升级

日期：2026-11-24
范围：全站底色/表面/边框/文字色板、首页球场全景氛围头图、毛玻璃吸顶、LIVE 呼吸脉冲、卡片做减法、全站数字等宽。
硬性原则：不改动功能、不改动三栏/子页面布局骨架、不改动队徽图片颜色、保留现有独立 CSS `scale` 悬停机制、门禁 38/38 不退化。

---

## 一、色板：暖奶油 → 冷雾钛白（浅色）/ 夜场深蓝灰（深色）

只改令牌（`app/globals.css` 的 `:root` 与 `.dark`），组件层本来就走 `var(--fm-*)`，因此一次改完全站生效。
旧别名 `--color-page/card/line/line-soft/ink*`（`app/globals.css:26-34`）同步更新，避免遗留暖色。

| 令牌 | 浅色（旧 → 新） | 深色（旧 → 新） | 用途 |
|---|---|---|---|
| `--fm-page` | `#f1efea` → `#f5f7fa` | `#111110` → `#0f131a` | 页面底色 |
| `--fm-card` | `#faf9f6` → `#ffffff` | `#181715` → `#171d26` | 卡片/表格表面 |
| `--fm-surface-2` | `#f6f4ee` → `#f3f5f9` | `#1f1d1a` → `#1b222d` | 次级底（分组头、浅色块） |
| `--fm-hover` | `#f2efe8` → `#eef2f7` | `#221f1b` → `#1e2633` | 悬停/次级高亮 |
| `--fm-line` | `#e3dfd5` → `#e4e9f0` | `#2b2926` → `#263040` | 发丝线/边框 |
| `--fm-line-soft` | `#ece8de` → `#eef1f6` | `#242220` → `#202836` | 更弱分割线 |
| `--fm-ink` | `#24211b` → `#1a1f2c` | `#f5f3ee` → `#f0f4f8` | 主正文 |
| `--fm-ink-2` | `#3d3a33` → `#2f3644` | `#dcd8ce` → `#d3dae5` | 次级文字 |
| `--fm-ink-3` | `#6e6a60` → `#647084` | `#a29c90` → `#8e9bae` | 弱文字（meta） |
| `--fm-ink-4` | `#a39e93` → `#8b96a8` | `#78736a` → `#64718a` | 最弱文字 |
| `--fm-skeleton` | `#eae6dc` → `#e9edf3` | `#242220` → `#1b222d` | 骨架屏 |
| `--fm-skeleton-shine` | `#f4f1ea` → `#f3f6fa` | `#2e2b27` → `#232c3a` | 骨架高光 |
| `--fm-shadow` | `none` → `0 1px 3px rgba(15,23,42,.04)` | `none` → `0 1px 3px rgba(0,0,0,.35)` | 卡片环境投影 |
| `--fm-shadow-lg` | `rgba(22,21,19,.4)` → `rgba(15,23,42,.25)` | 保持 | 大浮层 |
| `--sh-1/2/3` | `rgba(22,21,19,*)` → `rgba(15,23,42,*)` | — | 通用阴影三档 |

新增令牌：

- 浅色：`--fm-glass: rgba(245,247,250,.80)`、`--fm-glass-strong: rgba(245,247,250,.88)`、`--fm-hero-scrim: 245,247,250`
- 深色：`--fm-glass: rgba(15,19,26,.80)`、`--fm-glass-strong: rgba(15,19,26,.90)`、`--fm-hero-scrim: 15,19,26`

强调色（巴萨蓝红金）全部保留原值不动：`--blue #3470d0 / --blue-light #5b9bd5 / --blue-hover #2f66c8 / --link #2f6bd0 / --garnet #c8365f / --garnet-hover #b3294f / --gold #f2c230`（深色按既有亮一档）。

旧暖色残留清理：全站只剩 `app/design-spec/page.tsx` 的色板对照表与 `globals.css` 令牌定义本身，已同步为新值；组件层 0 处硬编码暖色。

---

## 二、首页「球场全景氛围头图」

素材：用户提供的 3144×1334 球场全景（`Gemini_Generated_Image_rdv27rrdv27rrdv2.jpeg`）。
转码：Electron/Chromium canvas 等比裁切为 21:9（2100×900，`object-position: right`），WebP q=0.74 → **113KB**，输出 `public/images/hero-stadium.webp`（<150KB 要求）。

实现（`components/home/HomeClient.tsx` + `app/globals.css`）：

- 容器 `.fm-hero`：`position: relative; isolation: isolate; overflow: hidden; min-height: 132px`，桌面 `min-height: 178px`（落在 160–190 区间）；移动端 132px（落在 120–140 区间）。头图只出现在首页，子页面不叠加。
- 图片 `.fm-hero-img`：绝对定位铺满、`object-fit: cover`、`object-position: right bottom`（露出草皮与看台，而不是只看到看台上半截）、`fetchPriority="high"` + `decoding="async"`（首屏不闪）。
- 左侧文字保护 `.fm-hero::before`：`linear-gradient(90deg, var(--fm-page) 0%, 94% 26%, 60% 42%, 12% 60%, transparent 78%)` —— 0–26% 基本为实底 `#f5f7fa`，文字区对比度见下文。
- 底部融底 `.fm-hero::after`：高 56px，`linear-gradient(to bottom, transparent, var(--fm-page))`，下沿无线。
- 深色夜场 `.dark .fm-hero-dim`：`rgba(15,19,26,.58)` 暗幕 + 图片 `brightness(.82) saturate(.9)`，左侧渐变改为深底，自动变成沉浸式夜场灯光。
- 右侧实时数据 `.fm-hero-stats`：压在照片上，加 74%（深色 62%）页面底色的毛玻璃胶囊 + `blur(10px)`，保证「正在进行 / 覆盖赛事」在浅色照片上依旧清晰。
- 布局：桌面仍是「左标题 + 右数据」一行（原 hero 结构与文字不变）；移动端首次露出头图，标题与数据两行堆叠，不改变下方三栏骨架。

文字对比度（真实截图逐像素采样，「文字 bbox 区域背景亮度分位」法；墨色 `#1a1f2c` vs 页面 `#f5f7fa` 理论上限 15.33:1）：

| 区域 | 浅色 p50 / p90 | 深色 p50 | 结论 |
|---|---|---|---|
| h1「今天 153 场」 | 15.33:1 / 15.33:1 | 16.42:1 | 远超 WCAG AA 4.5:1 |
| 小标签「今日焦点 · …」 | 15.33 / 15.33 | 16.53 | 同上 |
| 右侧数据胶囊 | 12.42 / 13.15 | 13.91 | 同上 |

---

## 三、四项科技感微升级

1. **毛玻璃吸顶**（顶栏 / 二级吸顶栏 / 底部导航）
   - 新类 `.fm-glass-nav`、`.fm-glass-bar`：`background: var(--fm-glass)` + `backdrop-filter: blur(14px) saturate(160%)`（含 `-webkit-` 前缀）。
   - `.fm-sticky-bar`（首页日期条）：`--fm-glass-strong`（0.88 不透明度）+ `blur(18px)`——保留早期「半透会让下面比赛行透上来像被切一半」的教训，用更高不透明度 + 更强模糊规避。
   - 降级：`@supports not (backdrop-filter…)` 时回退实色 `var(--fm-card)`。
   - 顶栏底缘装饰线 `.fm-glass-nav::after`：1px `linear-gradient(90deg, rgba(58,118,216,.28), rgba(200,54,95,.28), transparent)`，保留顶部原有 2px 渐变条。
   - 实测：`/`、`/leagues/47/overview` 滚动 600–700px 时，内容在吸顶条下模糊透出（截图 `prod-glass-nav-light.png` / `prod-glass-nav-dark.png` / `prod-glass-tabs.png`）。

2. **LIVE 柔和呼吸脉冲**
   - 原 `fm-pulse`（1.4s 呼吸：opacity 1→.35、scale 1→.82）保留，新增 `::after` 扩散环：1px 巴萨红描边、`inset: -2px`、2s `ease-out` 无限循环、`scale .9→2.6`、opacity .45→0。
   - 只作用于带 `.fm-pulse` 的直播红点（首页 hero / 筛选 chip / 比赛行 / 比赛详情 LIVE / tv-guide / fifaranking / PlayByPlay），静默无 Live 时不动画。
   - `prefers-reduced-motion: reduce`：`.fm-pulse` 动画全关 + `.fm-pulse::after{display:none}`（构建产物已验证）。
   - 计算样式实测：`animation: fm-pulse 1.4s`、`::after: fm-live-ring 2s`、`border-color: rgb(200,54,95)`、初始 opacity .45。

3. **卡片做减法**
   - `.fm-glass`（全站卡片基类）追加 `box-shadow: 0 1px 3px rgba(15,23,42,.04)`；边框统一 `--fm-line`（冷灰蓝）；悬停阴影沿用既有 `rgba(15,23,42,.08)` 冷色。
   - 独立 `scale` 悬停机制未改：`.hv-card`（内层 1.02）/`.hv-line`（1.015）/`.hv-row`（内层 1.03）逻辑与选择器保持原样。

4. **全站数字等宽**
   - `body { font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1 }`（原先只有 `.fm-kbd` 等局部启用）。
   - 运行时实测 `getComputedStyle(document.body).fontVariantNumeric === "tabular-nums"`。

---

## 四、验证

- `npx tsc --noEmit`：0 错。
- 干净重建：`rm -rf .next && NODE_OPTIONS=--max-old-space-size=3000 ./node_modules/.bin/next build` → `exit=0`，`BUILD_ID=sOjJ-WN7ZFDA9SCb_Y5oa`。
- 本地门禁：`ACCEPT_BASE=http://127.0.0.1:3101 node scripts/accept.mjs` → **38/38，72.6s**。
- 计算样式实测（浅色 1440×900）：`--fm-page #f5f7fa`、`--fm-card #fff`、hero 178×1328、图片 2100×900 已加载、`object-position: 100% 100%`、导航 `rgba(245,247,250,.8)` + `blur(14px) saturate(1.6)`、日期条 `blur(18px)`。
- 计算样式实测（深色）：`--fm-page #0f131a`、`--fm-card #171d26`、`--fm-ink #f0f4f8`、正文/页面对比 16.84:1、`--fm-ink-3` 6.6:1、导航 `rgba(15,19,26,.8)`。
- 子页面确认：`/news`、`/tv-guide`、`/leagues/47/overview` 无 `.fm-hero`，保持纯色；`/tv-guide` 全冷色、无暖色残留。
- 横向溢出：`body.scrollWidth 1425 < 1440`，`overflowX:false`。

## 五、改动文件

- `app/globals.css`：色板令牌（浅/深）、`--fm-glass*`、`.fm-glass` 阴影、`.fm-sticky-bar` 毛玻璃、`.fm-glass-nav/.fm-glass-bar`、`@supports` 降级、`.fm-glass-nav::after` 渐变线、`.fm-pulse::after` + `@keyframes fm-live-ring`、reduced-motion 关闭、`body` 等宽数字、`.fm-hero*` 全量样式、`--sh-*` 冷色化。
- `components/home/HomeClient.tsx`：hero 改为「头图 + 渐隐 + 毛玻璃数据胶囊」结构（移动端首次显示 hero）。
- `components/layout/TopNav.tsx`：`fm-glass-nav`。
- `components/match/TabsBar.tsx`、`components/layout/BottomNav.tsx`：`fm-glass-bar`。
- `app/design-spec/page.tsx`：色板对照表更新为冷雾钛白/夜场。
- `public/images/hero-stadium.webp`（新增，113KB）。

## 六、截图

- `docs/round-21/fix/prod-home-hero-light.png`（浅色首屏，头图 + 毛玻璃数据胶囊）
- `docs/round-21/fix/prod-home-hero-dark.png`（深色夜场首屏）
- `docs/round-21/fix/prod-home-mobile.png`（移动端 132px 头图）
- `docs/round-21/fix/prod-glass-nav-light.png` / `prod-glass-nav-dark.png`（滚动 700px，毛玻璃穿透）
- `docs/round-21/fix/prod-glass-tabs.png`（联赛二级吸顶栏穿透）
- `docs/round-21/fix/prod-tv-guide.png`、`prod-news.png`（子页面纯色、无头图、无暖色残留）

---

## 七、生产验收（https://onefootball.bwin369.fun）

- 部署：commit `68b4cd5`，`bash scripts/deploy.sh --local-build`（源码 push 到裸库 + `.next` rsync + 清 `of_html` 缓存 + pm2 restart）。
- 生产 `BUILD_ID = sOjJ-WN7ZFDA9SCb_Y5oa`（与本地一致）。
- 生产门禁：`ACCEPT_BASE=https://onefootball.bwin369.fun node scripts/accept.mjs` → **38/38，exit=0，164.5s**。
- 生产计算样式（浅色 1440×900，真实 Chromium）：

  ```json
  {
    "theme": "js",
    "page": "#f5f7fa", "card": "#fff", "ink": "#1a1f2c",
    "hero": "1328x178", "heroImgLoaded": true, "heroImgSrc": "/images/hero-stadium.webp",
    "navBg": "rgba(245, 247, 250, 0.8)",
    "navBlur": "blur(14px) saturate(1.6)",
    "stickyBlur": "blur(18px) saturate(1.6)",
    "bodyBg": "rgb(245, 247, 250)",
    "tabular": "tabular-nums",
    "oldWarmToken": false
  }
  ```

- 生产 CSS 产物核对（`/_next/static/chunks/3sh40e1i3fj17.css`）：`fm-live-ring` ×1、`fm-pulse:after{display:none}`（reduced-motion）×1、`hv-card` ×1、`hv-line` ×1、`--fm-page:#f5f7fa` ×1、旧暖纸 `#f1efea` **0 处**。
  → 独立 `scale` 悬停机制（`.hv-card`/`.hv-line`/`.hv-row`）规则原样保留，未退化。
- 生产头图资源：`GET /images/hero-stadium.webp` → `200`，`113450` bytes，`image/webp`。
- 子页面（`/news`、`/tv-guide`、`/leagues/47/overview`）生产首屏无 `.fm-hero`，保持纯色简洁。
- 生产截图（本目录 `fix/`）：`prod-home-hero-light.png`、`prod-home-hero-dark.png`、`prod-home-mobile.png`、`prod-glass-nav-light.png`、`prod-glass-nav-dark.png`、`prod-glass-tabs.png`、`prod-tv-guide.png`、`prod-news.png`。

---

## 八、首屏头图缓存优化（随后追加）

首次上线后核对响应头，`/images/hero-stadium.webp` 为 `cache-control: public, max-age=0`（Next 对 `public/` 的默认值），意味着每次进首页都要回源 304，头图白白多一次往返。

修法：`next.config.ts` 增加

```ts
async headers() {
  return [
    {
      source: "/images/:path*",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    },
  ];
}
```

- commit `543b6ae`，`BUILD_ID = mM-_7_a6ifcKBc8yt6Hsf`，同样走 `deploy.sh --local-build` 上线。
- 生产核实：`curl -I https://onefootball.bwin369.fun/images/hero-stadium.webp` → `cache-control: public, max-age=31536000, immutable`。
- 服务器本机实测：`/` 8.8ms、`/leagues/47/overview` 105ms、头图 2ms（应用层无退化；跨境链路测速时页面整体传输会受链路带宽影响，与本次改动无关）。
- 二次生产门禁：**38/38，exit=0，176.4s**。
