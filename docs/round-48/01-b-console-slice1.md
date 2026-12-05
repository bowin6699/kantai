# Round 48 · 方向 B「控制台」第一批落地（外壳 + 首页 + 比赛详情）

## 背景与范围

用户确认按设计沙盒 `看台-UI-设计沙盒/prototypes/b2` 的 B 方向落地（2026-12-05 决策）。本批为 **P0+P1 切片**：

- 全局外壳：左侧频道轨 + 顶部状态栏 + `b-console.css` 皮肤令牌
- 首页：按 B 原型重排（SEL / PGM / SRC / RUN / SIDE 五区）
- 比赛详情：PGM 记分牌 + 01–06 编号页签 + 行式统计 + 新时间轴
- 其余页面（球队/球员/联赛/新闻/搜索/收藏/设置等）：本批 **未改结构**，随外壳套用部分令牌，留待下一批

## 改动清单

| 文件 | 说明 |
| --- | --- |
| `app/b-console.css` | B 皮肤层：`--b-*` 令牌 + 产品 `--fm-*`/`--blue`/`--garnet`/chip/radius 映射；删 `import` 即回滚 |
| `app/layout.tsx` | 用 `B2ChannelRail` + `B2StatusBar` 替换旧 `TopNav`，包 `.b-console`；其余（脚本/主题/字号/TG 桥）未动 |
| `components/layout/b2/B2ChannelRail.tsx` | 76px 频道轨：品牌块 + 01–09 频道 + DAY/NITE |
| `components/layout/b2/B2StatusBar.tsx` | 56px 状态栏：THE STAND/ON AIR/日期时间/搜索/登录/EN/主题/设置 |
| `components/layout/BottomNav.tsx` | `md:hidden` → `lg:hidden`（平板 768–1023 仍用底栏，≥1024 由频道轨接管） |
| `components/home/b/*` | DateBar / FocusCard / FilterPanel / RunGroup / SideRail / ui（B 首页组件，953 行） |
| `components/home/HomeClient.tsx` | 渲染层整块重排（数据层 1–605 行原样保留：30s 轮询/跨零点/收藏/筛选/四态） |
| `components/home/HomeRails.tsx` | `RailNews` 加 export 供右栏复用（1 行） |
| `app/match/[matchId]/[[...tab]]/page.tsx` | B 记分牌/视频位/B 页签/主栏+侧栏布局 |
| `components/match/*` | MatchHeaderCard / TabsBar / EventTimeline(+css) / StatsPanel / MomentumChart / XGTimeline / H2HPanel 重排；新增 `matchConsole.css` |
| `README.md` | 补中文项目介绍（GitHub 页面） |

## 明确不动的边界

- 数据层、API、SQLite 表、`lib/fotmob.ts`/`lib/entityData.ts`、播放器 HLS 三态逻辑、`.fm-pitch` 门禁钩子、生日历/滚动渐显钩子、`app/globals.css` 未改。
- 时间轴排序/补时/主客判定、比分联动轮询、跨零点逻辑均沿用原实现。

## 验证

- `npx tsc --noEmit` 0 错；`npx eslint`（改动文件）0 error（既有 `<img>` warning 除外）。
- 38/38 门禁：`ACCEPT_BASE=http://127.0.0.1:3105 node scripts/accept.mjs` → **pass=38 fail=0，165.0s**。
- 真实 Chrome 截图（1440×1200 明/暗、390×844 明）：`docs/round-48/shots/`
  - `home-1440-light.png`、`home-1440-dark.png`、`home-390-light.png`
  - `match-1440-light.png`、`match-1440-dark.png`
- 390 宽度 `scrollWidth=390` 零横向溢出；状态栏在 <640 仅保留品牌/搜索/登录/主题/设置。

## 已知缺口（下一批）

1. 球队/球员/联赛/新闻/搜索/收藏/设置/文章等页面仍是旧版内容样式（共享外壳已换）。
2. 首页底部滚动字幕（crawl）未做；转会卡为无数据源空态。
3. 新闻缩略图沿用旧尺寸；状态栏图标可再收敛（设置图标与主题太阳易混）。
4. 视频位仅做版式；无集锦时自动隐藏，播放器逻辑零改动。

## 回滚

- 代码：`git revert <this-commit>` 后 `bash scripts/deploy.sh --local-build`。
- 仅皮肤：删除 `app/layout.tsx` 的 `import "./b-console.css"` 即回到旧皮肤（外壳组件仍会渲染，需一并回退）。

## 发布记录（部署后回填）

- BUILD_ID：
- 门禁：本地 38/38、线上 38/38
- 线上验收：
