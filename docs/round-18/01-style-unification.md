# Round 18 · 全站样式统一（悬停 / 字号 / 配色）

> 用户 2026-11-23 18:28 下达：不改布局、功能、奶油底色、队徽颜色，只修三件事：
> ①补齐悬停放大 ②统一字体字号字重 ③统一配色（清旧深蓝、蓝红金一致）。
> 线上提交：`15a0b20`，生产门禁 38/38。

## 一、悬停放大

### 1.1 为什么之前"写了 scale 但看不出来"

| 场景 | 之前 | 问题 | 现在 |
|---|---|---|---|
| 首页比赛条目、顶级联赛行等**全宽行** | 整行 `scale 1.03` | 行宽 697px，放大后左右各溢出 10.5px，被卡片 `overflow-clip` 裁掉；纵向只长 1.3px → 肉眼几乎无变化 | 行**不缩放**（只做底色 + 阴影），行的内容层 `[data-zoom-inner]` 缩放 1.03：内容在 12px 内边距里长大，完整可见 |
| 二级标签 / 导航 / 胶囊 | 命中全局 `a[href]` 的 1.03 | 与需求 1.05 不符，且选择器特异度被基础规则压住 | 语义钩子 `data-tab` / `data-chip` / `data-nav` + 专用 1.05 规则；选择器写成 `a[href][data-tab]:hover` 与基础规则打平后用文件顺序覆盖 |
| 极小的按钮/胶囊 | 1.05 已生效，但被相邻行 z-index 压住 | 放大时被邻居覆盖 | hover 时 `z-index: 6` |

### 1.2 实现方式（一处全局，不逐页加类）

`app/globals.css` 末尾「悬停放大补充」区块：

- 大元素：`scale: 1.03`（全宽行用 `.hv-row:hover [data-zoom-inner]`）
- 小元素：`scale: 1.05`（`a[href][data-tab]` / `button[data-chip]` / `a[href][data-nav]`）
- 阴影：`0 6px 16px rgba(0,0,0,.10)`；过渡：`scale/box-shadow/背景/颜色`，`--dur-3`(240ms) / `--dur-2`(180ms)，缓动 `--ease-out`
- 只在 `@media (hover: hover) and (pointer: fine)`；`prefers-reduced-motion` 全关
- **用独立的 `scale` 属性而不是 `transform: scale()`**：上一轮两个线上 bug（阵容头像悬停偏移 76px、首页日期条箭头悬停整块抖 56px）的根因就是 `transform: scale` 覆盖了元素自身的 `translate` 定位；独立属性与 translate 叠加，不覆盖定位。视觉参数与用户要求完全一致。

### 1.3 覆盖清单

| 页面 | 组件 | 钩子 | 实测（生产，1440×900） |
|---|---|---|---|
| 首页 `/` | 中间赛程列表比赛条目 | `.hv-row` + `[data-zoom-inner]` | 6/6 缩放，内容层 w+20.9px |
| 首页 `/` | 左侧「顶级联赛」列表项 | `.hv-row` + `[data-zoom-inner]` | 6/6，内容层 w+5.3px |
| 首页 `/` | 筛选按钮（直播 / 电视播出 / 地区） | `button[data-chip]` | 6/6，w+2.8px（5%） |
| 联赛详情 `/leagues/47/overview` | 顶部二级导航（概览/赛程/积分榜/数据/转会） | `a[data-tab]` | 5/5，w+3.1px（5%） |
| 联赛详情 | 右栏「赛程与赛果」每张比赛小卡片 | `.hv-row` + 内层 | 6/6，w+9.8px |
| 联赛积分榜 `/leagues/47/table` | 筛选胶囊（全部/主场/客场/近况/xG） | `button[data-chip]` | 5/5，w+2.5px（5%） |
| 联赛积分榜 | 每一行球队 | `tr[data-srow]` | 6/6，整行 w+26.5px（2%） |
| 比赛详情 `/match/...` | 子导航（赛况/阵容/数据/积分榜/交锋/文字直播） | `a[data-tab]` | 6/6，w+3.4px（5%） |
| 球队页 / 球员页 tabs | 同 TabsBar / PlayerTabs | `a[data-tab]` | 同上 |
| 首页右栏积分榜 | 联赛 chips | `button[data-chip]` | 5% |

保留的刻意排除项（不放大，避免无意义抖动）：
- 段落 / 标题内的行内文字链接：只加下划线（放大文字会带动段落回流）。
- 表格行内的链接：整行已缩放，行内链接若再放大列会错位（`scale: none`）。
- 移动端底部导航：手机不触发悬停（`hover: none`），行为保持原样。

## 二、字体 / 字号 / 字重层级

### 2.1 新增令牌（`app/globals.css`）

```
--fs-10 / 12 / 13 / 14 / 15 / 16 / 20 / 24
--fs-h1: 24px (700)   --fs-h2: 20px (600)   --fs-h3: 16px (600)
--fs-body: 14px (400, line-height 1.6)      --fs-small: 12px
--fs-nav: 15px (600)  --fs-tab: 14px (500，选中 600)   --fs-more: 13px (500)
```

对应语义类：`.t-h1 / .t-h2 / .t-h3 / .t-body / .t-meta / .t-nav / .t-tab / .t-more`。

### 2.2 修正层级倒挂

