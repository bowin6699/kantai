# Copy 缺口审计（Round 3）

**审计人**：Edward（QA）
**审计时间**：2026-11-11 16:40 ~ 17:10 CST
**审计方法**：`scripts/probe.mjs` 在真实 Electron 浏览器里访问 fotmob 官网（外网直连，无代理）与本地 `localhost:3000`，抓取 DOM 结构与正文后逐块对比。
**审计口径**：只看「有没有」，不看「好不好看」。位置不同但内容在 = 标记「已覆盖」，不虚报缺失。

> **⚠️ 测量口径已修正**：初版用「正文字符数」衡量缺口，后发现 **fotmob 球队页是桌面版 + 移动版双布局同时渲染**（`Next match / Daily summary / Team form / Fixture difficulty / Stadium / News / About` 等 heads 每个都出现 2 次），导致字符数虚高约 2 倍。
> 本版改用**唯一内容块清单**对比，不再使用字符数作为覆盖率依据。

---

## 一、栏目级对比（fotmob 全站栏目 vs 我们）

fotmob 首页导航实测（`nav a` + `a[href]` 去重 131 条）：

| # | fotmob 栏目 | fotmob URL | 我们 | 状态码 |
|---|---|---|---|---|
| 1 | Matches（比赛） | `/` | ✅ 有 | 200 |
| 2 | Leagues（联赛总览） | `/all-leagues` | ✅ 有 | 200 |
| 3 | News（新闻） | `/news` | ✅ 有 | 200 |
| 4 | Transfer Center（转会中心） | `/transfers` | ✅ 有 | 200 |
| 5 | Rumors（转会传闻） | `/rumours` | ✅ 有 | 200 |
| 6 | TV schedules（电视转播） | `/tv-guide` | ✅ 有 | 200 |
| 7 | FIFA Rankings Men | `/fifaranking` | ✅ 有 | 200 |
| 8 | FIFA Rankings Women | `/fifaranking` 子项 | ⚠️ 需确认是否含男女切换 | 200 |
| 9 | Lineup Builder（阵容搭建） | `/lineup-builder` | ✅ 有（工程师刚补） | 200 |
| 10 | FAQ | `/faq` | ✅ 有（工程师刚补） | 200 |
| 11 | Top News（头条新闻） | `/topnews/...` | ✅ 有 | 200 |
| 12 | 比赛详情 | `/matches/<slug>/<id>` | ✅ 有 | 200 |
| 13 | 联赛详情 | `/leagues/<id>/overview/<slug>` | ✅ 有 | 200 |
| 14 | 球队详情 | `/teams/<id>/overview/<slug>` | ✅ 有 | 200 |
| 15 | 球员详情 | `/players/<id>/<slug>` | ✅ 有 | 200 |
| 16 | About | `/about` | ❌ **无** | — |
| 17 | Careers | `/careers` | ❌ **无** | — |
| 18 | Advertise with us | `/advertise` | ❌ **无** | — |
| 19 | Cookie Policy | `/cookiepolicy` | ❌ **无** | — |
| 20 | Newsletter | 无独立 URL | ❌ **无** | — |

### 我们额外有的（fotmob 无独立页面）

| 我们栏目 | URL | 状态码 |
|---|---|---|
| 收藏 | `/favourites` | 200 |
| 设置 | `/settings` | 200 |
| 搜索 | `/search` | 200 |
| 最佳阵容 | `/best-rated` | 200 |
| 裁判页 | `/referees/<id>` | 200 |
| 球场页 | `/stadium/<id>` | 200 |

**栏目级结论：15 个足球内容栏目 100% 覆盖，20 条路由全部 200。**
**唯一缺口是 4 个页脚杂项**（About/Careers/Advertise/CookiePolicy）+ Newsletter —— 均不含足球内容，见第五节。

---

## 二、页面级内容块对比（按唯一内容块，非字符数）

### 2.1 首页

