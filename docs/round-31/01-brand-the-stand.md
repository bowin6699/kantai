# Round 31 ·「看台 · THE STAND」品牌升级

> 上线记录：代码 `c126075`，生产 `BUILD_ID=F5Sq_4m-naQ-QslyRh7Tz`；本地门禁 38/38（68.3s）、生产门禁 38/38（71.0s）。全站零控制台报错、390×844 零横向溢出。

## 一、品牌规范

| 项 | 值 |
| --- | --- |
| 中文主品牌 | 看台 |
| 英文副标 | THE STAND |
| Slogan | 看台，专属于你的足球私人助理 |
| 品牌图标 | 皇家蓝底 + 翠绿速度线（源图 `icon-raw.jpg`） |
| 生产域名（不变） | https://onefootball.bwin369.fun |
| 品牌常驻位置 | `lib/brand.ts`（zh / en / slogan / tagline / description / colors / url） |

## 二、视觉资产（源图 → 产物）

| 产物 | 尺寸 | 质量 | 体积 |
| --- | --- | --- | --- |
| `public/images/hero-stadium-v2.webp` | 1920×815（源 1584×672，lanczos3 上采样） | WebP q84 | 225,408 B（< 250 KB） |
| `public/images/brand-icon-v2.webp` | 128×128 | WebP q90 | 3,256 B |
| `public/icon-192.png` | 192×192 | PNG RGBA | 18,362 B |
| `public/icon-512.png` | 512×512 | PNG RGBA | 84,874 B |
| `public/apple-touch-icon.png` | 180×180 | PNG RGBA | 16,920 B |
| `public/favicon.ico`（同时覆盖 `app/favicon.ico`） | 16 / 32 / 48 多尺寸 | PNG 载荷 ICO | 3,844 B |

- 转换工具：项目内 `sharp`（Node 24），源图取自用户上传附件（`hero-raw` 1584×672、`icon-raw` 1024×1024）。
- **防缓存**：头图换新文件名 `hero-stadium-v2.webp`（旧 `hero-stadium.webp` 仍保留在 `public/` 但已无引用）；图标在 metadata 中统一带 `?v=2`；`/images/*` 仍走 `next.config.ts` 的 `public, max-age=31536000, immutable`。
- 临时原图不落仓库（转换在 `/tmp` 完成后仅提交压缩产物）。

## 三、代码改动

| 文件 | 改动 |
| --- | --- |
| `lib/brand.ts` | 重写为「看台 / THE STAND / Slogan」，`url` 指向生产域名，色板沿用蓝红金 |
| `components/layout/BrandMark.tsx` | `BrandMark` 改为渲染 `brand-icon-v2.webp`（128px，默认 24% 圆角）；`BrandLockup` 中文「看台」+「THE STAND」双行，`whiteSpace: nowrap` 保证 390 不换行 |
| `app/layout.tsx` | `metadataBase` 用 `BRAND.url`；`keywords` 更新；新增 `icons`（favicon/192/512/apple，均 `?v=2`）；OG/Twitter 用新头图（1920×815） |
| `app/manifest.ts` | PWA `name/short_name/description` 走 BRAND；icons 换 `icon-192.png`、`icon-512.png`、`apple-touch-icon.png` |
| `components/home/HomeClient.tsx` | hero 图换 `hero-stadium-v2.webp`；左栏叠字改为「看台」主标题 + 「THE STAND」副标 + Slogan，场次行桌面端保留、手机端隐藏（避免 140px 头图溢出）；页脚改「看台 THE STAND · 全球足球数据聚合」 |
| `app/globals.css` | 浅色 hero 左侧文字保护渐变减淡（80/52/26/8% → 72% 处透明），露出更多球场画面；深色不变 |
| 13 处页脚/文案 | `fifaranking`、`referee`、`match`、`rumours`、`players`、`topnews`、`leagues`、`stadium`、`best-rated`、`coach`、`teams`、`NewsFeed` 占位、`design-spec` 等旧品牌文案统一替换 |
| `app/api/auth/code/route.ts`、`lib/mail.ts` | 登录验证码邮件标题/正文改为「看台」 |
| `app/icon.svg` | 删除（旧足球 SVG 会与新的 favicon 冲突） |

