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

## 发布记录

- commit：`32314a3`（+ docs 提交）；GitHub 镜像 `27eae06`；服务器裸库检出 `32314a3`。
- BUILD_ID：`GUxJ1m-Nmdk-qsjVuv6cE`（本地构建，`deploy.sh --local-build` 同步到服务器，远端 BUILD_ID 一致）。
- 门禁：本地 **38/38 PASS（165.3s）**；线上 **38/38 PASS（178.4s）**。
- 线上验证：`/teams/8456/overview` 200 含 `tmb-shell`、`/players/1071179/stats` 200 含 `pcb-chan`、`/leagues/47/overview` 200 含 `league-console-shell`；线上截图 `shots/prod-team-1440-{light,dark}.png`、`prod-player-1440-light.png`、`prod-league-1440-light.png`；390 三页零横向溢出。
- KG1 门禁：门将 `keeperShotmap` 随当晚比赛实时增长（60→65），已改为**动态期望**（读 `/api/fm/data/playerData` 的 `keeperShotmap.length`，失败回退 EXPECT=63），避免比赛进程打穿基线。