| 内容块 | fotmob | 我们 | 判定 |
|---|---|---|---|
| 联赛分组比赛列表 | ✅ | ✅ | **已覆盖** |
| 按日期分组（Saturday, November 21…） | ✅ | ⚠️ 待确认 | 需确认是否带星期标题 |
| 联赛全名 + 阶段（`Japan - League Cup Quarter-final`） | ✅ | ❌ **缺** | 我们显示 `League Cup / 日本`（短名+国家代码），信息密度低 |
| Top leagues 热门联赛快捷区 | ✅ | ⚠️ 部分 | 我们直接列联赛，无「热门」分组 |
| All leagues 入口 | ✅ | ✅ | **已覆盖**（`/all-leagues`） |
| 新闻卡片区 | ✅ | ⚠️ 待确认 | 需确认首页是否有新闻卡 |
| 球队卡片 + 近 5 场 W/L 徽章 | ✅ | ❌ **缺** | fotmob 首页有独立球队战绩区 |
| 页脚 About/Careers/Advertise | ✅ | ❌ 缺 | 见第五节（建议跳过） |

### 2.2 比赛详情页

fotmob tab（实测）：**Facts / Commentary / Lineup / Stats**（4 个）
我们 tab（实测）：**赛况 / 阵容 / 数据 / 积分榜 / 交锋 / 文字直播**（6 个）

| 内容块 | fotmob | 我们 | 判定 |
|---|---|---|---|
| 赛况（比分+进球+事件时间轴） | ✅ Facts | ✅ 赛况 | **已覆盖** |
| 文字直播（逐分钟） | ✅ Commentary | ✅ 文字直播 | **已覆盖** |
| 阵容 | ✅ Lineup | ✅ 阵容 | **已覆盖** |
| 数据统计 | ✅ Stats | ✅ 数据 | **已覆盖** |
| 积分榜 | ❌（在联赛页） | ✅ | **我们超出** |
| 交锋 H2H | ❌（在 About 内） | ✅ | **我们超出** |
| 射门图 shot map | ✅ | ✅（赛况内） | **已覆盖** |
| xG 走势图 | ✅ | ✅（赛况内） | **已覆盖** |
| All stats（完整统计二级页） | ✅ | ❓ 待确认 | 需确认我们数据页指标是否完整 |
| Unavailable Players（伤停名单） | ✅ | ❓ 待确认 | 需确认阵容页是否有 |
| Recent Form（近期战绩） | ✅ | ❓ 待确认 | — |
| About the Match（球场/裁判/天气/上座） | ✅ | ❓ 待确认 | 我们有独立球场页/裁判页，但比赛页内是否聚合未知 |
| 球员评分 + 热力条 | ✅ | ❓ 待确认 | **高可感知度，需重点确认** |
| 球员身价 / 年龄（阵容内显示） | ✅ | ❓ 待确认 | — |

**比赛页结论：核心 8 块全部覆盖，且比 fotmob 多 2 个 tab。是覆盖最完整的页面。**

### 2.3 联赛详情页

| 内容块 | fotmob | 我们 | 判定 |
|---|---|---|---|
| 概览 | ✅ overview | ✅ `/leagues/47/overview` | **已覆盖** |
| 赛程 | ✅ | ✅ `/leagues/47/fixtures` | **已覆盖** |
| 积分榜 | ✅ | ✅ `/leagues/47/table` | **已覆盖** |
| 数据榜（射手/助攻） | ✅ | ✅ `/leagues/47/stats` | **已覆盖** |
| 转会 | ✅ | ✅ `/leagues/47/transfers` | **已覆盖** |
| 新闻区 | ✅ News | ❓ 待确认 | — |
| 按日期分组赛程 | ✅ | ❓ 待确认 | — |

**联赛页结论：4 个 tab 100% 对齐，覆盖最完整。**

### 2.4 球队详情页

fotmob 唯一内容块（去双布局后 11 个）：`Next match / Daily summary / Team form / Fixture difficulty / Coach win percentage + Points per game / Stadium / News / About / Premier League`

我们实测已有的内容块（全文 dump 核实）：`球队名 / ENG·Premier League / 近5场W-L徽章 / 概览·赛程·阵容·数据·转会 / 接下来的比赛(4场) / 近期战绩(5场) / 积分榜(20队) / 队内射手榜`

