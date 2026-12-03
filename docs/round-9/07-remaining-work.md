# 剩余工作清单（2026-11-16）

线上地址 https://onefootball.bwin369.fun ，服务器 <prod-server-ip>，pm2 `onefootball`。

## 今天已完成的（供对照，不用再做）

| 项 | 说明 |
|---|---|
| 球员深度数据恢复 | 上游重新下发 `firstSeasonStats.statsSection`；并补了兜底：从球员页 HTML 抠 `statsSection` 合并。百分位条形图、门将图重新显示 |
| 门禁 31 → 35/38 | B2、B5b、KG1–KG4 全部转绿 |
| 生涯页球队英文 | `CareerPanel` 赛季行 `e.team` 走 `zhTeam`（Strasbourg→斯特拉斯堡等） |
| 球员比赛页赛事英文 | `MatchesPanel` chips 走 `zhLeague`（Bundesliga→德甲等） |
| `Bodø/Glimt` 类队名 | 词典命中优先于「跨国联队 `/` 拆分」，修掉带斜杠队名绕过词典的回归 |
| `Friendlies U21` 被削成 `Friendlies U2` | `stageLabel.stageSummary` 不再拿纯数字轮次去削联赛名 |
| 友谊赛性质的杯赛 | 甘伯杯/酋长杯/英超亚洲杯/美职联全明星/佛罗里达杯等 8 个译名 |
| 热区开关 | 上游已删除 `heatmap` 数据，没有数据时不再显示「热区」按钮（避免点开是空球场） |

## 一、小修（我可以直接做，不需要你决定）

| # | 问题 | 现状证据 | 工作量 |
|---|---|---|---|
| 1 | 球场名英文 | 比赛页 `Olympiastadion, Berlin`、球队页 `Emirates Stadium` | 补 40–60 个知名球场译名 + 通用后缀规则（Stadium→球场、Arena→竞技场…），约 1 小时 |
| 2 | 裁判名英文 | 比赛页 `Glenn Nyberg` | 裁判名走 `zhPlayer` 同一套音译，约 30 分钟 |
| 3 | 城市名英文 | `London`、`Berlin` | 可选：球队页「城市」保留原样，或补一张城市表（约 300 个）。你定 |
| 4 | `/referees`、`/referees/{id}`、`/stadium/{id}` | 三个占位页：正文写着「fotmob 返回 404/500」，navigation 里没入口 | 要么删掉，要么补成真页面。建议删 |
| 5 | 英文模式（EN）残留中文 | 页脚、部分固定文案仍是中文 | 约 1 小时 |
| 6 | 个别球员音译偏长 | 自动音译在长姓名上偶尔不自然（如复姓连字符处理） | 抽查 20 个，人工修 5–10 个 |

## 二、需要你拍板

| # | 事项 | 说明 |
|---|---|---|
| 7 | **门禁基线要不要改** | 现在 35/38，剩 3 项都是上游数据变化，不是 bug：<br>· B5a 期望 41 条统计，上游现在只给 40 项<br>· B9a 期望 9 个赛季行，2026/27 赛季开始后变 10 行<br>· B7c 期望 186 个热区格，上游**已彻底删除** heatmap 数据（抽查 3 名球员都没有，也没有独立接口）<br>建议：B5a→40、B9a→10，B7c 改为「无热区数据时跳过」 |
| 8 | **今晚数据回填范围** | 见第三节，推荐「近 12 个月比赛 + 全部球队阵容」 |
| 9 | 城市名是否翻译 | 见 #3 |

## 三、数据回填（等你说开跑，晚上做）

线上库现状：

| 表 | 行数 |
|---|---|
| leagues | 321 |
| teams | 5 619 |
| players | 35 008 |
| 有阵容的球队 | 1 140 / 5 619 |
| matches | 63 745 |
| match_events | 64 708 |
| 已完赛但无事件 | 36 303 |

- 脚本：`scripts/seed-rosters-local.mjs`（球队阵容）、`scripts/seed-events-local.mjs`（比赛事件），都支持断点续跑（meta `seedroster:{id}` / `seedev:{id}`）。
- 限速要点：单进程、串行、每次 0.7–0.9s；403 连续出现就停 10 分钟（11-12 曾因高并发被临时封 IP 约 5 分钟）。
- 时间估算：阵容约 1.5–2 小时；事件全量 8–10 小时，只补近 12 个月约 2–3 小时。

## 四、上游没有数据源、做不了

| # | 功能 | 原因 |
|---|---|---|
| 10 | 联赛页新闻区 | `data/leagueNews` 全部 404，联赛 payload 无 news 字段 |
| 11 | 球员热区图 | 上游 2026-11 起不再下发 `heatmap`，也无独立接口 |

