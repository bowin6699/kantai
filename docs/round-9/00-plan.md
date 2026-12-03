# Round 9 看板（用户 m02862 六项）

| # | 问题 | 负责人 | 文件边界 | 验收 |
|---|------|--------|----------|------|
| 1 | 搜索不可用（中文查不到） | Agent L | `app/search/page.tsx`、`lib/searchZh.ts`(新) | 中文「阿森纳/梅西/英超」有结果且结果名中文；英文仍可用 |
| 2 | 比赛页部分联赛/球队英文 | Agent M | `lib/zhNames.ts`、`lib/zhCountries.ts`(新) | 比赛页联赛名、国家名 0 英文残留（专有名词除外） |
| 3 | 射门图绿茵场不对 | Agent N | `components/player/PitchPanel.tsx` | 草皮绿色+条纹、白线比例正确，`data-p8="shot"` 等属性保留 |
| 4 | 转会头像不显示、名字英文 | Agent N | `app/transfers/page.tsx` | 头像经 `/api/img` 加载；球员/俱乐部中文 |
| 5 | 联赛/国家/队名英文；FIFA 排名英文 | Agent M | `lib/zhNames.ts`、`lib/zhCountries.ts`、`app/fifaranking/page.tsx`、`app/all-leagues/page.tsx`、`app/tv-guide/page.tsx` | 上述页列表全中文 |
| 6 | 电视转播信息 | 主 Agent | `app/tv-guide/page.tsx` | 核查 `data/tvguide` 字段并补齐频道/时间显示 |

约束：不加依赖；不跑 `next build`（dev 在 :3000）；命令带 `env -u NODE_OPTIONS`；禁止 `as any`；只改自己边界内文件；不重启 dev。

## 完成情况（2026-11-12）

| # | 状态 | 说明 |
|---|------|------|
| 1 | ✅ | 中文反查（词典 + 简称 + 球员），阿森纳/梅西/皇马/国米/拜仁均命中；中文名结果本地化 |
| 2 | ✅ | TEAM 780 / LEAGUE 348 / COUNTRY 247 / CCODE 101；比赛页只剩球场与裁判专名 |
| 3 | ✅ | 草皮条纹 + 完整白线 + 真实比例；G2-a/G3-a..g 8/8 PASS |
| 4 | ✅ | 头像改 `image_resources/playerimages/{id}.png`；50/50 加载成功；中文 0 残留 |
| 5 | ✅ | FIFA 211/211 译出；联赛页/球队页国家码走 `zhCcode`；legend 补齐 |
| 6 | ✅ | tvguide 需 alpha-2 国家码；10 地区、频道、时间、LIVE 正常 |

**门禁**：`pass=32 fail=6`，6 项（B5a/B5b/KG1–KG4）全部因上游 `data/playerStats` 502 无法取数，页面按「本赛季暂无深度数据」降级；其余全绿。上游恢复后需重跑。

## 追加修复（用户 m03244 反馈）

| 问题 | 处理 | 结果 |
|------|------|------|
| 比赛页射门图左右不对称（只有右侧禁区） | `components/match/LineupPanel.tsx` 的 `ShotMap` 改为 SVG 真实球场（两侧禁区/球门区/球门、中圈、罚球弧、条纹对称），射门点按主客方向映射 | 截图核验左右一致 |
| 阵容/球员页名字过度简化（C罗、姆巴佩） | `lib/zhPlayers.ts` 去掉 `shortStarName`，新增 `ZH_FULL` 全名表（克里斯蒂亚诺·罗纳尔多/基利安·姆巴佩等）；新闻译文仍走简称 | 阵容显示全名 |
| 搜索不可用 + 需要类型筛选 | 新增 `app/api/search/local/route.ts`（SQLite 直查球队/球员/联赛/比赛）；`app/search/page.tsx` 加「全部/球队/联赛/球员/比赛」chips，本地结果优先合并上游；补 `STAR_ALIASES`（C罗/梅西/姆巴佩…）与沙特四队译名 | 全名、简称都能搜到；按类型过滤 |
| FIFA 品牌名残留 | 保持（FIFA/OneFootball 是品牌） | — |

门禁：`pass=31 fail=7`，新增失败 B2 也是上游 `playerStats` 502 导致球员页无数据、页面高度不足以触发吸顶滚动测试；其余全部为同一上游故障。