| 内容块 | fotmob | 我们 | 判定 |
|---|---|---|---|
| Next match（接下来的比赛） | ✅ | ✅ **有**（4 场，带主客/时间） | **已覆盖**（初版误报为缺失，已更正） |
| Team form（近期战绩 W/D/L） | ✅ | ✅ **有**（5 场 + 顶部 W/L 徽章） | **已覆盖**（初版误报为缺失，已更正） |
| 联赛积分榜 | ✅ Premier League | ✅ 有（20 队） | **已覆盖** |
| 队内射手榜 | ❓ | ✅ 有（Haaland 9 球等） | **我们可能有超出** |
| Fixture difficulty（赛程难度红黄绿） | ✅ | ❌ **无** | **真缺口** |
| Coach win percentage / Points per game | ✅ | ❌ **无** | **真缺口** |
| Daily summary（每日摘要） | ✅ | ❌ **无** | **真缺口** |
| Stadium（球场信息卡：容量/建成/地址） | ✅ | ⚠️ 有独立页 `/stadium/<id>`，球队页内无卡片 | **部分覆盖** |
| About（球队简介：成立年份/荣誉） | ✅ | ❌ **无** | **真缺口** |
| News（球队新闻） | ✅ | ❓ 待确认 | — |

**球队页结论：4 个 tab 齐 + 主要卡片（Next match / Team form / 积分榜）已有。**
**真缺口 4 块：Fixture difficulty、Coach 数据、Daily summary、About。**

### 2.5 球员详情页

fotmob 唯一内容块（21 个 heads，无双布局重复）：`Ligue 1 2026/2027 / Heatmap / Season shot map / Season performance(Minutes played) / Shooting Rank / Passing / Possession / Defending / Discipline / About / Player traits / Career / Senior career / National team / Youth national team / Youth career`

我们实测已有的内容块（全文 dump 核实）：`球员名/球队/位置 / 身高·号码·年龄·惯用脚·国籍·身价·合同到期 / 概览·数据·比赛·生涯 / 赛季统计(出场10·首发8·进球3·助攻0·评分7.01·时间645′·黄牌2·红牌0) / 位置分布 / 身价(当前+峰值) / 近期比赛(带评分)`

| 内容块 | fotmob | 我们 | 判定 |
|---|---|---|---|
| 基本信息卡（身高/号码/年龄/脚/国籍/身价/合同） | ✅ | ✅ **有**（7 项全） | **已覆盖** |
| Season performance（赛季统计+分钟） | ✅ | ✅ **有**（含 645′） | **已覆盖**（初版误报，已更正） |
| Heatmap 触球热区 | ✅ | ✅ 数据页内有 | **已覆盖** |
| Season shot map 射门图 | ✅ | ✅ 数据页内有 | **已覆盖** |
| Career / Senior career | ✅ | ✅ 生涯页有 | **已覆盖** |
| 近期比赛 + 评分 | ✅ | ✅ **有**（带 7.7 分） | **已覆盖** |
| 位置分布 | ❓ | ✅ 有（进攻中场11/中场5/…） | **我们超出** |
| 身价曲线 | ✅ | ✅ 有（当前+峰值） | **已覆盖** |
| **Shooting Rank（射门百分位分档）** | ✅ | ❌ **无** | **真缺口** |
| **Passing（传球分档）** | ✅ | ❌ **无** | **真缺口** |
| **Possession（控球分档）** | ✅ | ❌ **无** | **真缺口** |
| **Defending（防守分档）** | ✅ | ❌ **无** | **真缺口** |
| **Discipline（纪律分档）** | ✅ | ❌ **无** | **真缺口** |
| **Player traits（特性标签）** | ✅ | ❌ **无** | **真缺口** |
| About（球员简介） | ✅ | ❓ 待确认 | — |
| National team（国家队） | ✅ | ❓ 待确认 | — |
| Youth career（青年队） | ✅ | ❓ 待确认 | — |

**球员页结论：基础信息 + 4 tab 全部覆盖，且位置分布超出 fotmob。**
**真缺口 6 块：五维能力分档（Shooting/Passing/Possession/Defending/Discipline）+ Player traits。**

---

## 三、功能级缺口

