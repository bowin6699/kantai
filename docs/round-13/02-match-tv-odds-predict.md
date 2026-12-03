# 比赛页三件套：转播频道 / 赔率 / 赛前预测（2026-11-18）

用户在这一轮提了两件事（m08745）：

1. 「点开一场比赛的时候，最起码应该有一个地方显示有哪些电视台播放……后面有个 +5，就证明有五个台播放，但我不知道这五个台具体有哪些」；
2. 「每个模块有一个主力来源和两个备选来源」，以及之前讨论过的赔率、赛前预测。

本轮把 **转播频道、赔率、赛前预测** 三块一起上线了，由三个子代理并行开发、主代理接线与验证。

---

## 1. 转播频道（比赛页 + 首页 +N）

### 数据

`GET /api/fm/data/tvguide?country=<ISO alpha-2>` → `{ [YYYY-MM-DD]: { matches: [{ id, channels: [{ name }] }] }[] }`。

- 窗口只有**未来 7 天**；已结束的比赛上游本身不提供转播信息（实测八个地区全盘扫描都没有历史场次，`matchDetails` 里也没有 TV 字段）。
- 实测覆盖：中国大陆 72 场（最多 2 个频道）、英国 189 场（最多 7 个频道）。

### 实现

| 文件 | 作用 |
|---|---|
| `components/match/TvChannels.tsx`（新） | 比赛页频道条：按 `matchId` 从 tvguide 挑本场，`zhChannel()` 中文化后渲染胶囊；就地切换地区，写回 `localStorage["of:tv-region"]`（与首页「电视播出」、`/tv-guide` 共用） |
| `components/match/MatchHeaderCard.tsx` | 在比分/开球时间下方渲染 `<TvChannels matchId={general.matchId} />` |
| `components/match/MatchRow.tsx` | 首页行内 `+N` 胶囊可点开/键盘展开全部频道；清单渲染在 `<Link>` 之外，用 `role="button"` 的 span 拦截点击 |

细节：

- 按地区做 5 分钟 module 级缓存（美国盘一次约 240KB），比赛页之间跳转不重复下载；
- 加载中画骨架、空数据整块不渲染（不占位）；
- 用户手动切过地区后即使当前地区无频道也保留控制条，否则切到空地区就切不回来；
- App Router 复用实例切场次时识别过期数据，先画骨架而不是闪上一场的频道。

### 已知限制

只有未来 7 天有数据：历史比赛页不显示频道条（不是 bug，上游没有）。中国大陆盘最多 2 个频道，所以 `+N` 展开只有英国/美国等地区才看得到。

---

## 2. 赔率（ESPN 主源）

FotMob 的 `matchOdds` 现在返回 **204 空**、`data/odds` 404 —— 上游已不下发赔率。改用 ESPN（DraftKings）。

| 文件 | 作用 |
|---|---|
| `lib/sources/espnOdds.ts`（新） | 联赛 slug 解析 + scoreboard 拉取 + 场次匹配 + 赔率抽取，`revalidate: 300` |
| `lib/odds.ts`（新） | 美式→小数、隐含概率去水位归一、格式化 |
| `app/api/odds/route.ts`（新） | `GET /api/odds?matchId=` |
| `components/match/OddsPanel.tsx`（新） | 主胜/平局/客胜 + 隐含概率条 + 大小球 + 数据源 + 免责声明 |

ESPN 实际字段（与常见假设不同，代码对两种形状都做了兜底）：

```json
"odds"[0] = {
  "provider": { "name": "DraftKings" },
  "overUnder": 3.5,
  "drawOdds": { "moneyLine": 400 },
  "moneyline": { "home": { "close": { "odds": "-245" } },
                 "draw": { "close": { "odds": "+400" } },
                 "away": { "close": { "odds": "+550" } } },
  "total": { "over":  { "close": { "line": "o3.5", "odds": "+120" } },
             "under": { "close": { "line": "u3.5", "odds": "-160" } } }
}
```

换算规则：正赔率 `1 + m/100`，负赔率 `1 + 100/|m|`。

实测（本地 matchId → ESPN event）：

| 联赛 | 比赛 | 1X2（美式→小数） | 大小球 |
|---|---|---|---|
| 英超 | 曼城 vs 富勒姆 | -245→**1.41**、+400→**5.00**、+550→**6.50** | 3.5：+120→2.20、-160→1.63 |
| 西甲 | 皇马 vs 塞尔塔 | -525→**1.19**、+600→**7.00**、+1200→**13.00** | 3.5：-105→1.95、-125→1.80 |
| 欧冠 | 阿森纳 vs 多特 | -265→**1.38**、+390→**4.90**、+650→**7.50** | 2.5：-160→1.63、+125→2.25 |
| 德甲 | 拜仁 vs 科隆 | -1200→**1.08**、+1000→**11.00**、+1500→**16.00** | 4.5：+105→2.05、-135→1.74 |

