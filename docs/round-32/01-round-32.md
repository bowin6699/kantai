# Round 32 · 跨零点 LIVE 合并 + 品牌/暗色/页脚等 6 项精修

- 代码：`91dbc72`；生产 `BUILD_ID=SD-8WWjc55K5AmMC4C0dR`
- 门禁：本地 38/38（63.7s）、生产 38/38（61.5s）
- 并发：6 个子代理分 2 批（≤4/批），共享文件由主代理收口

## P0-1 导航品牌上下两端对齐 + 搜索框对比度

| 项 | 改前 | 改后 |
|---|---|---|
| 结构 | 「看台」一体渐变 + 副标 THE STAND 居中 | 文字列固定 58px，「看」「台」各一 span，`flex w-full justify-between` |
| 对齐 | 主标与副标两端不齐 | 看 ink left 94 / 台 ink right 152 = 副标 T/D 两端（≤1px） |
| 副标 | 9px（字重/字距偏松） | 9px/700/0.10em，`wordSpacing:-1.056px` 光学补偿 |
| 颜色 | 主标渐变、副标灰 | 主标 16px/800 亮 `#1A1F2C` 暗 `#F0F4F8`；副标亮 `#647084` 暗 `#9FB0C7` |
| 搜索 | 图标/占位偏暗 | 图标与 placeholder 亮 `#647084`、暗 `#94A3B8`（≥4.5:1） |

文件：`components/layout/BrandMark.tsx`、`components/layout/SearchBox.tsx`、`app/globals.css`。

## P0-2 跨零点 LIVE 在「今天」视图消失

根因：`data/matches?date=YYYYMMDD` 的 `date` 是**上游 UTC 日历日**，而「今天」视图按北京时间取日期。
北京 00:00–08:00 期间，昨晚 22:30–23:45 开球仍在进行中的比赛落在 **UTC 昨天桶**，今天桶里没有 → 头卡「正在进行 0 场」、`● 直播` 筛选为空，但详情页仍显示 LIVE。

改法：
- 新增 `lib/todayLiveMerge.ts`：`mergeTodayLive(today, yesterday)` 只取 `started && !finished && !cancelled`，按 `match.id` 去重，按 league 归组（today 有同 id 分组则插入，否则新建分组并沿用昨天元数据），组内按 `status.utcTime` 升序；`mergeTodayLiveIfNeeded(date, today, loadYesterday, now)` 为唯一入口（非今天 / 昨天取不到 / 抛错 → 静默回退原数据）。
- 今天判定统一 `siteYmd()`（`Intl` + `Asia/Shanghai`，缺 ICU 回退 `+08:00`）；昨天桶 = `previousUtcDateKey(date)`。
- BFF 今天视图**所有出口**合并：主路径、peek 微缓存早退、snapshot 降级、ESPN 备用源、local 兜底；响应头 `X-Live-Merged`、`X-Live-Merge-Source`；其它日期无任何合并头。
- `lib/matchesSingleflight.ts` 单槽 → keyed Map（最多 4 key、单条 2MB、总 4MB），避免今天/昨天两 key 互相覆盖导致每轮翻倍出网。
- SSR `app/page.tsx` 同样合并，日期改用 `siteYmd(now)`。

实测（北京 2026-11-27 00:55）：

| 检查 | 本地 | 生产 |
|---|---|---|
| 今天 API `x-live-merged` | 8 | 6 |
| 今天总场次 / id 唯一 | 165 / 165 | 163 / 163 |
| 头卡「正在进行」 | 8 | 6 |
| `● 直播` 列表条数 | 8（计数「共 8 场 · 全部 165 场」） | 6（「共 6 场 · 全部 163 场」） |
| 昨天 / 明天 `x-live-merged` | 0 | 0 |
| 5 并发上游次数 | 1 | — |
| ESPN / snapshot 降级合并 | 6 / 8 场，无重复 | — |

单测（`lib/todayLiveMerge.ts`，24 项）：合并/去重/不混入完赛/升序/多组隔离/入参不变/幂等/跨月跨年/降级。
未改 SQLite 表结构、未触碰 Round 30 完赛缓存与 Round 28 轮询机制。

## P1-3 暗色对比度

