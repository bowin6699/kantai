# Round 4 · 与 fotmob live 的逐页内容块对照

> 采集时间：2026-11-12 10:40（Asia/Shanghai）
> 方法：`scripts/probe.mjs` 打开 fotmob live（Electron 内核，等待 JS 渲染）与本地 dev，抓取 `h1–h4` 标题与 `body.innerText`，逐块比对。
> 原始数据：`/tmp/audit/{fm,us}-{home,league,team,player}.json`
> 本文取代 `docs/round-3/01-copy-gap.md` 中已过期的"真缺口"结论。

## 一、结论

- fotmob 的足球内容块，我们已覆盖约 **85%**。
- round-3 文档列的 15 个"真缺口"里，**9 个已在该文档写作之后完成**（赛程难度、教练数据、球队简介、五维分档、traits、联赛全名、阵容评分等），文档未回填。
- 当前真实缺口集中在三处：**新闻流（联赛/球队页）、球队页的榜单与历史 tab、比赛页的 About the Match 聚合**。

## 二、逐页对照表

### 2.1 首页

fotmob live 标题：`Top leagues / All leagues / Matches / UEFA Nations League A / Spain - Copa del Rey - 1st Round / News / Premier League / England`

| 块 | fotmob | 我们 | 判定 |
|---|---|---|---|
| 按日期分组的比赛列表 | ✅ | ✅ 日期条 + 当天比赛 | 已覆盖 |
| 联赛全名 + 阶段 | ✅ `Spain - Copa del Rey - 1st Round` | ✅ `国际 - Friendlies 第 1 轮` | 已覆盖 |
| 新闻区 | ✅ | ✅ 页尾「新闻」卡片 | 已覆盖 |
| **Top leagues 热门联赛快捷区** | ✅ | ❌ 无 | **缺** |
| All leagues 入口 | ✅ | ✅ `/all-leagues` 独立页 | 已覆盖（入口位置不同） |

### 2.2 联赛页

fotmob tab（8）：`Overview / Table / Fixtures / Player stats / Team stats / Transfers / Seasons / News`
我们 tab（5）：`概览 / 赛程 / 积分榜 / 数据 / 转会`

fotmob 概览块：积分榜（含 Form/Next 两列）、Top rated、Top scorers、Top assists、News（7 条带来源与时间）。

| 块 | fotmob | 我们 | 判定 |
|---|---|---|---|
| 积分榜 | ✅ 含 Form/Next | ✅ 含 胜/近况 | 已覆盖（列略少） |
| 赛程 | ✅ 按日期分组（Saturday, November 21…） | ✅ 按轮次分组 | 部分：分组维度不同 |
| Top rated / 射手 / 助攻 | ✅ 概览内 | ✅ 在「数据」tab | 已覆盖（位置不同） |
| **News 新闻区** | ✅ 7 条 | ❌ 无 | **缺** |
| **Team stats tab** | ✅ | ❌ 无 | **缺** |
| **Seasons tab** | ✅ | ❌ 无（赛季选择在顶栏） | 缺（低优先） |

### 2.3 球队页

fotmob tab（9）：`Overview / Table / Fixtures / Squad / Player stats / Team stats / Transfers / History / News`
我们 tab（5）：`概览 / 赛程 / 阵容 / 数据 / 转会`

fotmob 概览块：新闻+近期战绩、Next match、Daily summary（AI 生成）、积分榜、Coach win percentage 全历史折线、Top rated（球员评分榜）、Stadium、News、About。

