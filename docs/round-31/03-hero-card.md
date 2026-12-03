# Round 31.2 — 首页「居中圆角 · 深蓝球场头卡」

## 1. 改前 / 改后

| 项 | 改前（Round 31.1） | 改后（Round 31.2） |
| --- | --- | --- |
| 形态 | 100% 满屏通栏暗黑横幅（`margin-inline: calc(50% - 50vw)`） | 与三栏同宽同左缘的居中圆角卡片 |
| 左右对齐 | 通栏，与下方三栏左缘一致但右缘通到屏幕边 | `cardX = gridX = asideX`（1440→56 / 1920→296 / 1280→36 / 390→12） |
| 高度 | `clamp(140px, 13.5vw, 210px)`（超宽屏被拉扁裁切） | 桌面固定 `136px`（`min-h 128px`）、390 自适应约 168px |
| 圆角/描边 | 无 | `border-radius 16px`、`overflow hidden`、暗色 `border white/10` |
| 阴影 | 无 | 桌面 `0 8px 24px rgba(15,36,84,.14)`；390 无阴影 |
| 遮罩 | 白雾渐变（左侧发灰、底部 56px 融底） | 品牌深蓝渐变（95deg / 390 105deg），画面更透、文字更稳 |
| 左侧文案 | 眉标 + 主标（Slogan）+ 场次行 + 独立微文案 | 三行：`THE STAND · 今日焦点` / Slogan / 动态副行「日期 · 今日共 N 场赛事 · 覆盖 M 项联赛」 |
| 右侧统计 | 纯白卡片（亮色突兀） | 深蓝毛玻璃胶囊：`#09132C/68 + blur12 + border white/18 + radius 14`，细竖线分隔 |
| 导航 | `max-w 1760 + px-4/lg:6` | `max-w 1400 + px-3/lg:6/xl:9`，桌面品牌 x 与头卡 x 一致 |

## 2. 精确参数

### 容器
- 外层 `.fm-hero-wrap`：`margin-top: 16px`，与三栏共用 `mx-auto w-full max-w-[1760px] px-3 md:px-5`
- 卡片 `.fm-hero-card`：`position: relative; isolation: isolate; border-radius: 16px; overflow: hidden`
  - `≥768px`：`height: 136px; min-height: 128px; box-shadow: 0 8px 24px rgba(15, 36, 84, .14)`
  - `.dark`：`border: 1px solid rgba(255,255,255,.1)`
- 内层 `.fm-hero-inner`：移动 `flex-col gap 10 padding 16`；桌面 `row / center / space-between / gap 24 / padding 20px 28px`

### 背景与遮罩
- 图 `.fm-hero-img`：`absolute inset-0; object-fit: cover; object-position: 50% 55%`
- 桌面 `::before`：`linear-gradient(95deg, rgba(11,28,66,.94) 0%, rgba(13,35,82,.78) 38%, rgba(13,35,82,.28) 68%, rgba(10,20,45,.22) 100%)`
- 390 `::before`：`105deg, rgba(11,28,66,.92) 0%, rgba(13,35,82,.78) 60%, rgba(10,20,45,.45) 100%`

### 文案
| 元素 | 规格 |
| --- | --- |
| `.of-hero-eyebrow` | 11px / 700 / `.18em` / `#93C5FD` |
| `.of-hero-title` | 移动 17px、桌面 21px / 800 / white / `tracking .04em` / `text-shadow 0 2px 8px rgba(0,0,0,.35)` |
| `.of-hero-sub` | 12.5px / `rgba(255,255,255,.84)` |

### 右侧统计胶囊
- `.fm-hero-stats`：`bg rgba(9,19,44,.68)` + `backdrop-filter blur(12px)` + `border 1px rgba(255,255,255,.18)` + `radius 14px`；移动 `gap 12 padding 9px 14px`，桌面 `gap 16 padding 12px 20px`
- `.fm-hero-stats-divider`：`1px × 28px`，`rgba(255,255,255,.16)`
- `.fm-hero-stat-label` 11px `white/72`；`.fm-hero-stat-num` 20px / 800 / tabular
- `.fm-hero-live-dot`：6px `#FB7185` + 18% 外发光；正在进行数字 `#FDA4AF`，覆盖赛事数字白色；单位「场 / 项」11px `white/72`