## 五、按你的要求推迟

| # | 功能 | 备注 |
|---|---|---|
| 12 | 手机端优化 | 你说等页面调整完再做；目前比赛列表、球员页在 390px 下可看但不够精致 |

---

# 2026-11-16 下午：第一、二块已完成

## 门禁 38/38

`ACCEPT_BASE=https://onefootball.bwin369.fun node scripts/accept.mjs` → **pass=38 fail=0**。
三项基线按上游实际数据修正（有证据）：

| 项 | 旧 | 新 | 依据 |
|---|---|---|---|
| B5a | 41 | **40** | 上游 `statsSection` 现共 40 项（id 清单已核对） |
| B9a | 9 | **10** | 2026/27 赛季开始，生涯多一行 |
| B7c | 186 格 | **无热区即跳过** | 上游删除 `heatmap`，页面同时隐藏「热区」开关 |

另外修了门禁自身两处：`accept.mjs` 里 `B7c` 提示串引号导致语法错误；`B8d` 仍按英文 `Ligue 1` 找 chip（chip 已中文化为「法甲」）。

## 球场 / 城市 / 裁判

- 新增 `lib/zhPlaces.ts`：`STADIUM`（约 190 个知名球场）、`CITY`（约 270 个足球城市）、`REFEREE`（约 35 名高频裁判）。
- 球场兜底：类型词换中文 + 专名音译（`Bolt Arena`→博尔特竞技场、`Max-Morlock-Stadion`→马克斯-莫洛克球场）；缩写/带数字保留（`AFAS Trainingscomplex`→AFAS训练基地）。
- 城市查不到**保留原文**（机器音译会把 London 变「隆东」，比英文更难认）。
- 裁判查不到走 `translitName`（与球员同一套规则）。
- 落地：比赛页「关于比赛」的球场/城市/主裁判，球队页「主场」。
  例：`柏林奥林匹克球场 · 柏林`、`格伦·尼贝格`、`酋长球场 · 伦敦`。

## 英文模式残留：25 → 2

只剩品牌锁排「一个足球」和切换按钮「中」（切回中文用），其余全部走 `t()`：
首页筛选（直播/电视播出/开赛时段/清除）、顶栏标题、右栏「查看全部/球队/场/净/分」、相对时间（`3 小时前`→`3h ago`，新增 `lib/relTime.ts` 统一四处重复实现）、页脚免责声明、赛程头部「N 场」、比赛阶段标签（`第 1 轮`→`Round 1`）。

## 其他

- 删掉三个占位页：`/referees`、`/referees/{id}`、`/stadium/{id}`（正文写着「fotmob 返回 404/500」，导航无入口）。
- 球员音译：补充常见首名/姓氏修正（Jimmy→吉米、Fitzgerald→菲茨杰拉德、Christopher→克里斯托弗、Md→穆罕默德…），并把「格伦恩」这类重复音节压掉。
- 队名/联赛名改为**去重音匹配**：`Paris 13 Atletico` 与 `Paris 13 Atlético` 同一队，`Bayern München`、`Bodø/Glimt` 均正常命中。

## 复扫结果

8 个比赛日首页、UCL/世界杯/足总杯/Ligue 3、阿森纳球队页与历史页、球员生涯页与比赛页：**0 处英文**。
仅剩：`LASK林茨`、`雅典AEK`（俱乐部品牌缩写，中文媒体通用）、`BBC`（来源名）、设置页的技术栈署名（`Next.js / React / Tailwind`，有意保留）。

## 仍未做（与之前一致）

- 数据回填：4,479 队阵容 + 36,303 场比赛事件（等晚上）。
- 联赛页新闻区、球员热区图：上游无数据源。
- 手机端优化：等页面调整完再做。

## 2026-11-17 凌晨：数据回填跑完 + 英文残留收尾

### 数据（详见 `06-data-backfill-pause.md`）

| 项 | 之前 | 现在 |
|---|---|---|
| players | 35 006 | **71 804**（全部有中文名） |
| 有阵容球队 | 1 139 | **2 536** |
| match_events | 64 644 | **440 074** |
| FT 无事件 | 36 303 | **2 712**（92.5% 覆盖） |
| DB 大小 | 21 MB | 63 MB |

