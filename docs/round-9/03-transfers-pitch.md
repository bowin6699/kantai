# Round 9 · 转会页头像/中文 + 射门图球场

范围：`app/transfers/page.tsx`、`components/player/PitchPanel.tsx`、新增 `components/player/pitch.css`。
未改 `lib/zhNames.ts` / `lib/zhCountries.ts` / `app/search/page.tsx` / `components/match/*` / `app/fifaranking/page.tsx`，未改 `scripts/accept.mjs` 阈值。

## A. 转会页

### 根因：旧头像地址已经整站 403

页面原来直连：

```
https://images.fotmob.com/image_resources/pictures/players/100x100/{id}.png
```

实测该路径对 30981 / 701154 / 730861 / 1089810 / 1071179 / 1336923 全部返回 **403**（png / webp / jpg、100x100 / 250x250 / 1000x1000 都试过）。上游转会页 JS 现在用的是：

```
https://images.fotmob.com/image_resources/playerimages/{id}.png
```

实测 1071179 / 1336923 / 30981 返回 200、`image/png`、192×192。主 Agent 同期把 `lib/fotmob.ts` 的 `playerImage()` 也修到了这个新路径，所以本页现在直接用 `playerImage(r.playerId)`（内部仍是 `localImage`，走 `/api/img` 代理），阵容/射手榜/转会/搜索全站统一。

### 改动

- 头像：`playerImage(r.playerId)`，最终 src 是 `/api/img?u=...playerimages/{id}.png`。
  - `<img>` 保留 `alt=""`（头像属于装饰，球员名已在旁边）、`loading="lazy"`、`decoding="async"`、30×30。
  - 头像后面垫中文首字，`onError` 时隐藏 `<img>`，弱网下不会出现破图。
- 球员名：`zhPlayer(r.name, lang)`；俱乐部：`zhTeam(name, lang)`，`Free agent` 系列单独映射为「自由球员」。
- `zhTeam` 只覆盖主流联赛，转会流里的小球队会原样返回英文。页面里加了一层 `CLUB_ZH_EXTRA` 兜底（斯莱戈流浪者、波希米亚人、瓦杜兹、AIK索尔纳、TPS图尔库等 40 条），只在上游名查不到时使用；长期应并入 `lib/zhNames.ts`（该文件属于其他 Agent 边界）。
- 其余可见英文：
  - 费用：`free transfer → 自由转会`、`on loan → 租借`、`undisclosed → 未披露`、`fee + value → €200K` 格式。
  - 位置缩写保留 CB / AM / ST 等（FotMob 本身也这样显示），`title` 补中文全称（中后卫 / 前腰 / 中锋……）。
  - 标题用 `t("transferNews")`（转会动态），计数 `50 笔`，搜索框「搜索球员 / 俱乐部」，空态 `t("noData")`，加载骨架。
  - 搜索同时匹配英文原名、中文球员名、中文俱乐部名。

### 实测（hydration 之后）

`scripts/probe.mjs http://localhost:3000/transfers`：

- 页面共 150 个 `<img>`，**150 个 src 都是 `/api/img?u=...`**，没有直连 `images.fotmob.com` 的 src。
- 球员头像 50 个：**50 个全部加载成功、0 个失败**，`naturalWidth=192`，`display:block`（不再显示首字兜底）。直接请求代理样本：`HTTP 200 bytes=13125`，PNG 192×192。
- 抽样行（全部中文）：

```
贾德·哈基基 | AM | 斯莱戈流浪者 → 波希米亚人 | 自由转会
科尔辛·科尼埃特兹凯 | AM | 圣加仑 → 瓦杜兹 | 租借
奇里斯托斯·帕帕多波洛斯 | RW | 莱瓦迪亚科斯 → 自由球员 | 自由转会
阿齐兹·哈拉比 | RM | 北欧联 → AIK索尔纳 | 自由转会
蒂莫·扎阿尔 | CM | TPS图尔库 → 盖斯 | €200K
```

