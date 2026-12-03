# 比赛页细节打磨（Round 18 / 04）

来源：用户 m15065。只修三块，不动布局骨架、奶油底色、队徽颜色：
① Logo「一个足球」蓝红分色对称；② 已完赛比赛页「赛况」「数据」补齐悬停；
③ 5 处细节（时间轴 45'/90' 标签与黄红牌图标、xG 图例线型、控球率 %、阵容中文名孤字、页脚双圆点 + 球队页右栏卡片边框）。

样例比赛：`/match/6665007`（温哥华白鲸 2-0 盐湖城皇家，美职联附加赛）。

---

## 一、Logo：渐变按自身宽度计算

| 项 | 改前 | 改后 |
| --- | --- | --- |
| 文字容器 | `flex flex-col`（默认 `align-items: stretch`） | 渐变字 `w-fit self-start` |
| `--of-grad-split` | `blue 0% / 54% … garnet 60% / 100%` | `blue 0% / 36% … garnet 64% / 100%` |
| 实测宽度 | 62.73px（被副标题 100.57px 拉宽 → 交界点落在第 4 个字尾部） | 62.73px（= 文字自身宽），父级 100.57px 不再参与 |
| 渐变色标 px | — | `0 / 22.58 / 40.15 / 62.73`，中点 31.4px = 第 2/3 字之间 |

结论：「一个」蓝、「足球」酒红，交界点正好在四字正中，左右对称。

![logo](fix/logo-split.png)

---

## 二、比赛页悬停补齐

### 新增两条公共规则（`app/globals.css`，`@media (hover:hover) and (pointer:fine)` 内）

| 类 | 适用 | 外层 | 内层 `[data-zoom-inner]` | 阴影 |
| --- | --- | --- | --- | --- |
| `.hv-card` | 可点击卡片：全场最佳、最佳球员行、主客队块、关于比赛格 | `scale:none` + `background: var(--fm-hover)` + `z-index:4` | `scale 1.02` | `0 6px 16px rgba(0,0,0,.08)` |
| `.hv-line` | 阅读行：事件时间轴、数据统计、洞察、近期战绩、替补席 | `scale:none` + 底色 + `z-index:3` | `scale 1.015` | `0 6px 16px rgba(0,0,0,.06)` |

设计理由：比赛页容器是 `fm-glass overflow-clip`，整张全宽卡片直接放大横向部分会被裁掉（用户此前的反馈就是「看起来没效果」），所以沿用 `.hv-row` 的「外层高亮 + 内层内容缩放」模式；外层 `scale:none` 保证布局（中心点、父级、兄弟节点）零位移。

> 实现注意：基础规则 `a[href]:not([data-no-hover]):hover { scale: 1.03 }` 特异度 0,3,1，会盖掉 `.hv-card{scale:none}`（0,1,0），
> 因此追加了同等特异度的 `a[href].hv-card:hover, button.hv-card:hover … { scale: none }`（3 处选择器组），否则整张卡片会放大并被裁边。

### 接线清单

| 位置 | 组件 | 类 |
| --- | --- | --- |
| 主客队块（含队徽/比分） | `components/match/MatchHeaderCard.tsx` | `hv-card`（去掉旧的 `hover:opacity-75`） |
| 全场最佳卡片 | `components/match/DeepPanels.tsx` | `hv-card` + 内层包裹 |
| 最佳球员行 | 同上 | `hv-card` + 内层包裹 |
| 数据洞察条目 / 近期战绩行 | 同上 | `hv-line` |
| 事件时间轴（主客行） | `components/match/EventTimeline.tsx` | `hv-line` |
| 数据统计每行 | `components/match/StatsPanel.tsx` | `hv-line` |
| 关于比赛信息格 | `components/match/AboutMatch.tsx` | `hv-card` |
| 替补席行 | `components/match/LineupPanel.tsx` | `hv-line` |
| 射门图圆点 / 攻势图节点 | `LineupPanel.tsx` / `MomentumChart.tsx` | `.shot-dot`（hover `scale:1.7`，射门点本身是圆形）/ `.mom-dot`（透明竖带做命中区，hover 淡蓝/淡红高亮，`<title>` 显示「分钟 · 进攻方 数值」） |

`prefers-reduced-motion` 下所有缩放全部关闭；`.shot-dot` 用 `transform-box: fill-box` 以自身中心缩放，不影响 SVG 定位。

### 实测（Electron 真实 `mouseMove`，1440×900，浅色）

| 元素 | 选择器 | 外层 scale | 内层 scale | 实际背景 | 阴影 | 放大后是否被裁 |
| --- | --- | --- | --- | --- | --- | --- |
| 时间轴事件行 | `div.hv-line` | `none` | `1.015` | `rgb(242,239,232)` | `0 6px 16px rgba(0,0,0,.06)` | 否（`innerInsideClip:true`） |
| 全场最佳卡片 | `a.hv-card.px-3` | `none` | `1.02` | `rgb(242,239,232)` | `0 6px 16px rgba(0,0,0,.1)` | 否 |
| 数据统计行 | `div.hv-line` | `none` | `1.015` | `rgb(242,239,232)` | `0 6px 16px rgb(0,0,0,.06)` | 否 |
| 替补席行 | `div.hv-line` | `none` | `1.015` | `rgb(242,239,232)` | `0 6px 16px rgb(0,0,0,.06)` | 否 |
| 主客队块 | `a.hv-card[href*="/teams/"]` | `none` | `1.02` | `rgb(242,239,232)` | `0 6px 16px rgb(0,0,0,.1)` | 否（header `overflow-hidden` 内） |
| 关于比赛格 | `div.hv-card` | `none` | `1.02` | `rgb(242,239,232)` | `0 6px 16px rgba(0,0,0,.08)` | 否 |