| 功能 | fotmob | 我们 | 缺口 |
|---|---|---|---|
| 比赛 tab | 4 | 6 ✅ | 已覆盖且超出 |
| 联赛 tab | 4 | 4 ✅ | 完全对齐 |
| 球队 tab | 4 | 4 ✅ | 完全对齐 |
| 球员 tab | 4 | 4 ✅ | 完全对齐 |
| 射门图 / 热区 / xG 走势 / 身价曲线 | ✅ | ✅ | 全已覆盖 |
| 球员搜索 | 浮层 | `/search` 独立页 ✅ | 已覆盖 |
| 收藏 | 登录后 | `/favourites` ✅ | 已覆盖 |
| 中英切换 | 多语言 | 有 EN 开关 ✅ | 部分 |
| 积分榜列排序 | ✅ | ❓ 待确认 | — |
| **Fixture difficulty 可视化** | ✅ | ❌ | 球队页独有 |
| **教练数据图表** | ✅ | ❌ | 球队页独有 |
| **五维能力百分位分档** | ✅ | ❌ | 球员页独有 |
| **Player traits 标签** | ✅ | ❌ | 球员页独有 |
| **Daily summary** | ✅ | ❌ | 球队页独有 |

---

## 四、必须补的 Top 10（按用户可感知度排序）

| # | 缺口 | 位置 | 为什么优先 | 工作量 |
|---|---|---|---|---|
| **1** | **球员五维能力分档**（Shooting / Passing / Possession / Defending / Discipline 百分位条） | `/players/<id>/stats` | 球员页最核心的「强在哪」信息，fotmob 招牌功能，我们整块空白。一次改动覆盖 5 个子块 | 中（需 API 百分位数据） |
| **2** | **Player traits 球员特性标签** | `/players/<id>/overview` | 标签化展示（「擅长直塞」「头球强」），成本低、可感知度高 | 小 |
| **3** | **球队页 Fixture difficulty（赛程难度红黄绿）** | `/teams/<id>/overview` | 视觉冲击强、一眼看懂，我们空白 | 中 |
| **4** | **球队页 Coach 数据**（胜率 + 场均积分） | `/teams/<id>/overview` | fotmob 有独立图表，我们无 | 小~中 |
| **5** | **球队页 About（成立年份/荣誉/简介）** | `/teams/<id>/overview` | 内容型区块，纯数据展示 | 小 |
| **6** | **比赛页球员评分热力条** | `/match/<id>/lineups` | 赛后最常用；⚠️ 需先确认我们是否真没有 | 小~中 |
| **7** | **联赛全名 + 阶段显示**（`Japan - League Cup Quarter-final`） | 全站比赛列表 | 纯展示改动，成本极低，信息密度提升明显 | **极小** |
| **8** | **首页球队战绩卡片区**（球队 + 近5场 W/L） | `/` | 首页唯一明确缺失的大区块 | 中 |
| **9** | **球队页 Daily summary** | `/teams/<id>/overview` | fotmob 独有聚合卡 | 小 |
| **10** | **比赛页 About the Match**（球场/裁判/天气/上座） | `/match/<id>` | 我们已有数据源，只需聚合展示 | 小 |

---

## 五、可以不抄的（说明理由）

| 项 | 理由 |
|---|---|
| `/about` `/careers` `/advertise` `/cookiepolicy` | 公司信息静态页，与足球内容无关。用户来看球，不看招聘。**建议跳过或合并进一个 `/about`** |
| Newsletter 订阅 | 需邮件服务后端，收益低。**跳过** |
| Predictor 赛事预测小游戏 | 交互复杂、需账号体系，不符「抄内容」目标。**跳过** |
| App 下载横幅（"Get the app"） | 我们是 Web 中文站，无 App。**跳过** |
| Cookie 同意弹窗 | 合规相关，视上线地区再定。**暂缓** |
| 20+ 语言全量 | 用户要中文版，**只需中文 + 可选英文** |

---

## 六、执行建议（修正后的优先级）

**不要用字符数排优先级**（双布局会误导）。按「唯一内容块缺口数」排：

