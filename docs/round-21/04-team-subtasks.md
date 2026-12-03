# 球队页三处并行子任务（赛程定位 / 国籍汉化 / 长队名精简）

执行方式：3 个子代理并行（task-15 / task-16 / task-17），写作用域互不重叠（TeamFixtures、SquadRow、TeamTransfersPanel），主代理统一合并、一次全量构建 + 38/38 门禁 + 部署。

## 1. 赛程页默认定位当前赛程（`/teams/[id]/fixtures`）

- 改动：`components/team/TeamPanels.tsx` 的 `TeamFixtures` 新增可选 `folding`（默认 `false`，overview 复用保持不变）；fixtures tab 在 `app/teams/[id]/[[...tab]]/page.tsx` 传 `folding`。
- 逻辑：`folding` 时按 `status.utcTime` 升序排序（无效时间排末尾）→ `currentIdx` = 第一场 `!status.finished`（未开赛或进行中），全完赛则取末位 → 默认渲染 `slice(currentIdx)`；按钮「查看前面的赛程（共 19 场）」（`data-show-all-matches`）展开、「回到当前赛程」（`data-back-to-current`）收起；行内 JSX / `.hv-line` 悬停一字未改。
- 实测（PSG，46 场）：默认 **27 行，首行「11月26日 主 罗马 04:00」**，按钮「查看前面的赛程（共 19 场）」；展开后 46 行、首行「8月6日 客 马略卡 0 - 3 负」、按钮变「回到当前赛程」；再点回到 27 行。overview 页不传 `folding`，渲染树与改前一致。

## 2. 阵容页教练/球员国籍汉化（`/teams/[id]/squad`）

- 改动：`components/team/TeamPanels.tsx` 的 `SquadRow` 教练分支：`{m.cname ?? ""}` → `zhCountryOrCode(m.cname || m.ccode || "", lang)`（`lib/zhCountries.ts`：先 `zhCountry` 名称、未命中再 `zhCcode` 三字码；`lang==="en"` 原样返回）。
- 实测：教练组「路易斯·恩里克 · **西班牙**」，页面 `hasSpain=false` / `hasSpanish=true`；抽样验证 Arsenal（Spain→西班牙）、Bournemouth（Germany→德国）、Real Madrid（Portugal→葡萄牙）、Man City（Italy→意大利）。
- 同页排查：球员行本就不渲染国籍（34px 行高会被挤爆，保持最小改动）；页头球队国家早已走 `zhCountryOrCode`。顺手补了 `Türkiye` / `Türkiye Cumhuriyeti` 别名 → 土耳其（原词典只有 `Turkiye`）。

## 3. 转会页长队名精简（`/teams/[id]/transfers`）

- 改动：`components/team/TeamTransfersPanel.tsx` 引入 `zhTeamRow`（与首页电视模式同一套：先 `zhTeam` 中文全名，再剥「足球俱乐部 / 足球会 / 俱乐部」后缀，剥完 ≥3 字才用）；显示 `短名 → 短名`，`title` 保留全名。文件补 `"use client"`（组件现在用 `useI18n` 取 lang）。
- 实测：`巴黎圣日耳曼 → 帕福斯足球俱乐部` 显示为 **`巴黎圣日耳曼 → 帕福斯`**，`title="巴黎圣日耳曼 → 帕福斯足球俱乐部"`；24 行里 `hasSuffix=false`（无「足球俱乐部」残留）；`AC Oulu → 奥卢`（2 字）仍保留全名（符合 ≥3 字规则）；金额 `€45M` 大写、日期 46px 单行不变。

## 4. 验证与上线

- `npx tsc --noEmit` 0 错；`npx eslint` 三个改动文件 0 error（3 条既有 `no-img-element` warning）。
- 本地重建 `BUILD_ID=G6S4E7iNOfloFYBZtuzW1`；本地门禁 **38/38（60.4s）**；`deploy.sh --local-build` 上线（commit `9d11188` + docs）。
- 生产 `BUILD_ID=G6S4E7iNOfloFYBZtuzW1`；生产门禁 **38/38（58.1s）**；生产复验三项同上（赛程 27/46/27、教练「西班牙」、`帕福斯` + title 全名）。
- 截图：`docs/round-21/fix/prod-team-{fixtures,squad,transfers}.png`。