| 块 | fotmob | 我们 | 判定 |
|---|---|---|---|
| Next match | ✅ | ✅ 接下来的比赛 4 场 | 已覆盖 |
| Team form | ✅ | ✅ 近期战绩 5 场 + 顶部 W/L | 已覆盖 |
| Daily summary | ✅ AI 生成 + More | ✅ 每日摘要 + 原文 | 已覆盖 |
| Fixture difficulty | ✅ | ✅ 赛程难度红黄绿 | 已覆盖 |
| 积分榜 | ✅ 含 Form/Next | ✅ 20 队 | 已覆盖 |
| **Coach 历史** | ✅ 12 任教练胜率折线 | ⚠️ 只有最新一季一行（胜率 70% / 2.10） | **部分** |
| **Top rated 球员评分榜** | ✅ | ❌ 无（有队内射手） | **缺** |
| Stadium | ✅ | ✅ 球队信息卡（容量/启用/地址） | 已覆盖 |
| **About 简介（成立/荣誉）** | ✅ | ❌ 只有球场事实，无俱乐部简介 | **缺** |
| **News 新闻 tab** | ✅ | ❌ 无 | **缺** |
| **Player stats / Team stats / History tab** | ✅ 各 1 | ❌ 无 | **缺**（History 优先） |

### 2.4 球员页

fotmob 块：信息卡、身价曲线、赛季统计、比赛记录表（可按球队/联赛筛选）、Heatmap、Season shot map、Season performance 五维（Shooting/Passing/Possession/Defending/Discipline，带 rank 档位）、About、Player traits、Career（Senior / National team / Youth）。

| 块 | fotmob | 我们 | 判定 |
|---|---|---|---|
| 信息卡 | ✅ | ✅ 7 项 + 身价 | 已覆盖 |
| 赛季统计 | ✅ | ✅ 含 645′ | 已覆盖 |
| 身价 | ✅ 曲线 + 峰值 | ✅ 当前 + 峰值 | 部分（无曲线） |
| 比赛记录 | ✅ 可筛选 | ✅ 近期 5 场 + 全部 46 场 | 已覆盖 |
| Heatmap / Shot map | ✅ | ✅ 数据 tab | 已覆盖 |
| 五维能力 | ✅ rank 档位 | ✅ 百分位（射门 75/传球 57/控球 71/防守 48/纪律 47） | 已覆盖（呈现不同） |
| 球员特性 | ✅ | ✅ 6 项（创造机会 71…触球 91） | 已覆盖 |
| Career | ✅ Senior/国家队/青年 | ✅ 俱乐部/国家队 切换 | 已覆盖 |
| **About 简介** | ✅ | ❌ 无 | 缺（低优先） |

### 2.5 比赛页

fotmob tab（4）：`Facts / Commentary / Lineup / Stats`
我们 tab（6）：`赛况 / 阵容 / 数据 / 积分榜 / 交锋 / 文字直播`

| 块 | fotmob | 我们 | 判定 |
|---|---|---|---|
| 赛况 / 阵容 / 数据 / 文字直播 | ✅ | ✅ | 已覆盖 |
| 积分榜、交锋 | ❌ | ✅ | 我们超出 |
| 球员评分 | ✅ | ✅ 阵容页数字评分 | 已覆盖 |
| **About the Match**（球场/裁判/天气/上座） | ✅ | ❌ 无聚合块 | **缺** |

## 三、缺口清单（按可感知度）

| # | 缺口 | 页面 | 工作量 |
|---|---|---|---|
| 1 | 联赛页 News 区 | `/leagues/<id>` | 小（复用 `/api/fm` 新闻接口） |
| 2 | 球队页 News tab + Top rated 评分榜 | `/teams/<id>` | 中 |
| 3 | 首页 Top leagues 热门联赛区 | `/` | 小 |
| 4 | 比赛页 About the Match 聚合 | `/match/<id>` | 小 |
| 5 | 球队页 About 简介（成立/荣誉） | `/teams/<id>` | 小（上游 `team-about` 已接） |
| 6 | 球队页 Coach 历史图表 | `/teams/<id>` | 中 |
| 7 | 球队页 History tab | `/teams/<id>/history` | 中 |
| 8 | 联赛 Team stats / Seasons tab | `/leagues/<id>` | 中 |
| 9 | 球员 About 简介 | `/players/<id>` | 小 |

## 四、明确不抄（自用无收益）

`/about` `/careers` `/advertise` `/cookiepolicy`、Newsletter、Predictor 小游戏、App 下载横幅、Cookie 弹窗、多语言（只保留中文 + EN 开关）。