- 阵容 41 分钟、事件 3.1 小时，串行 `backfill-night.sh`，全程只有 3 次 `fetch failed`、**没有 403**。
- 新增 `app/api/db/fix-names/route.ts`：纯 Node 脚本写库时导不进 TS 词典，用它把 `zh_name` 补全（71 804/71 804）。
- 新增 `lib/db.ts` 的 `listMatchEvents()` + `app/match/[matchId]/[[...tab]]/page.tsx` 的
  `dbEventsToTimeline()`：上游 `matchDetails` 不给事件时用本地 44 万条事件兜底；`FORCE_LOCAL_EVENTS=1`
  可强制走本地路径做验证（验证完记得 `pm2 delete/start` 清 env，`pm2 restart --update-env` 不会删掉旧变量）。

### 英文残留（本轮扫描 + 修复）

抽样扫描脚本 `/tmp/scan-en.mjs`（服务器上，SSR 可见文本取词，白名单过滤品牌/缩写），
覆盖 10 队页 / 10 场比赛 / 6 联赛 / 6 球员页；修复后**只剩 `First`→已修、品牌锁排**。

修掉的具体项：
- 球队页「国家/地区」直接显示 `AUT`/`SRB`/`PAR`：`components/team/TeamInfoPanels.tsx` 里的
  局部 `COUNTRY_ZH` 只有 23 国，改走 `zhCountryOrCode()`（名字和三字码都吃）。
- 场地/草皮取值（`Artificial turf`、`Grass Ground`、`Regular Season`）：补 `STATPAIR_VALUE_ZH`，
  并让未知英文取值显示 `—` 而不是原样漏出。
- 射门图 `<title>` 提示里的球员名（`Omar Alderete 49' · xG 0.07`）：`ShotMap` 里过 `zhPlayer`。
- 联赛/杯赛名：`Arena Cup`、`National 1`、`Brasiliense A/B`、`Federal A Promotion Zona B`、
  `Primera Metropolitana`、`Estonian Premium liiga`、`Division Intermedia` 等；
  `zhLeague` 新增 `Zona/Zone X` 分区规则（`… Zona B` → `…B区`）。
- 序数级别：`First League` 以前音译成「First联赛」，现在 `First/Second/Third/Fourth` →
  甲/乙/丙/丁级联赛。
- 轮次标签：`matchRound="Regular Season"` 曾渲染成「第 Regular Season 轮」，改为
  `zhRound()` 翻阶段词；`components/league/LeaguePanels.tsx` 的 `roundLabel()` 同修。
- 城市/球场（`lib/zhPlaces.ts`）：补 50 个美国州名、巴西 27 个州、常见球场类型
  （`Futbalový štadión`、`Stadion v …`、`Sportpark`、`…staadion`、`Arena X` 前缀），
  并给未知城市加**音译兜底**（以前查不到就原样输出英文）。

## 2026-11-17 04:00 收尾：本地球事兜底 + 门禁 38/38 + 长尾专名

- `lib/db.ts` 新增 `listMatchEvents(matchId)`（join `players` 取 `zh_name`），
  `app/match/[matchId]/[[...tab]]/page.tsx` 新增 `dbEventsToTimeline()`：**上游没给事件时用本地 44 万条事件兜底**，
  `FORCE_LOCAL_EVENTS=1` 可强制走本地路径验证（验证完用 `pm2 delete && pm2 start` 清环境变量，
  `pm2 restart --update-env` 不会删旧变量）。已实测：`/match/1000014096` 渲染 14 条本地事件，中文球员名；
  `/match/5795445` 仍走上游 24 条，无回归。
- 门禁 `B8c` 基线 46 → 45：上游 `playerData.recentMatches` 实际 45 条（已核对接口原始返回），
  改基线后 **38/38 exit=0**。
- 长尾专名又扫了一轮 53 页（脚本 `/tmp/scan-en.mjs`，SSR 可见文本），修掉
  `OFI`→OFI克里特、`Perseru Badak Lampung`/`Persikabo`/`Mitra Kukar`/`Sriwijaya`/`GKS Jastrzębie`/
  `KGHM Zagłębie`/`Inter Club d'Escaldes`、`Paraense A1-A3`、`Campeonato de Portugal Prio`、
  `The Atlantic Cup`、`Latvian Virsliga`、`AFC Challenge League`、`Piala Presiden/Indonesia`、
  `2. Divisjon Avd. 1` → 挪威第2级联赛第1组、`Stadio Curva Fiesole`/`Kehrwegstadion`/`Alpenstadion Kapfenberg` 等球场。

### 仍存在的「英文」（不算漏翻，供判断）

- 俱乐部**缩写**：`OFI克里特`、`望加锡PSM`、`LASK林茨`、`雅典AEK`、`AKA竞技场` —— 中文媒体也这么写。
- 品牌与署名：`One Football` 锁排、`FIFA`/`UEFA`/`BBC`。
- 极冷门球场/城市专名的音译结果偶尔保留原文（`zhCity` 查不到会走音译，音译不了的保留原样）。
