# 悬停 v4：改用独立 scale，修复「绝对定位元素被顶走」两个 bug

> 2026-11-23。针对用户反馈的 Bug A（阵容页头像悬停向右下偏移）与 Bug B（首页日期条箭头悬停整块抖动、点不到）。

## 1. 根因

两个 bug 是**同一个原因**：v3 的全局悬停规则写在 `transform` 上，并且加了 `position: relative`。

```css
/* v3（错误） */
button:not(:disabled):hover {
  transform: scale(1.05);
  position: relative;   /* ← 绝对定位元素被打回文档流 */
  z-index: 5;
}
```

| 位置 | 元素原状 | 被全局规则覆盖后 |
|---|---|---|
| 阵容球员节点 | `.lp-node { position:absolute; transform: translate(-50%,-50%) }` | `transform` 被 `scale()` 替换（居中丢失，向右下各偏 1/2 边长）＋`position:relative` 让它脱离绝对定位，加入文档流 |
| 日期条箭头 | `absolute top-1/2 -translate-y-1/2`（Tailwind 生成 `translate` 属性）＋`transform` 居中 | `position:relative` 让箭头掉回文档流、撑高容器，整块内容下移约 56px；指针离开后又回弹 → 悬停反复进出（截图重影） |

`transform` 与独立的 `translate`/`scale` 属性会叠加，但 **`transform` 与另一个 `transform` 会互相覆盖**——v3 正是后者。

## 2. 修复

### 2.1 全局规则（`app/globals.css`）

- 悬停一律用**独立 `scale` 属性**，不再写 `transform: scale()`：
  ```css
  a[href]:not([data-no-hover]):hover,
  button:not(:disabled):hover,
  [role="button"]:hover,
  [role="tab"]:hover,
  summary:hover { scale: 1.03; box-shadow: 0 6px 16px rgba(0,0,0,.1); z-index: 5; }
  button:not(:disabled):hover, [role="tab"]:hover, summary:hover { scale: 1.05; }
  ```
- **删除通用规则里的 `position: relative`**，绝对定位元素不再被顶回文档流。
- `transition` 覆盖 `scale/transform/box-shadow/background-color/color/opacity`，Tailwind 的 `transition-colors` 不再截断过渡。
- 表格行 `tr[data-srow]:hover` 也从 `transform: scale(1.02)` 改成 `scale: 1.02`；表格行本身在文档流里，`position: relative` 只为阴影压层，几何审计 0 位移。
- `prefers-reduced-motion` 补 `scale: none`；`.fm-lift` 的 `translateY(-1px)` 改成 `scale(1.012)`（位移会让中心点约束失效）。

### 2.2 阵容球场（`components/match/lineupPitch.css` + `LineupPitch.tsx`）

- `.lp-node` 居中改用 `translate: -50% -50%`（独立属性），入场动画 `nodeIn` 只动 `opacity` 与 `scale`；悬停 `scale: 1.06` + `z-index: 6`。
- 详情卡改为**碰撞避让**：`cardAnchorFor()` 在 8 个方向 × 2 档距离里按「遮挡面积×1000 + 距离」评分，取遮挡最小、最近的位置（正上/正下优先）；横向 clamp 在球场内。
- 卡片本身：`max-width: 180px`、`min-width: 118px`、`padding: 6px 8px 7px`、`pointer-events: none`；`translate: -50% -50%` 定位到 JS 算出的 `left/top`（px）。
- 实测（`measure3.js` 与所有 `.lp-node`/`.lp-name` 求交）：凯莱赫、卡约德、阿耶尔、范登伯格、刘易斯-波特、桑加雷、雅内尔特、延森、沙德等全部 `overlaps: []`、`ownNameOverlap: false`；390 宽手机同样 0 遮挡。

### 2.3 日期条（`components/match/DateStrip.tsx`）

- 两个箭头移到滚动容器**外面**：`pointer-events-none absolute inset-y-0 left-0/right-0 z-20 w-10` 包裹层 + 内部 `pointer-events-auto grid h-10 w-10 place-items-center` 按钮 → 固定 40×40 点击区，不使用任何 `translate`。
- 滚动容器 `overflow-y: hidden`，桌面 `md:px-11` 给箭头让位，容器高度不随悬停变化。
- 初始「今天」定位由 `scrollIntoView` 改成计算 `scrollTo({ left })`，避免连带滚动整页。

## 3. 验证工具

`scripts/shot.mjs` 新增：

