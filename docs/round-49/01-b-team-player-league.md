# Round 49 · B 控制台第二批：球队页 + 球员页 + 联赛页

## 范围

按 B 设计包继续落地，本批三页（其余页面仍是旧内容样式，外壳已是 B）：

| 页面 | 主要改动 |
| --- | --- |
| 球队页 `/teams/[id]/**` | 新 `.tmb-shell` 头卡（方形队徽 + 队名/英文名/联赛/球场 + 近 5 场形状 + 排名/积分/均分 KPI + 关注）、编号页签 01–05、WIR/NEXT/DIF/RES/KEY/RAT/CCH/SQD/PLR/TEAM/TRF 面板族 |
| 球员页 `/players/[id]/**` | 新 `.pcb` 头卡（96px 方形头像 + PLR kick + 名字/球队/对比）、KPI 四格 + 信息矩阵、OVR/STA/LOG/CAR 页签、KEY/PCT/ATT/PAS/MAP/LOG/SEA/TRF/MV 面板；探针钩子原样 |
| 联赛页 `/leagues/[id]/**` | `.league-console` 头卡 + KPI 四格（参赛队/场次/积分榜/球员榜）+ 段落小标；表格/赛程/榜单内部沿用 |

## 文件

- 新增：`components/team/teamConsole.css`、`components/team/b/{Tile,TeamHeader,TeamCrest}.tsx`、`components/player/playerConsole.css`
- 修改：`app/teams/[id]/[[...tab]]/page.tsx`、`app/players/[id]/[[...tab]]/page.tsx`、`app/leagues/[id]/[[...tab]]/page.tsx`、`components/team/*`（7 个）、`components/player/*`（8 个）、`app/b-console.css`（追加联赛段）
- 门禁基线：`scripts/accept.mjs` 的 KG1 由 60 → 63（上游 `firstSeasonStats.keeperShotmap` 当晚随比赛 60→62→63 递增；线上旧构建同源渲染同数，属数据变化非回归）

## 约束与验证

- 数据层零改动（fm/fmCached/revalidate/pageFallback/generateMetadata/notFound 原样）；球员页 `data-p8*`/`[data-p8-item]`/sticky tabs/league filter/expand/SVG 几何全保留。
- 对抗 Review `r49-review`：ALLOW BUILD（无 BLOCK/P1）；P2 已修（4 处行内文字链接命中区、联赛 kicker 选择器、unused imports）；P3 的 Tile 去重留待后续。
- `npx tsc --noEmit` 0；eslint 改动文件 0 error（既有 `<img>`/hooks 告警除外；`components/league/LeaguePanels.tsx` 的 3 个 hooks error 为基线已有）。
- 本地生产构建 **BUILD_ID `GUxJ1m-Nmdk-qsjVuv6cE`**；本地门禁 **38/38 PASS 165.3s**。
- 截图（真实 Chrome）：`shots/team-1440-{light,dark}.png`、`team-390-light.png`、`player-1440-light.png`、`player-390-light.png`、`league-1440-light.png`。
- 390 三页 `scrollWidth=390`，零横向溢出。

## 发布（待回填）

- commit：
- 线上门禁：
- 线上验证：