- 截图 `docs/round-9/transfers.png` 已确认每行左侧是真实头像照片，不是灰色首字圆。
- 用 `/[A-Za-zÀ-ÿ]{4,}/` 扫 50 行文本，剩余命中 0 行（位置缩写 ≤3 字母、日期和 € 除外）。

### 关于 SSR 验收的说明

`/transfers` 是客户端组件，数据在 `useEffect` 里 `fetch("/api/fm/data/transfers")`，所以 `curl` 拿到的 SSR HTML 只有标题 + 骨架：

- `grep -c images.fotmob.com` → 0
- `<img>` 数量 → 0

即「SSR HTML 里 img 指向 /api/img」无法按字面满足（改前也不满足，改前 SSR 同样没有 img）。本次用 hydration 后的真实 DOM 验证（上表）。若必须让 SSR HTML 直接带图，需要把页面拆成 server component + 客户端子组件（新增文件超出本次边界）。

截图：`docs/round-9/transfers.png`（390×844 移动视口，全页 3174px，dark）。

## B. 射门/热区球场

### 改动

`PitchBase()` 从「`var(--fm-hover)` 灰底 + `var(--fm-ink-3)` 灰线」改为 FotMob 风格草皮：

- 草皮底色 + 12 条纵向剪草条纹（隔一条深色），条纹用只带 `fill` 的 `<g>`，不参与 `g[stroke]` 选择器。
- 白线：外框、中线、中圈（r=9.15）、大小禁区、罚球弧（以点球点为圆心、只取禁区外一段）、四个 1m 角球弧、球门框；点球点距门线 11m。
- 尺寸按真实米数修正：禁区 16.5×**40.32**、球门区 5.5×**18.32**、球门 7.32。
- 球门里加淡网线，远看不是一块纯色。
- 颜色放到 `components/player/pitch.css` 的 CSS 变量：
  - 浅色 `--fm-pitch-bg:#2f7d46`、`--fm-pitch-stripe:#29733f`、白线 `rgba(255,255,255,.92)`
  - `.dark` 下 `#14502e` / `#175733`、白线 `rgba(255,255,255,.86)`
- **坐标与 data 属性未动**：射门点 `data-p8="shot"`、热区 `data-p8="heat-cell"`、容器 `data-p8="pitch"` 及 relax/半径逻辑保持原样。SVG 结构仍是「第一个 `<rect>` = 球场底色，第一个带 `stroke` 的 `<g>` = 白线组」，accept 的探针选择器继续命中。

### 验收

- `env -u NODE_OPTIONS npx tsc --noEmit` → 0 错。
- `env -u NODE_OPTIONS npx eslint app/transfers/page.tsx components/player/PitchPanel.tsx` → **0 error**（仅 3 条 `@next/next/no-img-element` warning；本项目一直用原生 `<img>` 走图片代理，`next/image` 会对代理 URL 再做优化，不合适）。
- `node scripts/accept.mjs --only=G2-a,G3-a..G3-g` → 8/8 PASS：
  - G2-a 白线/草皮对比度 **7.48:1**（dark，要求 ≥3）
  - G3-a 半径 [1.64, 2.54]；G3-b 0.853；G3-c stroke 0.45 / 环填 4.02；G3-d 0.85；G3-e/f/g 全部 PASS。
- 截图：`docs/round-9/pitch.png`（`/players/1071179/stats`，390×844，dark，全页 950px）。上游 `playerStats` 本次可用，13 个射门点正常渲染。
- 另修了 `PitchPanel` 里一个既有的 `react-hooks/rules-of-hooks` error：`useMemo(dots)` 原来在 `if (!hasShots && !hasHeat) return null` 之后，条件调用 Hook；把早退移到所有 Hook 之后。

## 后续建议（不在本次边界）

1. `CLUB_ZH_EXTRA` 是临时兜底，`lib/zhNames.ts` 收录这些球队后可以删掉。
2. 27 个冷门队徽上游 404（`teamlogo/{id}_small.png`），截图 DIAG 里 failedImgs 全部是队徽，球员头像 0 失败；可考虑统一 `onError` 隐藏。