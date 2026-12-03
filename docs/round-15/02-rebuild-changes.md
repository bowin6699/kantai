# Round 15 · 整站视觉与交互重构（改动清单）

> 执行日期：2026-11-23 · 部署：`a8ca1cf` / `fix(i18n)` / 本次 CSS 微调
> 用户任务原文见对话 m12531：允许完全重筑 UI，但保留功能、数据结构、内容逻辑；字号只允许 10/12/13/14/15/16/17/18/19/20 十档。

## 一、设计令牌（`app/globals.css`）

| 类别 | 令牌 |
| --- | --- |
| 字号 | `--fs-10` … `--fs-20`（×`--fm-fs` 外观滑杆），配 `--lh-10…20` 行高 |
| 字重 | `--fw-regular/medium/semibold/bold` = 400/500/560/650 |
| 间距 | `--sp-1…16` = 4…64 |
| 圆角 | `--r-1…5` = 4/6/8/12/16，`--r-full` |
| 阴影 | `--sh-1/2/3`（极轻，深色更浅） |
| 动效 | `--dur-1…5` = 120/180/240/320/480ms；`--ease-out`、`--ease-in-out`、`--spring` |
| 评分 | `--rate-1…6` 六档（红/琥珀/中性/冷绿/墨绿/深墨），深色单独一套 |
| 草皮 | `--pitch-grass / --pitch-line / --pitch-line-strong`，深色深一档 |

排版语义类：`.t-display .t-h1 .t-h2 .t-title .t-body .t-meta .t-label .t-label-latin .t-num`；
工具类：`.fs-10…20`、`.num`、`.fm-lift`、`.fm-press`、`.fm-rule`、`.fm-grouphead`、`.fm-solid`。

**字号收敛**：codemod 把 81 个文件 732 处 `text-[…]` 换成 `.fs-*`，全站不再出现任意 px 字号；内联 `fontSize` 全部改为 `var(--fs-*)`。

## 二、动效体系

- `components/layout/MotionRoot.tsx`：全局 IntersectionObserver + MutationObserver 驱动 `[data-reveal]`，进入视口淡入上浮 10px，`--i` 错峰 60ms。
- 仅 `html.js` 下隐藏，脚本失败时内容照常可见；`prefers-reduced-motion` 全关。
- `components/ui/CountUp.tsx`：首页 hero「今天 N 场」滚动计数（rAF + easeOutCubic）。
- 微反馈：`.fm-lift`（卡片 hover 上浮 + 阴影）、`.fm-press`（按钮按压缩放）、链接/行 hover 统一 `--fm-hover` 底。
- 页面切换：各 tab 内容 `fm-fade` 淡入；球员节点入场 `nodeIn` 弹簧错峰。
- 只动 `transform/opacity`，不触发重排。

## 三、绿茵场阵容图（重写）

- `components/match/LineupPitch.tsx`（672 行）+ `lineupPitch.css`（原计划 CSS Module，因 `next.config.ts` 的 `*.css` Turbopack 规则会吞掉 module 映射，改为 `lp-` 前缀全局类 + 显式映射）。
- 真实比例：1 单位 = 10cm，`680 × 1050`（68×105m）；外框、中线、中圈、两端禁区/小禁区、点球点、罚球弧、角球弧、球门全部按 FIFA 比例绘制；线宽 1.4、白色 50%；草皮底色令牌 + 12 条明暗剪草纹 + 径向暗角。
- 球员节点：头像 + 号码角标 + 评分徽章（评分色阶六档）+ 中文名；主队在上/左，客队在下/右；每队按自己的 `verticalLayout` 归一化纵深（门将压底线、双方前锋间留空当），同队横向坐标镜像。
- 交互：hover/键盘聚焦出预览卡，点击钉住；卡片按位置自动上下翻转、左右 clamp；点空白/Esc 收起；手机点按同样生效。
- 手机：节点 42px、名字单行省略（点开卡片看全名）；`prefers-reduced-motion` 下无入场动画。
- 门禁兼容：`.fm-pitch` 保留 + 内部唯一 1px 边框 div（浅色 3.42:1 / 深色 4.30:1），球员节点是 `<button>` 不参与边框探针。

## 四、页面与组件

- `TabsBar`：手机上 6 个 tab 不再被裁切，右缘渐隐提示可横向滚动。
- `EventTimeline`：宽度 840→1040，无名字的事件（半场/加时）显示人话标签，行 hover。
- `MatchHeaderCard`：内边距收紧、比分 20 档加粗、红牌角标缩小。
- `MomentumChart`：颜色改令牌（深色下不再隐形）。
- `LeagueTable`：胜/平/负小球 18×18 + 10px，资格条墨色深浅阶梯。
- `LeaderBoards`：三列排布 + 行分隔线（数据榜页不再稀疏）。
- 搜索页：空态组件化、结果行分隔线、chips 14 档。
- 球队页：赛程日期列、教练历史赛季列加宽不再折行/截断。
- 新闻/转会/联赛页：`data-reveal` 入场、卡片 hover 上浮。
- 新增空/错/骨架组件 `components/ui/States.tsx`。
- 焦点环全局 `:focus-visible` 2px 墨色。
- i18n：补 11 条联赛中文名 + 亚冠东西分区规则。

## 五、验证

- 本地：`next build` exit 0；`ACCEPT_BASE=http://127.0.0.1:3101 node scripts/accept.mjs` → **38/38**；320/360/390 宽 × 4 个页面 `scrollWidth === clientWidth`。
- 线上：`scripts/deploy-server.sh` 部署后 **38/38 exit 0（63.9s）**；冒烟 home/matches/sources/upstream 全 200。
- 截图：`docs/round-15/final/{home-light,lineups-light,stats-light,home-mobile,lineups-mobile}.png`。

## 六、后续建议（未做，等指令）

1. 球员/球队页 tab 内容也可加共享元素过渡（跨路由）——需要 View Transitions，改动面较大。
2. 排名/统计数字滚动计数只上了首页 hero，榜单可扩展。
3. 深色模式下第三方队徽（浅底 PNG）有白边，可考虑统一衬一个极浅圆底。
4. 「近期比赛」右栏与统计页的长数值（如 131,540）可加 hover 提示说明口径。