- `--hover-audit`：对页面上可见可交互元素逐个真实悬停（`sendInputEvent({type:'mouseMove'})`），记录元素自身/父容器/相邻兄弟元素/滚动位置的位移，输出 `HOVER_AUDIT {...}`。
- `--eval-hover-file=<js>`：悬停后再执行探针（用于量详情卡遮挡）。
- `--audit-selector=` / `--audit-limit=`：自定义选择器与条数。

审计驱动：`/tmp/hba/run_audit_all.py`（38 个页面 × 每页 15–30 个元素）。

## 4. 验收结果

判定标准：悬停前后元素**中心点偏移 ≤1px**（宽度/高度按 scale 增大属预期）、父容器与相邻兄弟元素位移为 0、页面滚动为 0、悬停态稳定（移入后仍需 `:hover` 命中）。

- 本地（`http://127.0.0.1:3101`）9 组专项审计：全部 0 违规。
- 生产（`https://onefootball.bwin369.fun`）Bug A/B 专项：日期条箭头 2/2、阵容节点 12/12 —— 中心偏移 `dx=0, dy=0`，父级/兄弟/滚动全 0，`hovered: true`。
- 生产 34 个页面 × 每页 15–30 个元素 + 4 组专项（日期条箭头、阵容节点、四类标签页）：**823 个元素全部 0 违规**（中心偏移 dx/dy = 0、父/兄弟位移 0、页面滚动 0、hovered 全部命中）。明细见 `docs/round-17/hover-geometry-audit-prod.json`，驱动脚本 `docs/round-17/hover-geometry-audit.py`。

页面级结果（抽测元素数 / 违规数）：

| 页面 | 抽测 | 违规 | 页面 | 抽测 | 违规 |
|---|---|---|---|---|---|
| home | 30 | 0 | news | 25 | 0 |
| league-overview | 30 | 0 | transfers | 25 | 0 |
| league-fixtures | 25 | 0 | tv-guide | 25 | 0 |
| league-table | 30 | 0 | fifaranking | 17 | 0 |
| league-stats | 25 | 0 | lineup-builder | 20 | 0 |
| league-transfers | 25 | 0 | favourites | 15 | 0 |
| match-summary | 25 | 0 | settings | 20 | 0 |
| match-lineups | 25 | 0 | search | 25 | 0 |
| match-stats | 25 | 0 | best-rated | 25 | 0 |
| match-table | 25 | 0 | all-leagues | 25 | 0 |
| match-h2h | 25 | 0 | faq | 15 | 0 |
| match-playbyplay | 25 | 0 | rumours | 20 | 0 |
| team-overview | 25 | 0 | topnews | 20 | 0 |
| team-fixtures | 25 | 0 | player-overview | 25 | 0 |
| team-squad | 25 | 0 | player-stats | 25 | 0 |
| team-stats | 21 | 0 | player-matches | 25 | 0 |
| team-transfers | 21 | 0 | player-career | 25 | 0 |

专项：日期条左右箭头 2/2、阵容球员节点 12/12、联赛/比赛/球队标签页 5+6+5、球员标签页 4 —— 全部 0 违规。
- 静态检查：构建产物 CSS 中 46 条悬停规则，除 reduced-motion 复位外，无 `transform/translate/position/top/left/width/height/margin/padding/font-size` 声明。

## 5. 截图

修复前（生产旧版）与修复后（生产新版）都在 `docs/round-17/fix/`：

| 文件 | 说明 |
|---|---|
| `lineup-before.png` | 悬停门将：头像右偏，卡片压住两名中卫姓名 |
| `lineup-after-prod.png` | 悬停门将：头像居中，卡片浮在球门上方空白区，不遮任何人 |
| `lineup-mid-after.png` | 悬停中场桑加雷：卡片落在两排之间的空档 |
| `lineup-mobile-after.png` | 390 宽：卡片在门将上方，不遮挡 |
| `datestrip-before.png` | 悬停日期箭头（旧版）：截图重影、整块偏移 |
| `datestrip-after-prod.png` | 悬停日期箭头（新版）：单帧稳定、箭头 40×40 |
| `lineup-prod-audit.png` / `datestrip-prod-audit.png` | 生产审计截图 |

## 6. 上线

- 提交 `30a8174 fix(hover): 悬停改用独立 scale 属性，不再覆盖 transform/translate 与绝对定位`。
- 服务器 `bash scripts/deploy-server.sh`：build ok（BUILD_ID `Kk4aAFy7pRb_m3qxQoy62`）、pm2 up、冒烟 4 条 200、nginx config ok。
- 生产门禁 `ACCEPT_BASE=https://onefootball.bwin369.fun node scripts/accept.mjs` → **38/38 exit=0（62.9s）**（B8c 基线按上游 `recentMatches=43` 校准，附注释）。
