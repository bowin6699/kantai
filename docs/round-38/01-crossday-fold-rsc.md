# Round 38 · 跨日双行时间 + 全部展开/收起 + TabsBar RSC 降载

- 基线：`BUILD_ID=Qz9C05xKYhDEGtRbEwoac`（HEAD `f8bddcf`）
- 上线：commit `74e1f1e`，生产 `BUILD_ID=DmocwilrmzzmMiuh1Ramz`
- 门禁：本地 38/38（65.9s）、生产 38/38（100.1s）
- 单测：`test-match-ttl.mjs` 28 / `test-live-sync.mjs` 27 / `test-fm-cached.mjs` 11 / `test-site-match-date.mjs` 12，全 PASS

## 一、三项改动

### ① 跨日未开赛场次「双行紧凑时间」

- 上游 `data/matches?date=D` 是 **UTC 日历日桶**（北京 D 08:00 → D+1 07:59），因此北京 D+1 00:00–07:59 未开赛场次会出现在「D」列表尾部，单行只显示 `04:00`，容易被误读成「今天凌晨已开赛」。本轮只改**展示层**，不动分桶/合并/排序。
- 新增 `lib/format.ts:178` `siteMatchDate(utcTime?: string | number | null)`：显式 `ms + 8h` 后只用 `getUTC*` 取年月日时分，返回 `{ ymd: "20261202", md: "12/02", hhmm: "04:00" }`；空/非法/NaN/±Infinity 返回 `null`。既有 `hhmm()` / `phaseOf()` / `matchDateTime()` 未改（7 处引用不受影响）。
- 透传：`HomeClient.tsx` → `LeagueSection` → `MatchRow` 新增 `listDate`；`StatusCell` 仅在 `phase.kind === "upcoming" && sd && sd.ymd !== listDate` 时渲染双行，其余状态（同日未开赛 / 进行中 / 完赛 / 推迟取消）保持原样。
- 排版：上行 `sd.md` 10px `var(--fm-ink-3)`（浅 5.01:1 / 深 6.01:1），下行 `sd.hhmm` 14px `tabular-nums`；两层均 `lineHeight: 1` + `gap-px`，最大字号档 `--fm-fs=1.125` 下单元格内容 28px < 44px 行高。

### ② 首页联赛分组「全部展开 / 全部收起」

- 落位：`HomeClient.tsx` chips 行拆成「外层 `flex items-center gap-1.5 px-4 pb-2` + 内层横向滚动 `flex min-w-0 flex-1 ... overflow-x-auto` + 行尾 `shrink-0` 按钮」，保证 390 下按钮恒在视口内（实测 `x=278 / right=361`），筛选胶囊再多也不会把按钮滚出屏。
- 状态：`foldAll = { seq, key, open }` + `overrides`（键 `${filterKey}|${lg.id}-${lg.name}`），切日期/筛选时 `filterKey` 变化自然恢复 `i < 12` 默认规则；折叠状态**没有**进入 `filterKey`，不会导致整列重挂载。
- 文案：`collapsedCount > 0` → 「全部展开」；否则「全部收起」。单点某联赛组头后文案实时联动。
- `LeagueSection` 保留本地 `open`，通过可选 props `foldSeq/foldOpen/onOpenChange` 接收批量指令；内部 `useRef` 记录已处理的 `foldSeq`，仅在严格递增时同步，避免首挂载与 30s 静默轮询误覆盖用户手动折叠。
- 显示/禁用：`!stale && !(loading&&!data) && !(err&&!data) && groups.length>0`；`tvOnly && !tvById` 时禁用。

### ③ `TabsBar` 关闭子 Tab 预取

- `components/match/TabsBar.tsx:50` 唯一 `<Link>` 加 `prefetch={false}`。
- 原理：`router.refresh()` 会让 Router Cache 失效，Next 随后对视口内所有可见 `<Link>` 重新预取；`/match` 页的 6 个 Tab 恰好 5 个同级预取 + 1 个当前页刷新，且 5 个预取共用同一 `_rsc` token。
- 效果：`/match` 子集 `_rsc` **6 → 1**；首屏也少 5 个冗余预取。Next 16.4.6 中 `prefetch={false}` 同时关闭 hover/touch 意图预取，click 导航不受影响（实测 Tab 切换 21ms）。
- 未改 `MatchHeaderCard`（3 个 `_tree` 低成本预取）、TopNav、BottomNav、`MatchLiveSync`。

