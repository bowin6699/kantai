# Round 32.1 · 深红毛体「看台」图标 v3 + 导航栏品牌区图标化

- 代码：`f0d228a`（图标与资源）+ `91fedde`（移动端尺寸修正）；生产 `BUILD_ID=BDXRnQxPhwNJLJ-x7dMAW`
- 门禁：本地 38/38（68.4s）、生产 38/38（68.5s）

## 一、图标资产（全部基于新素材 `kantao_mao_final_7A0A11.png` 1024×1024）

素材为深红（#7A0C0C 量级）底 + 白色毛体「看台」。用 `sharp` 重新生成：

| 文件 | 尺寸 | 字节 | 说明 |
|---|---|---|---|
| `public/images/brand-icon-v3.webp` | 128×128 | 5,158 | 导航 Logo，22% 柔和圆角（alpha 透明角） |
| `public/favicon.ico` + `app/favicon.ico` | 16/32/48 | 6,536 | 三尺寸 PNG 载荷、`ensureAlpha` RGBA 容器 |
| `public/icon-192.png` | 192 | 21,157 | PWA |
| `public/icon-512.png` | 512 | 113,505 | PWA |
| `public/apple-touch-icon.png` | 180 | 19,735 | iOS 主屏 |

- `app/layout.tsx` 的 `icons` 全部升级为 `?v=3`（favicon / icon-192 / icon-512 / apple / shortcut），注释同步。
- `app/manifest.ts` 三个图标加 `?v=3`。
- 生成后删除临时根目录 `icon-raw.png`，未提交。

素材来源说明：用户提到的 `./icon-raw.png` 未出现在仓库根目录，实际使用本轮附件原图（1024×1024 JPEG）落地为临时文件后生成，产物与附件一致。

## 二、导航栏 Brand 区去重

| 项 | 改前 | 改后 |
|---|---|---|
| 结构 | 图标 + 「看台 / THE STAND」两行文字（58px 列） | 仅单枚圆角图标作为首页入口 |
| 桌面尺寸 | 28×28 | **36×36**（radius 9px），在 57px 顶栏内垂直居中（top 10，中心 28） |
| 移动尺寸 | 28×28 | **32×32**（radius 8px），垂直居中（top 12，中心 28） |
| 可访问性 | `aria-label="看台 THE STAND"` | 保留 `role="img"` + `aria-label` + `title="看台"`，锁屏阅读器仍可识别 |
| 文字标识 | 导航里重复出现 | 仅保留在首页深蓝头卡、设置页品牌卡、页脚 |

**踩坑**：`BrandMark` 组件用**内联** `width/height`，会压过 `@media (max-width:767px)` 的 32px 规则（首次上线实测 390 仍是 36px）。修正为导航 lockup 直接渲染原生 `<img className="brand-lockup-icon">`（只保留 HTML 尺寸属性做占位），尺寸完全由 `app/globals.css` 的 `.brand-lockup-icon` + 断点控制。

## 三、生产实测

| 检查 | 1440 亮 | 1440 暗 | 390 亮 | 390 暗 |
|---|---|---|---|---|
| 图标渲染尺寸 | 36×36 | 36×36 | **32×32** | **32×32** |
| 图标自然尺寸 | 128×128 | 128×128 | 128×128 | 128×128 |
| x / top | 56 / 10 | 56 / 10 | 12 / 12 | 12 / 12 |
| 导航行数 | 1 | 1 | —（汉堡/底栏） | — |
| 横向溢出 | 0 | 0 | 0 | 0 |
| 无障碍 | aria「看台 THE STAND」、title「看台」 | 同左 | 同左 | 同左 |

资源可用性（生产）：

| URL | 状态 | 大小 |
|---|---|---|
| `/images/brand-icon-v3.webp` | 200 image/webp | 5,158 B（immutable 1 年） |
| `/favicon.ico?v=3` | 200 image/x-icon | 6,536 B |
| `/icon-192.png?v=3` | 200 image/png | 21,157 B |
| `/icon-512.png?v=3` | 200 image/png | 113,505 B |
| `/apple-touch-icon.png?v=3` | 200 image/png | 19,735 B |
| `/manifest.webmanifest` | 200 | 图标均带 `?v=3` |

## 四、截图

`docs/round-32/fix/`：`prod-brand3-1440-light.png`、`prod-brand3-1440-dark.png`、`prod-brand3-390-light.png`、`prod-brand3-390-dark.png`（视口截图）与对应 `-top.jpg`（顶栏裁切）。

## 五、备注

- 首页头卡、设置页 `BrandMark size={46}`、错误页 `size={54}` 继续使用同一枚 v3 图标（组件已切到 `brand-icon-v3.webp`）。
- `app/favicon.ico` 由 Next 文件约定自动输出 `<link rel="icon" href="/favicon.ico?favicon.<hash>.ico">`，内容已替换为新图，老用户刷新即生效。
