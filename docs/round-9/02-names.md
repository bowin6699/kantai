# 联赛 / 国家 / 球队中文化（问题 2、5）

## 结论

- 新增 `lib/zhCountries.ts`：FIFA 211 个成员**全部**有中文名，另加 36 条常见别名（Turkiye/Turkey、Korea Republic/South Korea、IR Iran、Côte d'Ivoire/Ivory Coast、Congo DR/DR Congo、USA/United States、China PR、UAE、Bosnia and Herzegovina/Bosnia-Herzegovina、North Macedonia、Czechia、Cape Verde、Curacao、St. Kitts 系列、Macao/Macau、Hong Kong、Chinese Taipei、Timor-Leste 等）。
- `lib/zhNames.ts` 的 `TEAM` 从 131 条扩到 **780 条**（+649），`LEAGUE` 从 99 条扩到 **348 条**（+249），另加 74 个国家码的 **302 条**同名赛事消歧覆盖。
- 比赛页、FIFA 排名、all-leagues 的名字渲染全部接上；`/fifaranking` 可见文本里国家名 **0 英文**（211/211 译出）。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `lib/zhCountries.ts`（新建，433 行） | `COUNTRY` 247 条（FIFA 211 + 别名）、`CCODE` 101 个三字码、`COUNTRIES_ZH` 220 条中文→英文反查、`COUNTRY_CI` 大小写不敏感索引；导出 `zhCountry`、`zhCcode`、`ZH_COUNTRY_COUNT`、`COUNTRIES_ZH` |
| `lib/zhNames.ts`（2099 行） | TEAM 780 / LEAGUE 348 / `LEAGUE_BY_COUNTRY` 302（74 国）/ `STAGE` 29 / `ADJ` 62；`zhLeague` 增加可选第三参 `ccode`；新增 `zhRound`；`zhTeam` 增加女足、U 系列、二队规则并兜底 `zhCountry` |
| `app/fifaranking/page.tsx` | 列表国家名 `zhCountry(r.name)`（第 145 行） |
| `app/all-leagues/page.tsx` | 热门赛事/国家标题/联赛行都用 `zhLeague(..., l.ccode)` / `zhCountry`；搜索框同时匹配中文名（第 53-54 行） |
| `components/match/MatchHeaderCard.tsx` | 面包屑 `zhLeague(general.leagueName, lang, general.countryCode)`、轮次 `zhRound(...)`；队名本来就 `zhTeam` |
| `components/match/LeagueSection.tsx` | 删除本地 24 项 `CCODE_NAME`，改用 `zhCcode`；联赛名 `zhLeague(leagueName, lang, league.ccode)` |
| `components/match/H2HPanel.tsx` | 历史交锋队名 `zhTeam`、联赛名 `zhLeague`、小积分榜球队 `zhTeam` |
| `components/match/AboutMatch.tsx` | 轮次 `zhRound(round)`（`Grp. A`→`A组`、`Round of 16`→`16强`、纯数字→`第 N 轮`） |

未改（按边界）：`app/tv-guide/page.tsx`（主 Agent 已重写，已使用 `zhLeague`/`zhTeam`，本次只享受词典扩容）、`app/leagues/[id]`、`components/league/*`。

## 数据来源

- `/api/fm/data/fifarankings/ranking?gender=men&periodId=20261007`：211 行国家名，逐条人工定名。
- `/api/fm/data/allLeagues`：94 个国家、430 项赛事，逐条过 `zhLeague`，为 0 残留反复补词。
- `/api/fm/data/matches?date=20261112`：当日 38 项赛事名、128 个队名。
- `/api/fm/data/leagues?id=47/53/54/87/44/55`：168 行积分榜球队名。
- 五大联赛及常见次级别联赛、国家队常用译名以人工词典为准；不做机器音译，查不到保留原名（品牌/原生名除外）。

## `zhLeague` 规则（精确词典优先，未命中才走规则）

1. `ccode` 国家覆盖（精确 → 小写）：同名赛事消歧。`Premier League` 在 ENG=英超、在 ARM=亚美尼亚超级联赛；`Championship`/`League One/Two`/`Super Cup`/`Cup`/`1. Division` 等同理。
2. 全局 `LEAGUE`（精确 → 忽略大小写）。
3. 独立阶段词：`Round of 32`→32强、`Round of 16`/`8th Finals`→16强、`Quarter-finals`→1/4决赛、`Semi-finals`→半决赛、`Final`→决赛、`1st–5th Round`→第 N 轮、`Apertura`→开幕季、`Clausura`→闭幕季、`Group Stage`→小组赛、`Regular Season`→常规赛。
4. `X - Stage` 拆两段递归（`Liga de Expansión MX - Apertura - Semi-finals`→墨西哥扩展联赛 - 开幕季 - 半决赛）。
5. `Grp. A`→`A组`；`Qualification/Qualifiers`→预选赛；`Play-In`→附加赛；`Relegation`→保级附加赛；`Playoff(s)`→附加赛；`Promotion Playoff`→升级附加赛（先于 playoff，避免“附加赛附加赛”）；`Promotion/Relegation`→升降级附加赛。
6. 青年/女足：`Premier League U18`→英超U18；`WSL`→女足英超；`X (Women)`/`Frauen`/`Féminine`/`Kvinner`→`X女足`（`X Cup`→`女足X杯`）。
7. 后缀表：`X Super Cup`→X超级杯、`X Supercopa/Supercupa`→超级杯、`X Super League`→超级联赛、`X Championship`→锦标赛、`X Cup`→杯、`X League`→联赛、`X Division`→联赛；基名再走 `ADJ` 国家形容词（`Austrian`→奥地利）→ `zhCountry` → 递归。
8. 深度上限 4，仍未命中返回原名。