## 二、建前对抗 Review（只读子 Agent，结论 PASS）

核查 5 项全部通过：`siteMatchDate` 纯 +8h/getUTC*、零本地时区/零 `suppressHydrationWarning`、未动 `hhmm()`；双行条件与排版在 44px+1.125 下不溢出且只用 `--fm-ink-3`；折叠状态未进 `filterKey`、`useRef` 守卫正确、按钮 `shrink-0`、条件逐字一致；TabsBar 仅 1 行、红线文件未动；无新增定时器/请求/缓存、FT 6h 与 0 定时器无回退。

Review 提出的 4 条非阻塞已修：

1. `MatchRow` 不再读 `match.timeTS`（epoch 秒会被当毫秒），统一用 `status.utcTime`；
2. `defaultOpen={isGroupOpen(lg,i)}` 修「切走再切回文案与视觉不一致」；
3. 注释修正为「旧键不命中」（`filterKey` 前缀天然隔离）；
4. untracked 的 `scripts/test-site-match-date.mjs` 已入库。

## 三、生产 E2E（Chrome 158，桌面 1440 / 移动 390×844）

### ① 跨日双行

- 初始 36 行（前 12 组展开）：**17 行双行 / 19 行单行 / 0 裁切**；`--fm-fs=1.125` 与 `1` 两档结果一致，`gridH` 恒 44。
- 样本：`12/02 03:45 格里诺克莫顿 vs 艾尔联`、`12/02 04:00 国际米兰 vs 热那亚`、`12/02 02:00 布鲁尔 vs 阿劳`、`12/02 03:30 洛桑 vs 草蜢`。
- SSR HTML 含 `全部展开`×1、`12/02`、`04:00`；控制台仅 7 条 `/api/img?...leaguelogo...&nf=1` 404（Round 32 既有占位兜底），**无 #418**。
- 截图：`fix/prod-home-crossday-1440.png`（最大字号档）。

### ② 全部展开 / 全部收起（390×844）

| 检查 | 结果 |
| --- | --- |
| 按钮位置 | `x=278 / right=361 / w=83 / h=32`，`inViewport=true` |
| 横向溢出 | `scrollWidth = innerWidth = 390` |
| 行数 | 36 →（全部展开）139 →（全部收起）0 |
| 文案 | 全部展开 → 全部收起 → 全部展开 |
| 单点联动 | 单开一个联赛后文案回到「全部展开」 |
| 33s 静默轮询 | 行数 139、文案「全部收起」均保持 |

截图：`fix/prod-home-fold-390.png`、`fix/prod-home-foldbar-1440.png`。

### ③ `_rsc` 降载 + FT 秒开

- FT `/match/1000022855`：页面首载全站 `_rsc` 25 个；`window.next.router.refresh()` 后 +14，其中 **`/match` 子集 = 1**（仅当前页 `/match/1000022855`，改前为 6）。
- 客户端 `matchDetails` 请求 **0**；子 Tab 点击 `urlMs=21ms`；console error 0。

## 四、已知边界

1. 既有 `hhmm()` 仍按浏览器本地时区渲染「同日单行」时间；非 +8 时区浏览器会出现「同日单行=本地时区、跨日双行=+8」口径混用——属既有问题（本轮不扩面），但跨日双行本身 SSR/任意时区一致、无水合错误。
2. 「全部收起」后列表为 0 行属设计（只保留 42 个联赛组头），再点「全部展开」恢复。
3. 行容器实测高度 45px = 44px 内容 + 1px 发丝线，非裁切；`gridH` 恒 44。
4. 联赛 logo 的 `/api/img?...&nf=1` 404 是 Round 32 的占位兜底链路（缺图→真 404→前端占位），非本轮引入。

## 五、改动文件

```
components/home/HomeClient.tsx     | 72 +++++++++++++++--
components/match/LeagueSection.tsx | 31 +++++++-
components/match/MatchRow.tsx      | 54 +++++++++++--
components/match/TabsBar.tsx       |  1 +
lib/format.ts                      | 32 ++++++++
lib/i18n.tsx                       |  2 +
scripts/test-site-match-date.mjs   | 154 +++++++++++++++++++++++++++++++++++++
```