| 位置 | 改前 | 改后 |
|---|---|---|
| 首页日期行 | 偏暗灰 | 主 `#E2E8F0`、次要 `#9FB0C7` |
| 筛选胶囊 | 深底深字 | bg `#1E2633` + 文字 `#D8E1EE` + `ring-1 ring-inset ring-[#2E3A4D]`（ring 不占盒模型） |
| all-leagues 副标题/placeholder/分组标题 | < 4.5:1 | ≥ 8.6:1 |
| favourites 空状态文案 | 偏暗 | ≥ 8.6:1 |

## P1-4 联赛图标占位 + 深色队徽柔光

- 新增 `components/ui/LeagueLogo.tsx`：加载失败（`onError` 或 `complete && naturalWidth===0`）渲染中性圆底足球线框；亮 `#E8EEF5`/`#647084`、暗 `#222C3B`/`#8E9BAE`；URL 追加 `nf=1` 让 `/api/img` 返回真 404；失败态按联赛 id 自动重置。
- 替换 5 处：`HomeRails`、`LeagueSection`、`TeamPanels`、联赛页头部/详情。
- `TeamCrest` 真实队徽加 `dark:drop-shadow-[0_0_1.5px_rgba(255,255,255,0.32)]`；占位盾牌不加；不 invert、不改原色。

实测：首页 13 个占位圆底可见（亮 `rgb(232,238,245)`/暗 `rgb(34,44,59)`）；暗色 130 个真实队徽 filter 生效、0 张 invert。

## P1-5 全局共享页脚

- 新增 `components/layout/SiteFooter.tsx`：`mx-auto w-full max-w-[1400px] px-4 md:px-6` + `mt-8 border-t py-6 text-center`；第一行 13px/600，第二行 11px（亮 `#647084` / 暗 `#8E9BAE`）。
- 挂到 `app/layout.tsx`（`</main>` 后，`overflow-x-clip` 容器内），外包 `pb-[58px] md:pb-0` 给移动端底栏让位；`main` 的 `pb-24` → `pb-6 md:pb-10`。
- 删除 13 个页面级页脚（fifaranking/referee/match/rumours/players/topnews/leagues/stadium/best-rated/coach/teams/HomeClient/design-spec）；`/compare` 的 `<FootNote>` 属内容注释，保留。

实测：首页/新闻/FAQ/设置/联赛/收藏/对比页 **footer 各 1 个**，`x=20 w=1400` 与内容对齐、文本居中、无重复；390 下 `padding-bottom:58px` 不被底栏遮挡。

## P1-6 联赛名/阶段名、新闻裁切、粘性日期头

- `lib/zhNames.ts`：STAGE 补 `promotion play-offs`→升级附加赛、`relegation round`→保级轮、`relegation play-offs`→保级附加赛、`1st/2nd round`→首轮/次轮、`girone a/b/c`→A/B/C 组等；LEAGUE 去国家化 11 条（`Segunda Division`→乙级联赛、`Primera A/B`→甲级/乙级联赛、`Super Liga`→超级联赛等）+ GEN 精确覆盖 13 条。
- 回归 332 条联赛仅 16 条变化均为预期；修掉「智利 · 哥伦比亚乙级联赛」→「智利 · 乙级联赛」。
- `components/home/HomeRails.tsx` 新闻标题保留 `line-clamp-2`，行高 `leading-[1.4]` → `leading-snug`。
- `app/globals.css` 粘性日期头 `[data-stuck="true"]` 增加 `border-bottom-color: var(--fm-line)` 与 `0 6px 18px -12px rgba(15,23,42,.28)` 轻阴影（暗色 `.55`）。

## 验证

- 构建：`rm -rf .next && NODE_OPTIONS=--max-old-space-size=3000 ./node_modules/.bin/next build` → exit 0，`BUILD_ID=SD-8WWjc55K5AmMC4C0dR`。
- `npx tsc --noEmit` 0 错；eslint 0 error。
- 门禁：本地 38/38（63.7s）、生产 38/38（61.5s）。
- 横向溢出：1440 / 390 全部 0；导航单行。

## 截图

`docs/round-32/fix/`：`home-1440-light/dark`、`home-390-light/dark`、`all-leagues-1440-dark`（本地），`prod-home-1440-light/dark`、`prod-home-390-light/dark`、`prod-all-leagues-1440-dark`（生产）。

## 已知限制

- 昨天桶在 25s 窗口内会多一次上游取数（已由 keyed 微缓存 + 单飞 + 令牌桶兜底）。
- snapshot 降级的合并完整度取决于昨天快照新鲜度，缺失时合并数偏低但不报错。
- SSR 日期由服务器本地时区改为 Asia/Shanghai，属修复；若有脚本依赖旧行为需留意。