`zhTeam`：女足 `(W)`、青年 `U23`、二队 `II`/`B` 后缀；精确/忽略大小写；`and`↔`&` 回查；最后 `zhCountry` 兜底（所以 211 个国家队不必在 TEAM 重复）。

## 验证（2026-11-12，dev :3000）

统计方式：curl 抓 HTML → 去 `<script>`/`<style>`/标签 → 取 `[A-Za-z][A-Za-z'.\-]{2,}` 词；客户端渲染页用 `scripts/probe.mjs` 展开后取 `innerText`。白名单：`FIFA`、`OneFootball`。

| 页面 | 拉丁 token | 明细 | 判定 |
| --- | --- | --- | --- |
| `/fifaranking` | **5** | FIFA×3、OneFootball×2 | 国家名 0 英文（211/211 译出） |
| `/match/5181796`（Turkiye vs Belgium） | **12** | OneFootball×2、FIFA、球场 `ISONEM Park Gürsel Aksel Stadyumu · İzmir`、裁判 `Sandro Schärer` | 联赛名「欧国联A级 1组 · 第 5 轮」，土耳其/比利时 |
| `/all-leagues`（94 国全部展开） | **7** | Baller×3、USL×3、NISA | 均为品牌/缩写 |
| `/tv-guide` | **3** | OneFootball×2、FIFA | 0 英文名 |
| `/leagues/47/overview` | **4** | OneFootball×2、FIFA、`ENG` | `ENG · 赛季已结束` 的 ccode 属 `app/leagues/[id]`（越界，见下） |
| `/leagues/53/overview` | **9** | OneFootball×2、FIFA、`FRA`、qualification×2、Champions League、Relegation | 后三者来自 `components/league/LeagueTable.tsx` 图例回退（越界） |
| `/`（首页） | **4** | OneFootball×3、FIFA | — |
| `/matches?date=20261112` | **3** | OneFootball×2、FIFA | — |

数据层抽查（`transpileModule` 直接加载词典跑）：

- FIFA 排名 211 行：`zhCountry(n) === n` 的 **0** 行。
- `allLeagues` 94 国：ccode 未译 **0**、国家名未译 **0**、430 项赛事 raw **0**（品牌除外）。
- 168 行积分榜球队：TEAM 未命中 **0**。
- 当日 128 个比赛队名：未命中 **0**；38 项赛事名全中文。

> 说明：`/fifaranking` 的**原始 HTML** 里仍有约 239 个英文国家词，那是 Next.js RSC 序列化数据（`<script>` 内的 JSON），不是可见文本；页面可见列表是 100% 中文。

## 已知遗漏 / 越界项

1. `app/leagues/[id]/[[...tab]]/page.tsx` 头部仍原样输出三字码（`ENG ·`、`FRA ·`），属其他 Agent 边界；改为 `zhCcode(d.ccode, lang)` 即可。
2. `components/league/LeagueTable.tsx:61` 的 `legendText = (l) => LEGEND_LABEL[l.tKey] ?? l.title` 缺两个 tKey：`clqual`（欧冠资格赛）、`relegationqual`（降级附加赛），所以 Ligue 1 图例露英文；属其他 Agent 边界，补两行即可。
3. 品牌与原生缩写保留拉丁：`Baller`、`USL`、`NISA`、`OFI`、`AIK`、`LNZ`、`IMT`、`CD FAS`。
4. 比赛页评论区/新闻标题是英文内容（不是名字），不在本次范围。
5. `zhLeague` 在部分组件（H2H、AboutMatch）只传两参，没有 ccode，遇到 `Premier League` 这类同名赛事时按全局默认（英超）翻译。

## 校验

```
env -u NODE_OPTIONS npx tsc --noEmit          # 0 错
env -u NODE_OPTIONS npx eslint lib/zhNames.ts lib/zhCountries.ts app/fifaranking/page.tsx \
  app/all-leagues/page.tsx components/match/*.tsx   # 0 error（8 个既有 img warning）
```