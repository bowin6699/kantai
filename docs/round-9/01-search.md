# 搜索中文可用（Round 9 / Agent L）

## 改了什么

| 文件 | 说明 |
| --- | --- |
| `lib/searchZh.ts`（新建） | 中文 → 英文检索词反查：从 `lib/zhNames.ts` 的 TEAM/LEAGUE 词表生成只读快照（271 支球队 + 94 个联赛，构建一次后模块级缓存），再加 `lib/zhPlayers.ts` 的 `ZH_PLAYERS` 与常见别名；导出 `hasCjk()`、`resolveSearchTerms()`、`zhSearchPlayer()`。 |
| `app/search/page.tsx` | 输入命中中文时先反查英文再并发请求上游 suggest；多词结果合并、按 score 排序、按 `type:id` 与展示名去重；结果名按 `zhTeam` / `zhLeague` / `zhPlayer`（经 `zhSearchPlayer`）中文化；保留 260ms 防抖、loading、空态；补女足/青年队后缀中文化；上游失败静默降级并重试一次。 |
| `docs/round-9/01-search.md`（本文件） | 验证记录。 |

未修改 `lib/zhNames.ts` / `lib/zhPlayers.ts`（其他 Agent 在改词典内容），未新增依赖，未 `next build`，未动 :3000 的 dev server。

## 为什么在 searchZh 里做快照

`lib/zhNames.ts` 只导出 `zhTeam` / `zhLeague`，`TEAM` / `LEAGUE` 是模块私有的；边界又不允许改该文件，所以在 `lib/searchZh.ts` 里放一份由原文件解析生成的中文 → 英文只读表（脚本一次性生成，不参与构建）。**若其他 Agent 修改 zhNames 词表，这份快照不会自动同步**，需要重新生成（见文件头部注释）。唯一刻意覆盖：`中超 → CSL`（`Chinese Super League` 在上游 suggest 返回空，`CSL` 能返回中超）。

反查顺序：精确中文名 → 别名/包含匹配（最多 3 个英文词）→ 纯英文原样返回。查询侧惰性 build，一次构建约 2800 条。

## 实测

上游本身（曲线对照，证明问题在中文转发）：

```bash
curl -s "http://localhost:3000/api/fm/data/search/suggest?term=arsenal"      # 有结果
curl -s "http://localhost:3000/api/fm/data/search/suggest?term=%E9%98%BF%E6%A3%AE%E7%BA%B3"  # []
```

中文查询（真实浏览器探针 `scripts/probe.mjs`，`/search?q=…`，settle 5s，读取 `document.body.innerText`）：

- `阿森纳` → **阿森纳 / 英超**、阿森纳女足 / WSL、阿森纳U21，比赛：纽卡斯尔联 vs 阿森纳、阿森纳 vs 多特蒙德、阿森纳 vs 曼城
- `梅西` → **梅西 / 迈阿密国际**
- `英超` → **英超**
- `曼联` → **曼联 / 英超**、曼联女足、曼联U21，比赛：利物浦 vs 曼联、曼联 4 - 4 阿斯顿维拉
- `萨拉赫` → **萨拉赫 / 特拉布宗体育**、萨拉赫·埃尔内埃尔 / Al-Sailiya
- `皇马` → **皇家马德里 / 西甲**、皇家马德里女足 / 女足西甲
- `拜仁` → **拜仁慕尼黑 / 德甲**
- `哈兰德` → **哈兰德 / 曼城**；`姆巴佩` → **姆巴佩 / 皇家马德里**；`C罗` → **C罗 / Al Nassr FC**
- `切尔西` → **切尔西 / 英超**；`热刺` → **托特纳姆热刺 / 英超**；`中超` → **中超**（上游 `CSL` 同时返回罗马尼亚同名球队 CSL Ștefănești，属上游语义）
- `不存在的队` → “中文词典里没有「不存在的队」对应的球队/球员/联赛，试试英文名或简称”
- `阿`（1 字符）→ “输入至少 2 个字符开始”

英文不回退（切到 EN 后同一 URL `/search?q=arsenal`）：

> Arsenal / Premier League、Arsenal (W) / WSL、Arsenal U21 / Premier League 2、Newcastle United vs Arsenal、Champions League

## 静态检查

```text
$ env -u NODE_OPTIONS npx tsc --noEmit
（无输出，exit 0）

$ env -u NODE_OPTIONS npx eslint app/search/page.tsx lib/searchZh.ts
✖ 5 problems (0 errors, 5 warnings)
```

5 个 warning 均为页面既有写法 `<img>` 触发的 `@next/next/no-img-element`，不是本次新增 error。

## 已知限制

1. **快照与词典会漂移**：`searchZh.ts` 的中文表是生成时快照；zhNames 词表后续增改需重新生成，否则新队名查不到（拼音/别名仍在）。
2. **上游语义**：`国米 → Inter` 时上游会把 Inter Miami、国际队、因特里亚诺等一起返回；我们只做合并排序，不做实体纠错。
3. **部分英文残留**：词典未收录的梯队/女足/小联赛（Real Madrid Castilla、Borussia Dortmund II、Juventus Next Gen、Barcelona SC、WSL、Premier League 2、Regionalliga、Al Nassr FC 等）仍显示英文；女足/青年队后缀能中文化的已补 `女足` / `U21`。
4. **同名去重**：上游对同一球员常返回重复条目，页面按展示名去重，可能把真正同名但不同人的球员合成一条（如两个 Mohamed Salah，保留分数高的一条）。
5. **英超查询**：上游 suggest 的 `Premier League` 只返回联赛本身（ENG/EGY/TAN 同名，页面去重后一条），不会列出英超球队；球队需直接搜队名。
6. **网络抖动**：上游偶发 `{"error":"fetch failed"}`，页面会静默重试一次；仍失败则按空结果展示，不抛错。