### 对齐关系
- 顶部导航容器：`max-w-[1400px] px-3 lg:px-6 xl:px-9` → 1440 下内边距 36px，品牌图标 x=56，与头卡/三栏左缘一致
- 头卡与三栏 wrapper 之间 16px（`.fm-hero-wrap` 16 + 三栏 `mt-4` 合并为 16）

## 3. 实测数据

### 本地（Chrome 158，构建 `v95IXGL8G8rmCUuK-ll6E`）

| 视口 | cardX | cardW | cardH | gridX | asideX | gapTop | gapGrid | navPad | brandX | navRows | overflow |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1440 light | 56 | 1328 | 136 | 56 | 56 | 17 | 16 | 36px | 56 | 1 | 0 |
| 1920 light | 296 | 1328 | 136 | 296 | 296 | 17 | 16 | 36px | 296 | 1 | 0 |
| 1280 light | 36 | 1208 | 136 | 36 | 36 | 17 | 16 | 36px | 36 | 1 | 0 |
| 390 light | 12 | 366 | 167.8 | 12 | — | 17 | 16 | 12px | 12 | 1 | 0 |
| 1440 dark | 56 | 1328 | 136 | 56 | 56 | 17 | 16 | 36px | 56 | 1 | 0 |
| 390 dark | 12 | 366 | 169.8 | 12 | — | 17 | 16 | 12px | 12 | 1 | 0 |

- 统计胶囊：`rgba(9,19,44,.68)` / `radius 14px` / `blur(12px)` / 高 64.5px；数字 20px，live `rgb(253,164,175)`、覆盖赛事 `rgb(255,255,255)`
- 主标 21px（390 17px）；副行动态文案「11月26日星期四 · 今日共 78 场赛事 · 覆盖 30 项联赛」
- 暗色：桌面卡阴影存在（`rgba(15,36,84,.14) 0 8px 24px`）、390 无阴影；深色描边生效

### 生产（`https://onefootball.bwin369.fun`，commit `852173e`，`BUILD_ID=v95IXGL8G8rmCUuK-ll6E`）

| 视口 | cardX | gridX | asideX | gapTop | gapGrid | navPad | brandX | navRows | overflow |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1440 light / dark | 56 | 56 | 56 | 17 | 16 | 36px | 56 | 1 | 0 |
| 1920 light / dark | 296 | 296 | 296 | 17 | 16 | 36px | 296 | 1 | 0 |
| 1280 light / dark | 36 | 36 | 36 | 17 | 16 | 36px | 36 | 1 | 0 |
| 390 light / dark | 12 | 12 | — | 17 | 16 | 12px | 12 | 1 | 0 |

## 4. 改动文件

| 文件 | 内容 |
| --- | --- |
| `app/globals.css` | 删除 Round 31.1 满屏横幅样式；新增 `.fm-hero-wrap/.fm-hero-card/.fm-hero-img/.fm-hero-inner/.of-hero-*/.fm-hero-stats*` |
| `components/home/HomeClient.tsx` | Hero 改居中圆角卡；新增 `heroDateText`、`heroLeagueCount`；三栏 wrapper/grid 上边距 |
| `components/layout/TopNav.tsx` | 容器 `max-w-[1400px] px-3 lg:px-6 xl:px-9`，与头卡/三栏对齐 |
| `app/globals.css` `.of-brand-name` | 字距 `0.16em`（390 保持 `.14em`）、单色 `var(--fm-ink)` |

## 5. 截图

`docs/round-31/fix/`
- `local-hero-card-1440-light.png` / `local-hero-card-1440-dark.png` / `local-hero-card-390-light.png` / `local-hero-card-390-dark.png`
- `prod3-hero-card-1440-light.png` / `prod3-hero-card-1440-dark.png` / `prod3-hero-card-390-light.png` / `prod3-hero-card-390-dark.png`

## 6. 验收结论

- 头卡与三栏左右严格对齐：`cardX = gridX = asideX`（1440/1920/1280/390）
- 头卡与导航 17px、与三栏 16px，符合 16–18px 要求
- 深蓝渐变分层（.94/.78/.28/.22），无死黑、无白雾；暗色仅加描边与阴影
- 毛玻璃胶囊参数与清晰度达标（bg .68 / blur 12 / border white/18），数字 20px tabular
- 1440/390 × 亮/暗 8 组零横向溢出、导航单行
- 本地构建 `BUILD_ID=v95IXGL8G8rmCUuK-ll6E`；本地门禁 38/38（63.5s）、生产门禁 38/38（63.8s）