（探针 `/tmp/probe-hover.js`：取 `:hover` 最深元素 → 向上找 `.hv-line/.hv-card/.hv-row`，输出外层/内层 rect、computed `scale`、背景、阴影、最近裁剪祖先与 `innerInsideClip`。）

![hover-timeline](fix/hover-timeline-row.png)
![hover-stats](fix/hover-stats-row.png)
![hover-pom](fix/hover-pom-card.png)
![hover-team](fix/hover-team-block.png)

---

## 三、5 处细节

### 1. 时间轴 45'/90' 与牌面图标

上游数据契约（`data/matchDetails?matchId=6665007`）：

- 黄牌：`type:"Card"` + `card:"Yellow"`（旧代码只认 `type` 里带 `yellow` 的字符串 → 全部落成灰点）
- 45' / 90'：`type:"Half"` 且无球员名（旧 `labelFor` 返回空 → 只剩时间胶囊）

改法：

- `labelFor(e)` 改收事件对象：`type==="half"` 时分钟 ≤45 → 「半场结束」，否则 →「全场结束」；
- `iconFor(e)` 返回 `{kind, color}`：`Card`+`Yellow` → 黄牌 `#e8c020`、`Card`+`Red` → 红牌 `var(--color-live)`、`Substitution` → ⇄、`Goal` → ⚽、未中 → ✕，未知 → 6px 圆点；
- 新增 `EventGlyph` 组件绘制 12×9px 圆角牌面（比字符更清晰，也避免 emoji 字体差异）；
- 中性事件（`isHome` 非 true/false）渲染为**居中分隔行**：时间胶囊 + 灰色标签，不再留空的行骨架。

![timeline](fix/timeline-events.png)

### 2. xG 图例与线型统一

| 项 | 改前 | 改后 |
| --- | --- | --- |
| 图例 | `--color-brand` / `--color-live` | `var(--blue)` / `var(--garnet)` |
| 主队曲线 | `stroke: var(--fm-ink)` 实线 | `stroke: var(--blue)` 实线 |
| 客队曲线 | `stroke: var(--fm-signal)` + `strokeDasharray="3 2"` | `stroke: var(--garnet)` 实线 |
| 进球点 | `--fm-ink` / `--fm-signal` | `--blue` / `--garnet` |

这样 xG 的颜色与比分胶囊、表单色带、球队配色一致，图例和线条不再各说各话。

### 3. 控球率补 %

上游 `Ball possession` 给的是 `[63, 37]` 纯数字（其他百分比项如 `Accurate passes` 自带 `"539 (89%)"`）。
新增 `PCT_TITLES = new Set(["Ball possession"])`，`StatRow` 显示时对无 `%` 的项补 `%` → 63% / 37%。
（只补这一个已知项，避免把「传球数」这类计数误加 %。）

![stats](fix/stats-possession.png)

### 4. 阵容中文名「孤字」

根因：`.lp-name` 固定 `max-width:72px`，长全名（如「约黑·塔卡奥」7 字 ≈84px）折行后第二行只剩 1 个字。

改法：`components/match/LineupPitch.tsx` 里长度 >6 且含「·」的姓名只取最后一段（约黑·塔卡奥 → 塔卡奥；埃马努埃尔·萨比 → 萨比），短名保持全名；
`lineupPitch.css` 的 `.lp-name` 去掉 72px 上限改 `max-width:100%` + `text-wrap: balance`（两行时均分字数）。

![lineups](fix/lineups-bench.png)

### 5. 页脚双圆点 + 球队页右栏卡片边框

- 页脚：`[zhLeague, round?, "一个足球 One Football"].filter(Boolean).join(" · ")` → 「美职联附加赛 · 一个足球 One Football」（原来 round 为空时出现「· ·」）。
- 球队页右栏：`CoachHistory` 表头 + 列表包进与「队内射手」「评分最高」一致的 `overflow-hidden rounded-[8px] border` 卡片，表头 `border-b px-2.5 py-1.5`，列表行补 `px-2.5`。

![footer](fix/match-footer.png)
![team](fix/team-coach-card.png)

---

## 四、附带修复（语言合规）

比赛页/球员页「预计复出」文案来自上游英文自由文本（`expectedReturn`：`"Late November 2026"`、`"Unknown"`），
新增 `lib/zhReturn.ts` → 「2026年11月下旬」「未知」，避免中文站里出现英文日期。

---

## 五、文件与验证

改动文件：

- `app/globals.css`（`--of-grad-split` 色标、`.hv-card`/`.hv-line` 规则、`.shot-dot`/`.mom-dot`、reduced-motion）
- `components/layout/BrandMark.tsx`
- `components/match/{EventTimeline,XGTimeline,StatsPanel,DeepPanels,AboutMatch,MatchHeaderCard,LineupPanel,LineupPitch}.tsx`
- `components/match/lineupPitch.css`
- `components/team/TeamInfoPanels.tsx`
- `app/match/[matchId]/[[...tab]]/page.tsx`
- `lib/zhReturn.ts`（新增）、`components/player/OverviewPanel.tsx`

验证：

- `tsc --noEmit` 0 错误；`rm -rf .next` 干净重建 `BUILD_ID=UeCXh8H_dVgzJd0P7dfMb`
- 本地门禁 `ACCEPT_BASE=http://127.0.0.1:3101 node scripts/accept.mjs` → **38/38 pass（84.4s，最终构建）**
- 6 组真实鼠标悬停探针：外层 `scale:none`、内层 1.015/1.02、`innerInsideClip:true`（详见上表）
- Logo 实测：文字 62.73px（不再被副标题拉宽），渐变色标 0/36/64/100%
- 截图均为 `--light`（用户实际主题），1440×900 @2x