| 位置 | 修复前 | 修复后 | 类 |
|---|---|---|---|
| 顶部主导航（比赛/新闻/转会…） | 14px / 500 | **15px / 600** | `.t-nav` |
| 二级标签（概览/赛程/赛况/阵容…） | 14px / 600（比主导航更粗） | **14px / 500，选中 600** | `.t-tab` |
| 页面大标题 | 20px / 600 | **24px / 700** | `.t-h1` |
| 卡片/区块标题 | 16px / 580 | **20px / 600（h2）/ 16px / 600（h3）** | `.t-h2` / `.t-h3` |
| 「查看全部」类链接 | 14px / 600，纯黑 | **13px / 500，`--link` 蓝，hover `--blue-hover`** | `.link-more` |

### 2.3 比分统一组件

新增 `components/match/ScorePill.tsx`，首页赛程行与联赛页「赛程与赛果」共用同一套：

- 规格：浅底 `--fm-surface-2` + 1px 发丝边 `--fm-line-soft` + 4px 圆角 + 等宽数字，**16px / 600**
- 状态：直播比分红色（`--fm-red-text` + 浅红底），未开赛显示 `vs`，手机行用 `--compact`（46×22）
- 替换掉：首页的「裸加粗数字 + 独立 '-' 列」与联赛页的「内联 span 圆角块」两套实现

## 三、配色

### 3.1 色板（组件内禁止写死色值，全部引用变量）

`--blue #3A76D8` / `--blue-hover #2F66C8` / `--link #2F6BD0` / `--blue-tint #EAF1FB`（边 `#CFE0F7`）
`--garnet #C8365F` / `--garnet-hover #B3294F`（= 红色文字唯一色值）/ `--garnet-tint #FBEAEF`（边 `#F2CAD6`）
`--gold #F2C230`（极少量）

### 3.2 旧值 → 新值

| 位置 | 旧值 | 新值 |
|---|---|---|
| 积分榜「欧联」图例圆点 + 左侧资格条 | 上游自定义深蓝（`qualColor` 原样输出，约 `#1a3a6b` 一档） | `--blue #3A76D8`（欧冠同色），欧战资格浅一档：`color-mix(--blue 58%, --fm-ink)` |
| 积分榜降级色条 / 降级图例 | 上游红色 / 橙色组合 | `--garnet #C8365F`（降级附加赛 = `--fm-ink-4`） |
| 比赛页 H2H 积分榜资格色 | `#0f6fd6 / #59a7f0 / #12a594 / #5fc9bd / #f08022` | `--blue` / 蓝墨混合 / `--fm-ink-3` / `--fm-ink-4` / `--garnet` |
| 文字直播事件色（换人） | `#0f6fd6` | `--blue` |
| 文字直播事件色（VAR） | `#8e44ad` | `--fm-ink-3` |
| 胜/平/负小球文字 | `#ffffff` 硬编码 | `--fm-on-solid`（两主题均为白） |
| 登录/注册错误提示 | `#d1435b` | `--fm-red-text #B3294F` |
| `lib/brand.ts` 品牌色（分享图/主题色） | `#161513 / #e2402b` | `#3a76d8 / #c8365f`（+ `#f2c230` 金） |
| 二级标签激活下划线（联赛/比赛/球队/球员 tabs） | 纯蓝 `--color-brand` | 蓝红渐变 `linear-gradient(90deg, #3A76D8, #C8365F)`，与主导航一致 |
| 「查看全部赛程 →」 | 纯黑 14/600 | `--link #2F6BD0`，13/500，hover `--blue-hover` |

### 3.3 金色点缀（克制，约 5%）

| 位置 | 效果 |
|---|---|
| 联赛积分榜第 1 名编号 | `--gold` |
| 球员榜（射手/助攻/评分…）第 1 名序号 | `--gold` |
| 关注/收藏星标（已存在） | `--gold` |

## 四、验证

- 本地 `next build` exit 0（`rm -rf .next` 后全量构建，避免 Turbopack 的 globals.css 缓存）
- 本地门禁：`ACCEPT_BASE=http://127.0.0.1:3101 node scripts/accept.mjs` → **38/38**
- 部署：`bash scripts/deploy.sh`（git push → post-receive checkout → 构建 → pm2 → 冒烟 4 条 → nginx -t）→ `BUILD_ID=BN1Yc-VE6rjvgRHlGUscQ`
- 生产门禁：**38/38（65.3s）**
- 生产悬停实测：上表 8 组共 46 个元素，全部 >0 缩放，父级/兄弟位移 0
- 计算样式抽查（生产）：nav `15px/600`；tab `14px`，未选中 500 / 选中 600；tabs 下划线 `linear-gradient(90deg, rgb(52,112,208), rgb(200,54,95))`；`.link-more` `13px/500 color rgb(47,107,208)`；`.score-pill` `16px/600 radius 4px border 1px bg rgb(246,244,238)`；图例圆点 `rgb(52,112,208)` / 蓝墨混合 / `rgb(200,54,95)`（无旧深蓝）
- 截图：`docs/round-18/hover-home-row.png`、`hover-league-tab.png`、`hover-table-chip.png`、`hover-match-tab.png`、`league-overview-full.png`

## 五、已知取舍

- 比分统一成整块胶囊后，首页每行不再显示独立 `-` 分隔列（胶囊内部 `2-1` 自带连字符），行高不变。
- 积分榜资格条由「墨色深浅」改为「蓝/酒红」语义色；比之前更接近用户要求的蓝红比例，但仍刻意只用于 3px 细条与图例圆点，避免满屏彩色。
- 球员页 tab 行仍居中 4 等分（门禁 B2 的吸顶探针依赖 `top: 60px`，未改动结构）。
