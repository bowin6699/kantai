# Round 31.1 · 导航品牌区排版 + Hero 暗角与白字精修

> 上线记录：代码 `81b5788`，生产 `BUILD_ID=5bcj91kh-aWXCvhSTGDp-`；本地门禁 38/38（62.6s）、生产门禁 38/38（65.4s）。

## 一、导航栏品牌区（桌面 + 390×844）

| 项 | 改前 | 改后 |
| --- | --- | --- |
| 中文主标配色 | `.of-grad-text` 蓝→酒红渐变（与蓝绿图标割裂） | **单色主墨色**：亮色 `#1A1F2C`、暗色 `#F0F4F8`（`var(--fm-ink)`） |
| 英文副标配色 | `var(--fm-ink-4)` | `var(--fm-ink-3)`：亮色 `#647084`、暗色 `#8E9BAE` |
| 主标字号/字距 | 16px / `-0.02em`（偏紧） | 16px / **`0.14em`**（390 为 `0.12em`），`font-weight: 800`，`line-height 1.15` |
| 副标字号/字距 | 10px / `0.2em`（过宽） | **10px**（390 为 9px）/ `0.12em`（390 为 `0.1em`），`leading-none` |
| 两行间距 | `mt-[5px]` | **`gap: 2px`**，左对齐 |
| 图标与文字 | `gap-2` | **`gap-2.5`**，整体 `items-center` 与 56px 顶栏垂直居中 |
| 换行防护 | 仅 `nowrap` | `of-brand` 容器 `flex shrink-0 items-center whitespace-nowrap`，390 零换行、零横向溢出 |

实现：`components/layout/BrandMark.tsx` + `app/globals.css` 的 `.of-brand / .of-brand-name / .of-brand-sub`（字距/断点集中管理，避免行内样式无法响应式）。

## 二、Hero 头图遮罩与叠字

### 遮罩
- 删除：亮色模式左侧 `--fm-page` 80/52/26/8% 白雾、底部 56px 页面色融底（`.fm-hero::after`）。
- 新增：**深海夜色暗角**（亮/暗模式一致）——
  - 桌面：`linear-gradient(90deg, rgba(10,16,30,.88) 0%, rgba(10,16,30,.62) 34%, rgba(10,16,30,.18) 62%, rgba(10,16,30,.04) 100%)`
  - 390：`linear-gradient(90deg, rgba(10,16,30,.88) 0%, rgba(10,16,30,.68) 60%, rgba(10,16,30,.35) 100%)`
- 底部仅留 `1px` 发丝线收边；`.fm-hero-dim` 置空（不再叠加灰雾）。

### 叠字（亮/暗模式取值一致，不随 `--fm-ink` 变化）
| 层级 | 规格 |
| --- | --- |
| 眉标 `THE STAND` | 11px / 600 / `tracking 0.2em` / uppercase / `#93C5FD` / `text-shadow 0 1px 4px rgba(0,0,0,.6)`（右侧附「今日焦点 · 日期」白 66%，390 隐藏） |
| 主标题 `看台` | 24px（桌面 30px）/ 800 / `tracking 0.14em` / 纯白 `#FFF` / `text-shadow 0 2px 10px rgba(0,0,0,.55)` |
| Slogan | 12px（桌面 14px）/ 500 / `rgba(255,255,255,.92)` / `text-shadow 0 1px 6px rgba(0,0,0,.55)` |
| 场次 | 半透明黑毛玻璃胶囊：`bg-black/35 + blur(6px) + border-white/15`，文字 `rgba(255,255,255,.92)` |

### 右侧「正在进行 / 覆盖赛事」卡片
- 亮色：`bg-white/92 + blur(12px) + border-white/60 + 双层阴影`；暗色：`bg-[#121824]/88 + border-white/12`，数字与标签在草皮上锐利可读。
- 390×844：头图内隐藏该卡片（四行叠字在 140px 内完整展示，不再挤压）。

## 三、生产实测（真实 Chrome 158，1440 与 390×844）

### 导航品牌区
| 视口 | 主标色 | 副标色 | 副标字号 | 字距（主标） | 品牌区宽 × 高 | 换行 | 横向溢出 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1440 亮 | `rgb(26,31,44)` | `rgb(100,112,132)` | 10px | 2.24px | 105.9 × 30.4 | 无（nowrap） | 0 |
| 1440 暗 | `rgb(240,244,248)` | `rgb(142,155,174)` | 10px | 2.24px | 105.9 × 30.4 | 无 | 0 |
| 390 亮 | `rgb(26,31,44)` | `rgb(100,112,132)` | 9px | 1.92px | 97.5 × 29.4 | 无 | 0 |
| 390 暗 | `rgb(240,244,248)` | `rgb(142,155,174)` | 9px | 1.92px | 97.5 × 29.4 | 无 | 0 |

品牌区中心 Y=28.0，顶栏高 57（中心 28.5）→ 垂直居中。

### Hero 四行叠字对比度（像素采样背景均值，WCAG 公式）
| 模式 / 视口 | 眉标 | 看台 | Slogan | 场次 |
| --- | --- | --- | --- | --- |
| 1440 亮 | **9.97:1** | **19.16:1** | **17.77:1** | 18.60:1 |
| 1440 暗 | **10.03:1** | **19.16:1** | **17.77:1** | 18.60:1 |
| 390 亮 | **9.20:1** | **14.64:1** | **13.28:1** | 18.60:1 |
| 390 暗 | **9.50:1** | **15.57:1** | **14.38:1** | 18.60:1 |

全部远高于 WCAG AA 4.5:1。

### 布局
- `document.scrollWidth - innerWidth = 0`（1440 / 390，亮/暗四组）。
- 头图高度 194.39px（1440）/ 140px（390），内容区 `scrollHeight ≤` 容器高，无裁切。

## 四、改动文件

- `components/layout/BrandMark.tsx`：`BrandLockup` 改单色 + 新类名结构（去掉 `.of-grad-text`）。
- `app/globals.css`：新增 `.of-brand*`、`.of-hero-eyebrow/-date/-name/-slogan/-count`；重写 `.fm-hero::before`（含 390 变体）、移除 `.fm-hero::after` 白雾、`.fm-hero-dim` 置空、`.fm-hero-stats` 亮/暗玻璃卡。
- `components/home/HomeClient.tsx`：Hero 叠字结构改为「眉标 → 看台 → Slogan → 场次胶囊」；右侧统计卡 `hidden lg:flex`（仅桌面）。

## 五、截图

`docs/round-31/fix/`：

- 本地：`brand2-home-1440-light.png`、`brand2-home-1440-dark.png`、`brand2-home-390-light.png`、`brand2-home-390-dark.png`
- 生产：`prod2-home-1440-light.png`、`prod2-home-1440-dark.png`、`prod2-home-390-light.png`、`prod2-home-390-dark.png`