降级：无赔率 → `{ok:false, reason:"no_odds"}`，组件整块不渲染。

联赛/球队匹配做了三级处理：已知 slug 表 → `espnLeagueByName()`（校验国家/大洲一致）→ dropdown 模糊匹配；队名跨语种（`Bayern Munich`↔`Bayern München`、`1. FC Köln`↔`FC Cologne`）+ 开球时间容差（±30 分钟强、±180 分钟弱）。

---

## 3. 赛前预测（本地数据自算）

FotMob 和 ESPN 都**没有**预测字段，只能自己算。数据用本地 SQLite 里的 4 万场已完赛比分。

### 模型

1. **时间衰减**：`w = 0.5 ^ (ageDays / 365)`，半衰期 365 天；只用 `status='FT'`、有比分、且开球时间不晚于当前时刻的比赛（排除库里「未来 FT」泄漏）。
2. **联赛基线**：联赛场均进球向全局均值平滑（40 场先验；联赛 <20 场直接用全局）。
3. **球队强度**：按主/客场分别累计 attack / defense 比率，向 1.0 收缩（4 场伪计数）。
4. **泊松**：`λ主 = baseH × attackHome(主) × defenseAway(客)`，客队同理；0..10 球独立泊松矩阵 → 胜/平/负、Top3 比分、over2.5。
5. **Elo**：初始 1500、K=20、主场 +60，按开球时间逐场更新；`We` 转成胜平负（平局率随实力差递减）。
6. **融合**：`P = 0.65 × 泊松 + 0.35 × Elo`，再归一化。

### 回测

as-of 2026-09-01，验证 14,247 场：

| 指标 | 模型 | 常量基线 |
|---|---|---|
| 准确率（取最大概率） | 47.9% | — |
| logloss | **1.0298** | 1.0641 |
| Brier | 0.6186 | — |

模型优于「永远猜最常见的赛果」。准确率 47.9% 属于足球三分类模型的正常区间（比赛本身随机性大）。

### 输出与性能

- 胜/平/负概率、Top3 最可能比分、大 2.5 球概率、预期进球、样本场次；
- 冷启动 85ms、热预测 4ms；模型缓存 10 分钟 + 数据版本（`COUNT(*) + MAX(updated_at)`）校验；
- `/api/predict?matchId=` 只在未开赛时返回数据，已开赛/取消/不存在分别返回 `match_started` / `match_cancelled` / `match_not_found`；
- 界面固定标注「模型预测，仅供参考」。

---

## 4. 接线位置

`app/match/[matchId]/[[...tab]]/page.tsx` 的 summary tab 顶部：

```tsx
<PredictionPanel matchId={matchId} />
<OddsPanel matchId={matchId} />
```

`MatchHeaderCard` 内部：`<TvChannels matchId={general.matchId} />`（所有比赛页自动生效）。

---

## 5. 验证

- `npx tsc --noEmit` → 0 错误；`eslint` 新增文件 → 0 错误
- 服务器 `npm run build` → `build_exit=0`，`.next/BUILD_ID` 已更新（14:37）
- 生产门禁 `scripts/accept.mjs` → **38/38**
- API 实测：`/api/odds?matchId=5795522` → 1.41 / 5.00 / 6.50（DraftKings）；`/api/predict?matchId=5881226` → 86.0% / 10.9% / 3.0%，最可能 3-0
- 截图：`docs/round-13/match-odds-predict2.png`（桌面）、`match-odds-predict-mobile.png`（390px）、`match-tv-cn.png`（转播条，中国大陆 = 咪咕视频）

---

## 6. 后续

- 转播：等上游把窗口拉长（或做历史归档）才能覆盖回看页；
- 赔率：可补 football-data.co.uk 历史赔率做回填，The Odds API 做多书商对比（需付费 key）；
- 预测：目前只吃比分，没考虑伤停/阵容/休息天数；下一步可以把阵容强度、赛程密度加进特征；
- 按 30 项清单继续：第 4 项 ESPN 接线（积分榜/阵容/球队赛程/球员资料/裁判/球场）、第 5–6 项账号系统与提醒。