服务器侧（不进仓库）：`.data/mail.json` 的发件人别名/From 显示名由 `One Football` 改为 `看台`（地址不变，文件仍 600），已 `pm2 restart` 生效。

## 四、生产验收数据

### 1. 头图与布局

| 视口 | 头图高度 | 内容区 scrollH | 横向溢出 | 头图请求 |
| --- | --- | --- | --- | --- |
| 1440×900 | 194.39 px | 194 | 0 | 200 · image/webp · 225,408 B |
| 390×844 | 140 px | 140 | 0 | 同上（`naturalWidth 1920`） |

### 2. 文字对比度（像素采样：排除字形像素后取背景均值，WCAG 公式）

| 模式 | 元素 | 文字色 | 背景采样 | 对比度 |
| --- | --- | --- | --- | --- |
| 浅色 | 「看台」标题 | `#1a1f2c` | rgb(171,174,178) | **7.39:1** |
| 浅色 | Slogan | `#2f3644` | rgb(167,170,173) | **5.19:1** |
| 深色 | 「看台」标题 | `#f0f4f8` | rgb(27,31,38) | **14.95:1** |
| 深色 | Slogan | `#d3dae5` | rgb(26,31,38) | **11.78:1** |

均 ≥ WCAG AA 4.5:1。

### 3. 品牌与元信息

- `<title>`：`看台 THE STAND — 实时比分、赛程与数据`（子页面 `%s · 看台`，例：`阿森纳 vs 多特蒙德 · 看台`、`帮助中心 — 常见问题 · 看台`）。
- 导航：`看台 | THE STAND` + `/images/brand-icon-v2.webp`；1440 与 390 均单行，无换行/溢出。
- 图标链：`/favicon.ico?v=2`、`/favicon.ico?favicon.<hash>.ico`（Next 自动文件约定，同一图标）、`/icon-192.png?v=2`、`/icon-512.png?v=2`、`/apple-touch-icon.png?v=2`、`/manifest.webmanifest`。
- manifest：`name: 看台 THE STAND`、`short_name: 看台`、`theme_color: #3a76d8`、3 个 PNG 图标。
- 资源响应：头图/图标均 200；头图与导航图标 `cache-control: public, max-age=31536000, immutable`；favicon/PWA 图标 `public, max-age=0`（每次协商，`?v=2` 保证换版即生效）。

### 4. 全站旧品牌残留扫描（生产，真实 Chrome）

`/`、`/favourites`、`/all-leagues`、`/faq`、`/settings`、`/match/6106259`、`/leagues/47/overview` 七页：`一个足球|One Football` 命中 **0**，控制台 error **0**。

## 五、已知说明

1. Next 的 `app/favicon.ico` 文件约定会额外输出一条带 hash 的 `<link rel="icon">`，与新 metadata 指向同一张图，属正常重复。
2. 手机端（<1024px）头图只保留品牌叠字，场次数由下方日期条「共 N 场」承担，避免 140px 高度内拥挤。
3. 旧头图 `public/images/hero-stadium.webp` 暂留（无引用），便于必要时回滚；确认稳定后可删除。
4. `Onefootball GmbH` 等第三方主体名称、生产域名、部署脚本、Nginx/env/数据库路径均未改动。

## 六、截图

`docs/round-31/fix/`：

- 本地：`brand-home-1440-light.png`、`brand-home-1440-dark.png`、`brand-home-390-light.png`、`brand-home-390-dark.png`
- 生产：`prod-home-1440-light.png`、`prod-home-1440-dark.png`、`prod-home-390-light.png`、`prod-home-390-dark.png`
