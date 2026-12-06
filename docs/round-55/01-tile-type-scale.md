# Round 55 · 首页三处字号对齐（SRC / DEAL+CUE ↔ 顶级联赛）

## 参照字号（1440 实测）
左下角「顶级联赛」卡片：标题 `fs-16`（16px / 600），卡片内联赛行 `t-title` 同为 16px / 520。
因此取 **16px 为下限**：两块标题与正文均不低于 16px，且保持「标题 > 正文」。

## 实际认定
- 「输入员」= 左上角 SRC 瓦片（标题「输入源」）。
- 「转会预告」= 右下角叠放的两块：DEAL「转会」+ CUE「预告」（代码中没有同名单块，按实际渲染两块一起处理）。

## 改动（前后字号，1440 实测）
| 块 | 元素 | 前 | 后 |
|---|---|---|---|
| SRC 输入源 | 标题 | 13px / 700 | **20px / 700** |
| | 来源行名 | 12px / 600 | **16px / 600** |
| | 范围 chips（全部赛事/英超…） | 12px / 600，chip 高 24px | **16px / 600，chip 高 32px** |
| | 行尾计数 | 10px / 700 | **12px / 700** |
| DEAL 转会 | 标题 | 13px / 700 | **20px / 700** |
| | 空态正文 | 12px / 500 | **16px / 500** |
| | 空态说明 | 10px / 400 | **12px / 400** |
| | 图标 ⇄ | 16px | **20px** |
| CUE 预告 | 标题 | 13px / 700 | **20px / 700** |
| | 对阵行 | 13px / 600（单行截断） | **16px / 600（允许两行，不再省略）** |
| | 时间/联赛行 | 10px / 600 | **12px / 600** |
| | 右上计数 | 10px | 保持 10px（瓦片头 meta） |

文件：`components/home/b/ui.tsx`（Tile 新增 `titleClassName`，默认仍 fs-13）、`components/home/b/FilterPanel.tsx`（SourceList/ScopeChips 字号与 chip 高度）、`components/home/b/SideRail.tsx`（DEAL/CUE）、`components/home/HomeClient.tsx`（SRC 传 `titleClassName="fs-20"`）。KPI/要闻/图例/其他板块字号未动。

## 验证
- 1440：SRC 标题 20 / 来源 16 / 计数 12；DEAL 标题 20 / 正文 16 / 说明 12；CUE 标题 20 / 对阵 16 / 时间联赛 12；三处正文与「顶级联赛」16px 一致；CUE 长队名两行显示，无省略号；页面无横向溢出（scrollWidth 1425 ≤ 1440）。
- 390：左右栏在 390 均隐藏，页面无溢出、无裁切，底部频道条不变。
- 构建 BUILD_ID `m43X3EpvPtUw1ckcROy2B`、commit `1434139`。
- 本地门禁 **38/38 PASS（137.5s）**；线上门禁 **38/38 PASS（137.2s）**（首次线上跑到 G2-b `/match/5795511/lineups` 未渲染，属既有的偶发渲染/数据竞争，重跑通过；非本轮改动影响）。
- 截图：`docs/round-55/shots/1440-home.png`、`390-home.png`。
