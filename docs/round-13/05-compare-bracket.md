# Round 13 · 杯赛对阵图（第 8 项）与球员对比（第 11 项）

日期：2026-11-18　状态：已上线（生产门禁 38/38）

两者都由子代理并行实现，主代理负责复核、接线、部署与验收。

## 1. 杯赛对阵图（`/leagues/[id]/bracket`）

- 数据来源：fotmob `data/leagues?id=` 的 `playoff` 字段，**只有杯赛有**（欧冠 42、足总杯 132、
  世界杯 77、欧洲杯 50、美洲杯 44…），普通联赛为 `null` → 不出现该 tab。
- 结构：`playoff.rounds[].matchups[]`，每项含 `homeTeam/homeTeamId/awayTeam/awayTeamId`、
  `homeScore/awayScore/winner`、`matches[]`（两回合时长度 2，**次回合主客互换**）、
  `hasTwoPossibleMatchups`（抽签未定，一侧有 homeTeam + homeTeam2 两个候选）。
- 新增 `components/league/BracketPanel.tsx`（服务端组件）：横向轮次列（桌面等分铺满、窄屏横滑），
  每张卡三行「主队徽+中文名+比分 / 分隔线 / 客队徽+中文名+比分」，胜者加粗品牌色，
  两回合显示总比分 + 各回合比分（已按 `isFlippedLeg` 换算成同组主队视角），
  `hasTwoPossibleMatchups` 显示「A / B」，`bronzeFinal` 单独在下方渲染三四名决赛。
- 中文：队名 `zhTeam()`、轮次 `zhRound()`，外加 `STAGE_LABEL` 补 1/16、1/8、1/4、半决赛、
  三四名决赛（`zhRound` 不译分数形式）；抽签占位符（`1B`、`Winner EF 3`）显示「待定」。
- 空槽位：上游按赛制最大槽位补齐（足总杯第 1 轮 128 个槽位里只有 40 场真实对阵，其余是 `{}`），
  这些空对象直接过滤；整轮都还没抽签时按列头场次数铺「待定」卡（4 场就 4 张，最多 16 张），
  列头场次与实际内容一致。
- 验收（SSR 抽样）：欧冠 2026/27 → 5 轮中文标签、24 队 0 处英文；欧冠 2024/25 → 23 组两回合
  总比分正确（例：尤文 3-4 埃因霍温）、23 个 `/match/{id}` 链接；足总杯 2025/26 → 8 轮、
  124 队 0 泄漏、隐藏 132 个空槽位；世界杯/美洲杯含三四名决赛；欧洲杯抽签占位符显示「待定」。
- 截图：`docs/round-13/bracket3.png`（桌面）、`bracket-m2.png`（手机，横向滑动）。

## 2. 球员对比（`/compare?p1=<id>&p2=<id>`）

- 入口：球员页 hero 右上角「对比」胶囊（`data-p8="compare-link"`）→ `/compare?p1=<id>`；
  另一格用搜索补上（`/api/search/local?q=&type=player`，debounce 220ms，键盘 ↑↓/Enter/Esc）。
- 新增文件：`app/compare/page.tsx`（服务端，`force-dynamic`，`react cache()` 包 `data/playerData`，
  两方都有效且不同人才渲染对比，否则回到选择器并给出提示）、
  `components/player/ComparePanel.tsx`（服务端展示）、
  `components/player/ComparePicker.tsx`（客户端搜索选择器）。
- 对齐方式：按 `firstSeasonStats.statsSection` 的**分组键 + 条目键**做并集（左表顺序优先，
  右表独有项追加），分组按 射门 → 传球 → 控球 → 防守 → 纪律 → 门将 → 出球 → 身体 固定排序，
  左右互换不跳动；标题走 `components/player/labels.ts` 的 `statLabel()` 中文化，
  缺失映射显示「—」；数值格式化复用 `statValueText()`（百分比、两位小数），meter→km、kph→km/h。
- 高亮：两侧都是数字且不等时，更优一侧加粗 + 品牌绿；红黄牌/犯规/被断球/失误/失球等
  10 项按「越低越好」反转，表尾有图例；两人统计赛季不同时提示「数值仅供参照」。
- 验证：`tsc --noEmit` 0 错误；SSR 抽样（萨卡 vs 萨利巴 6 组 47 行、哈兰德 vs 萨卡 12 项差异
  高亮方向正确含「越低越好」反转、门将 vs 后卫守门组正确并入、缺数据侧显示「暂无赛季数据」）。
- 截图：`docs/round-13/compare.png`（桌面）、`compare-m.png`（手机）。

## 3. 顺带修掉的两个线上回归

见 `docs/round-13/04-notes.md` 第 5 节：

1. **熔断器误判**：任何非 2xx 都计失败 → 调试 `data/coach`(404)/`data/stadium`(502) 三次就把
   fotmob 熔断，整站降级到 ESPN，队名/联赛名全变英文。现在只有 403/429 与网络异常才计失败；
   ESPN 的「映射失败」也不算失败。熔断状态可用 `/api/health/sources?reset=1` 立即清除（仅本机）。
2. **联赛徽标裂图**：上游对老徽标直接 403，`/api/img` 转 502 导致裂图。现在上游 4xx/空响应
   返回中性占位 SVG（200 + 7 天缓存），首页 131 张图 0 裂图。
3. 备用源中文名：`lib/sources/espn.ts` 的 `teamRef()`/联赛组名直接过 `zhTeam`/`zhLeague`；
   `lib/zhNames.ts` 补「国家形容词 + 赛事名」剥离与「俱乐部缩写 + 本名」词组回查。
