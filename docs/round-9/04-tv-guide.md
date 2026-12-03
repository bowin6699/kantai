# 电视转播（问题 6）

## 结论：不是无法提取，是页面用错了国家码 + 没渲染字段

- 上游 `data/tvguide?country=` 只认 **ISO 3166-1 alpha-2**（CN/HK/GB/US/ES/DE/IT/FR/JP/BR）。
  旧页面传的是 alpha-3（CHN/HKG/GBR/USA…），除默认 CN 恰好生效外全部返回空，
  且默认值就是 `CHN` —— 所以页面永远显示“该地区暂无转播信息”。
- 实测条数（2026-11-12 当天）：CN 16、US 75、GB 43、ES 70、DE 42、IT 21、FR 30、JP 59、HK 11、BR 61。
- 上游每条比赛带 `channels: [{ name, imageUrl }]` 和 `isLive`，信息完整，只是页面原来用 `JSON.stringify` 直接打印。

## 改动
重写 `app/tv-guide/page.tsx`：

- 国家切换用 alpha-2，10 个常用地区；
- 按「今天/明天/日期」→ 联赛 → 比赛分组；
- 每行显示开球时间、`主队 vs 客队`（`zhTeam`）、频道胶囊（如 iQiyi）、LIVE 标记；
- 点击整行进 `/match/{id}`；
- 联赛名走 `zhLeague`（如「欧国联A级 · 第 5 轮」）。

## 验证
`node scripts/probe.mjs /tv-guide`：`rows=50`，首屏「今天 / 欧国联A级 · 第 5 轮 / 01:00 土耳其vs比利时 / iQiyi」。
`tsc` 0 错、`eslint` 0 error。
