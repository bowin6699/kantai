# Round 5 · 本地镜像（ingest）

Round 5 的 A/B/C 只搭好了“能不能存”的底座，这一层把**页面已经拿到的上游数据**落进
`.data/onefootball.db`，并给了一条把五大联赛一次灌满的入口。

## 为什么是 lazy + 一次性 seed，而不是全站爬

上游单页体积（实测）：

| 页面 | payload |
|---|---|
| 球队页 `data/teams?id=…` | ~850 KB（曼联 866 094 B，含 31 人阵容、赛程、数据） |
| 比赛页 matchDetails | ~300 KB |
| 联赛页 `data/leagues?id=…` | ~850 KB（积分榜 + 赛程 + 榜单） |

把 JSON 整包存下来，一个赛季就是几十 GB。所以只存**渲染需要的身份字段**：谁、在哪个
队、叫什么中文名、几号、什么位置。比赛/事件表已经建好，但**本轮不灌**——它们体积最大
（事件每年 1–3 GB），等页面接入后再按需写。

## 入口

### 1. 按需（平时就是这样）

页面拿到数据后顺手落库，失败不影响页面：

- `lib/ingest.ts`
  - `ingestLeaguePayload(data, id)`：联赛本身 + 积分榜里的所有球队（name 级）
  - `ingestTeamPayload(data)`：球队 + 所属联赛 + 全套阵容（含教练）
  - `ingestPlayerPayload(data)`：球员 + 所属球队
- 接入点：`app/leagues/[id]/[[...tab]]/page.tsx`（`loadLeague`）、
  `app/teams/[id]/[[...tab]]/page.tsx`、`app/players/[id]/[[...tab]]/page.tsx`。
- 未收录的名字存 `NULL` 而不是英文原名——`zh_name IS NULL` 就是“待翻译”队列，
  也避免 `COALESCE` 用英文回退盖掉以后补的译名。

### 2. 一次性 seed（仅 dev）

```bash
env -u NODE_OPTIONS npm run dev          # 另开一个终端
curl -s "http://localhost:3000/api/db/seed" | python3 -m json.tool
```

`app/api/db/seed/route.ts` 在 `NODE_ENV=production` 下直接 404，所以部署出去的站点
不会暴露写接口；seed 只在“持有数据库文件的那台机器”上跑。它做的是：

1. 五个联赛（47 英超 / 87 西甲 / 54 德甲 / 55 意甲 / 53 法甲）各拉一次联赛页 → 20 支球队；
2. 每队拉一次球队页 → 阵容；
3. 4 路并发、每批间隔 250 ms。

实测一次 **52–102 s**（取决于上游限流），产出：

```
players 2 796（含 96 名教练）· teams 96 · leagues 5 · DB 260 KB
中文名 1 834 / 2 796 = 65.6%（其余为五大联赛之外的国籍/青年队球员，回退英文）
```

### 3. 看现在有什么

```bash
env -u NODE_OPTIONS node scripts/db-stats.mjs
```

输出库路径、体积、各表行数、中文覆盖率、每个联赛的球队数。用
`ONEFOOTBALL_DB=/path/to.db` 可以看别的库。

## 体积实测（回答“库大吗”）

| 部分 | 实测/估算 |
|---|---|
| 球员 + 球队 + 联赛（五大联赛全量） | **260 KB**（2 796 人 / 96 队 / 5 联赛） |
| 同一规模再算上比赛行（1900 场） | +~1 MB |
| 头像缓存 | 1.5 MB / 256 张 ≈ 6 KB/张（fotmob 的 150×150 webp） |
| 2 万张头像（全欧主流） | ~120 MB |
| 全量比赛 + 事件（一年，五大联赛，实测） | **2.9 MB**（1 900 场 / 约 3 万事件；单场 1.53 KB，90 B/行） |

结论：**名字/球队/联赛这层是几百 KB 到几 MB 级**，真正占空间的是图片和事件。
先本地跑，今天这规模连 10 MB 都不到；转到服务器时把 `.data/` 整个目录带走即可
（`.data/` 已在 `.gitignore` 里，不进 git）。

## 迁移到服务器

1. 服务器上装 Node 24（`node:sqlite` 是内置模块，不需要 `better-sqlite3`、不需要编译）。
2. 把 `.data/` 目录（`onefootball.db` + `img/` + `cache/`）scp 过去，保持相对路径
   `项目根/.data/`。
3. `ONEFOOTBALL_DB` 可指向别处；不设就用 `.data/onefootball.db`。
4. WAL 模式：迁移前先停掉写入（停 dev / 停服务），或跑一次 checkpoint；
   直接拷贝运行中的 `.db` 会漏掉 `-wal` 里的内容。

## 已知边界

- 不存新闻正文、不存榜单、不存赛程列表——这些仍走代理 + Next 缓存。
- 比赛/事件入库已在 Round 6 接入：`lib/matchIngest.ts` + `app/api/db/backfill/route.ts`，
  比赛页正文拿到 `matchDetails` 后顺手落库。单场实测 1.53 KB（1 行比赛 + 16 条事件），
  五大联赛 1 900 场/赛季约 **2.9 MB**，10 赛季约 **29 MB**——不是 GB 级。
  原始 JSON 才是大的（约 320 KB/场，606 MB/赛季），所以只存裁剪行，不存原文。
- 阵容里的 `role.key` 直接当 `position` 存（coach/keepers/…），足够区分教练与球员，
  不做位置编码映射。