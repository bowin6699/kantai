# Round 14 — 视觉体系重构：墨黑 / 暖纸 / 单一信号色

用户反馈（m12118）：

> 「我觉得现在板块分得不太好看……整体这个绿色不太好看，AI 感太浓了，就包括咱们这个图标，我觉得可以设计成黑色的，或者跟足球相关的等等。」

约束（m12200）：**各版面字体必须协调统一**，不能再出现「每页字号不一样」。

## 1. 参考对象（都点进原始案例站扒 CSS，而不是只看 Awwwards 列表）

| 案例 | 能借鉴的部分 | 具体数值 |
|---|---|---|
| [FieldRank](https://www.fieldrank.run)（Awwwards Nominee，越野跑排名） | 与榜单/表格最接近：暖纸底、发丝线、等宽数字、近零阴影 | paper `#FAF9F6` / canvas `#F1EFEA` / ink `#161513` / line `#E9E6DF` / 弱字 `#ABA69C`；圆角 0–10px；单一暖黄 `#F5A524` 只用于标签 |
| [Sixes Social Cricket](https://sixescricket.com) | 奶油底 + 单一爆色可以很高级 | 大面积奶油 + 一处荧光粉 |
| [The Last Tango](https://www.thelasttango.com/) | 一屏只有一个主角 | 深藏青 + 金 + 衬线大字 |
| [CCO Padel](https://ccopadel.com) | 细描边、无多余装饰 | 近白底 + 1px 线 |

四条共性：**一屏一个主角 / 95% 无彩色 + 一个强调色 / 发丝线与留白代替卡片阴影 / 数字等宽 + 大标题字重偏轻、行高≈1**。

## 2. Token（`app/globals.css`）

浅色：

```css
--fm-page        #F1EFEA   /* 暖纸画布 */
--fm-card        #FAF9F6   /* 纸白卡片 */
--fm-surface-2   #F6F4EE
--fm-line        #E3DFD5
--fm-line-soft   #ECE8DE
--fm-ink         #161513
--fm-ink-2       #37342E
--fm-ink-3       #7A7568
--fm-ink-4       #A9A398
--fm-hover       #F2EFE8
--fm-signal      #E2402B   /* 唯一强调色：直播、红牌、预警 */
--fm-on-ink      #FAF9F6   /* 压在深色块上的文字，深色模式自动反相 */
--fm-warn        #C8871A
--fm-radius      8px
--fm-radius-chip 4px
--fm-shadow      none
```

深色：`--fm-page #111110 / --fm-card #181715 / --fm-line #2B2926 / --fm-ink #F5F3EE / --fm-signal #FF5A45 / --fm-on-ink #111110`。

`@theme inline` 里 `--color-brand` 改为 `var(--fm-ink)`（**品牌色跟随主题反相**），`--color-live` → `var(--fm-signal)`，`--color-primary-foreground` → `var(--fm-on-ink)`。绿色 `#00985f` 全站退场。

> 踩坑：`--color-brand` 原来是写死的 `#161513`，深色主题下压在深色卡片上等于隐形；改成 `var(--fm-ink)` 后所有「选中态白字」必须换成 `--fm-on-ink`，否则深色下白字压浅底（曾导致日期条「今天」、联赛 chip 完全不可读）。

## 3. 排版语义类（新页面只用这些类）

| 类 | 字号/行高/字重 | 用途 |
|---|---|---|
| `.t-display` | 2.25rem → lg 2.75rem / 1.04 / 650 / -0.02em | 一屏一个主角（首页「今天 N 场」） |
| `.t-h1` | 1.375rem / 1.15 / 650 | 页面标题 |
| `.t-h2` | 1.0625rem / 1.25 / 640 | 区块标题 |
| `.t-title` | 1rem / 1.35 / 560 | 队名、球员名、联赛名、新闻标题 |
| `.t-body` | 0.875rem / 1.55 / 400 | 正文 |
| `.t-meta` | 0.8125rem / 1.45 / 420 | 次级信息（日期、来源、场次） |
| `.t-label` | 0.6875rem / 620 / 0.02em | 中文小标签；拉丁字母用 `.t-label-latin`（0.1em + uppercase） |
| `.t-num` | tabular-nums + tnum | 比分、积分、时间 |

> 踩坑：`.t-label` 最早用了 `.08em` 字距，中文直接被拉成「英 格 兰」。中文只用 0.02em，疏排交给拉丁类。

## 4. 组件改动

- **品牌标识** `components/layout/BrandMark.tsx`：绿色渐变方块 → **黑白足球母题**（墨色圆盘 + 纸色五边形 + 五条缝线，深色自动反相）；`app/icon.svg` favicon 同款。
- **顶栏** `components/layout/TopNav.tsx`：56px 高、`max-w-[1760px]`、导航 0.8125rem/500、激活态 = 墨色文字 + 2px 墨色下划线（去掉绿色胶囊）。
- **首页** `app/page.tsx`：新增编辑式 hero（日期 + `今天 N 场` 大标题 + 正在进行/覆盖赛事）；主网格 `212px | 1fr | clamp(368px,25%,430px)`。
- **比赛分组** `components/match/LeagueSection.tsx`：分组头改 `fm-grouphead`（40px 薄条 + 发丝线，吸顶）；国家 = `.t-label`、联赛 = `.t-title`、场次数 = `.t-label t-num`。
- **比赛行** `components/match/MatchRow.tsx`：行高 44、时间等宽、队名 `.t-title`、`fm-row-in` 进场 stagger（`--i` × 14ms）。
- **积分榜** `components/league/LeagueTable.tsx`：胜/平/负小球改**单色**（胜=墨实心、平=浅底、负=空心描边，18×18、字 0.6875rem）；上游彩色 `qualColor` 资格条压成墨色深浅阶梯（100/62/38/22%）。
- **比赛页头部** `components/match/MatchHeaderCard.tsx`：去掉径向渐变（AI 感来源），改纯纸底 + 底部发丝线。
- **动量图** `components/match/MomentumChart.tsx`：大面积饱和渐变 → 墨/信号红 16% 低透明度。
- **射门点** `components/player/PitchPanel.tsx`：进球 = 墨、非进球 = 弱墨、门将 = 信号红；描边用 `var(--fm-page)` 保证深浅两套都满足环/填 ≥ 3:1（门禁 G3-c）。
- **评分徽标**（`DeepPanels` / `TopRated` / `LineupPanel`）：8+ 墨、7+ 次墨、6+ 弱墨、<6 信号红。
- **页面壳** `components/extra/Shell.tsx`：`PageHead` 改 `.t-h1` + 底部发丝线；`SectionLabel` 改 `.t-label`。
- **转会列表** `app/transfers/page.tsx`：自由转会/租借弱化为 ink-3，实价转会才用墨色加粗。
- **动效**：`fm-flash`（比分变化，信号红 0.9s）、`fm-score-flip`（0.32s 翻牌）、`fm-row-in`（stagger）；全部在 `prefers-reduced-motion` 下降级。

## 5. 部署与验证

- 部署流程：`git commit` → rsync → 服务器 `bash scripts/deploy-server.sh`（清 of_html 页面缓存 → build → pm2 reload → 冒烟 → `nginx -t`）。
- 生产门禁：`ACCEPT_BASE=https://onefootball.bwin369.fun env -u NODE_OPTIONS node scripts/accept.mjs` → **38/38 exit=0**。
  - 期间修过三处：①`--color-brand` 静态值导致深色下射门点环/填 1.02（改主题跟随 + 描边用 page 底色后恢复 3:1 以上）；②`stickyTop` 基线 62 → 58（顶栏 60→56）；③深色选中态白字不可读（→ `--fm-on-ink`）。
- 截图（`docs/round-14/`）：`final/home.png`、`final/home-dark2.png`、`final/match.png`、`final/league.png`、`final/news.png`、`final/player.png`、`final/search.png`、`final/home-m.png`（390×844）。

## 6. 已知遗留

1. 比赛页「近期比赛」右对齐列（联赛 / 进球 / 比分 / 评分）间距仍偏紧。
2. 联赛页右栏部分长队名在 1366 宽度下仍可能截断（`clamp(360px,26%,430px)` 是折中值）。
3. 移动端只逐页扫过首页/比赛/联赛/球队，其余内页尚未逐张复核。
4. 字体 `<link>` 仍是系统 Inter 回退（参考站用 Geist），若要更贴近可后续自托管 Geist。
