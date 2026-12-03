# 五大联赛球员中文名词典（Round 5 / Agent B）

只收「中文足球媒体有通行叫法」的球员。冷门球员、青年队球员、以及 2026 夏窗刚从
低级别联赛/其他联赛转入、中文媒体尚无稳定译名的球员一律**不写**——页面回退英文，
不做机器音译，也不臆造听起来像的中文名。

## 数据来源

- 通过本地代理 `/api/fm/data` 抓取 FotMob 公开数据（2026/27 赛季名单，2026-11）。
- 联赛：英超 47、西甲 87、德甲 54、意甲 55、法甲 53，共 **100 支球队**。
- 抓取 **0 失败**（100/100 队成功；遇空返回按 800–1500ms 间隔重试，最多 3 次）。
- 去重后 **2702 名球员**，落在 `.data/players-top5.json`（`{id,name,team}`）。
- 词典 key 与上游 `name` **逐字符一致**（含重音、`ø/ß/ć/ı/ğ` 等特殊字符与缩写点）。

## 收录与覆盖率

| 联赛 | 球员数 | 收录 | 覆盖率 |
|---|---:|---:|---:|
| 英超（47） | 544 | 465 | 85.5% |
| 西甲（87） | 502 | 360 | 71.7% |
| 德甲（54） | 535 | 340 | 63.6% |
| 意甲（55） | 612 | 407 | 66.5% |
| 法甲（53） | 509 | 256 | 50.3% |
| **合计** | **2702** | **1828** | **67.7%** |

- 词典条目 1828 条 / 唯一 key 1826 个：`Otávio`（法兰克福、巴黎 FC）与
  `Vítinha`（热那亚、巴黎圣日耳曼）各跨两联赛出现，按通行音译统一为
  「奥塔维奥」「维蒂尼亚」，不做拆分。
- 法甲覆盖率偏低，主要是勒芒、特鲁瓦、昂热等队大量球员为 2026 年新升班马/
  预备队成员，中文媒体没有稳定叫法；这些位置保留英文更可靠。

## 被跳过的典型球员

| 联赛 | 球员 | 原因 |
|---|---|---|
| 英超 | Femi Azeez（布莱顿）、Antoni Milambo（布伦特福德） | 新援/轮换，中文译名不统一 |
| 英超 | Shea Lacey（曼联）、Ryan McAidoo（曼城） | 青年队，尚无媒体通用译名 |
| 西甲 | Brian Fariñas、Hamza Abdelkarim（巴萨） | 拉玛西亚青年队 |
| 西甲 | Carlos Espí（皇马）、Aarón Ochoa（马拉加） | 一线队出场少，译名无共识 |
| 德甲 | Mio Backhaus（不莱梅）、Jordy Makengo（弗赖堡） | 替补/轮换，译名不稳定 |
| 德甲 | Amara Condé（埃尔弗斯贝格）、Albert Millgramm（帕德博恩） | 升班马球员，中文媒体未覆盖 |
| 意甲 | Lorenzo Torriani、Christian Comotto（AC 米兰） | 青年队 |
| 意甲 | Jeff Ekhator（尤文）、Seydou Fini（弗罗西诺内） | 新秀，译名不统一 |
| 法甲 | Raúl Torrente（勒芒）、Ibrahim Traoré（特鲁瓦） | 升班马主力，中文无稳定译名 |
| 法甲 | Djaoui Cissé（雷恩）、Ousmane Camara（昂热） | 青年队/轮换 |

## 文件结构

```
lib/zhPlayers.ts          # 合并导出 ZH_PLAYERS + zhPlayer(name, lang)
lib/zh/league-47.ts       # 英超 ZH_47
lib/zh/league-87.ts       # 西甲 ZH_87
lib/zh/league-54.ts       # 德甲 ZH_54
lib/zh/league-55.ts       # 意甲 ZH_55
lib/zh/league-53.ts       # 法甲 ZH_53
scripts/zh-dict-stats.mjs # 统计条目数/覆盖率/可疑 key
```

```ts
import { zhPlayer } from "@/lib/zhPlayers";
zhPlayer("Erling Haaland");        // 哈兰德
zhPlayer("Erling Haaland", "en");  // Erling Haaland（原样）
zhPlayer("Unknown Player");        // Unknown Player（回退）
```

## 复现统计

```bash
env -u NODE_OPTIONS node scripts/zh-dict-stats.mjs
# 加 --list-missing 可打印各联赛未收录示例
```

脚本会同时校验：词典中是否存在名单里不存在的 key（防止拼写/重音不一致导致永不命中）、
跨联赛同名 key 的译名是否冲突。