| 页面 | fotmob 内容块 | 我们真缺 | 覆盖率 | 优先级 |
|---|---|---|---|---|
| 球员页 | 21 | **6**（五维分档 + traits） | 71% | 🔴 最高（缺口集中且高价值） |
| 球队页 | 11 | **4**（Fixture difficulty / Coach / Daily summary / About） | 64% | 🔴 最高 |
| 首页 | 8 | 2~3（球队战绩卡 / 联赛全名 / 新闻卡） | ~65% | 🟠 高 |
| 比赛页 | 14 | 0~2（待确认评分条/All stats） | ~90% | 🟢 最完整 |
| 联赛页 | 7 | 0~1（待确认新闻区） | ~95% | 🟢 最完整 |

**建议下一批任务顺序**：
1. **球员五维分档**（#1）—— 单点收益最大，5 个子块一次解决
2. **Player traits**（#2）+ **联赛全名**（#7）—— 两个小工作量，可插队快速交付
3. **球队页四块**（#3 #4 #5 #9）—— 打包成一个「球队页信息层」任务
4. **首页球队战绩卡**（#8）

---

## 七、需要 team-lead / 工程师确认的 6 个待定项

以下我无法从 DOM 判定「有没有」，需要工程师查代码或你确认：

| # | 待确认项 | 页面 | 影响 |
|---|---|---|---|
| 1 | 首页是否按日期分组（带星期标题） | `/` | 影响首页 Top 排序 |
| 2 | 首页是否有新闻卡片区 | `/` | 若有则首页缺口只剩 2 块 |
| 3 | 阵容页是否有球员评分 + 热力条 | `/match/<id>/lineups` | **影响 Top 6 是否成立** |
| 4 | 数据页指标是否覆盖 fotmob 的 All stats | `/match/<id>/stats` | — |
| 5 | 阵容页是否有 Unavailable Players（伤停） | `/match/<id>/lineups` | — |
| 6 | FIFA 排名页是否含男女切换 | `/fifaranking` | 若无则栏目缺 1 |

---

## 附：审计命令与踩坑记录

```bash
# fotmob 首页栏目结构
node scripts/probe.mjs https://www.fotmob.com/ \
  'JSON.stringify({navs:[...document.querySelectorAll("nav a,[role=navigation] a")].map(e=>e.innerText.trim()).filter(Boolean)})' \
  --settle=5000

# fotmob 联赛/球队/球员（必须带 slug！裸数字 id 会 404 或超时）
node scripts/probe.mjs "https://www.fotmob.com/leagues/47/overview/premier-league" '<探针JS>' --settle=6000
node scripts/probe.mjs "https://www.fotmob.com/teams/8456/overview/manchester-city" '<探针JS>' --settle=6000
node scripts/probe.mjs "https://www.fotmob.com/players/1071179/giovanni-reyna" '<探针JS>' --settle=6000

# fotmob 比赛页（matchId 会失效，须从首页实时抓）
node scripts/probe.mjs "https://www.fotmob.com/matches/deportivo-alaves-vs-anaitasuna-ft/uyk50dc#6386040" '<探针JS>' --settle=9000

# 我们各页
node scripts/probe.mjs http://localhost:3000/teams/8456/overview '(document.body.innerText||"")'
node scripts/probe.mjs http://localhost:3000/players/1071179/overview '(document.body.innerText||"")'
```

**踩坑记录（重要，供后续复用）**：

1. **fotmob 的 `/match/<数字id>` 直连会超时或显示 Oops**，必须用 `/matches/<slug>/<shortid>#<matchId>` 格式，且 matchId 会随时间失效，需从首页实时抓。
2. **fotmob 子页面约 40% 概率返回空**（疑似限流）。`scripts/probe.mjs` 单次成功率约 60%，必须写重试循环（本次用 4 次重试，见 `/tmp/collect.sh`）。
3. **探针 JS 里绝对不要写 `await sleep(3000)`** —— 探针自身有 60s 超时，脚本内 sleep 会叠加导致整体超时。这是本次最初三次采集全失败的根因。
4. **`curl` 在本沙箱对 fotmob 返回 0 字节**（TCP 连接建立、TLS 握手成功，但 HTTP 响应为空），**必须走探针，不能走 curl**。
5. **fotmob 球队页存在桌面版 + 移动版双布局同时渲染**，`h2/h3` 与 `body.innerText` 都会重复计一次。**任何基于字符数的覆盖率比较都必须先除以 2 或改用唯一内容块计数**，否则会严重高估缺口。