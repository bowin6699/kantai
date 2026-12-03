# Round 6 分工看板：比赛数据、性能基准、容量模型

用户的两个问题必须先拿数字回答，再决定“要不要把 10 年数据拉到本地”：

1. 10 年 30 GB 是不是太多了？到底多少数据、哪些必须本地、在线读到底慢不慢？
2. 不要主 Agent 单干——拆给子 Agent，边界清楚、并行推进。

## 看板

| # | 工作流 | 负责人 | 文件边界 | 产出 |
|---|---|---|---|---|
| E | 比赛/事件入库：`ingestMatchDetails` + dev-only 回填入口 | Agent E | `lib/matchIngest.ts`、`app/api/db/backfill/route.ts`、`scripts/match-ingest-smoke.mjs`、`docs/round-6/01-match-ingest.md` | ✅ 完成：1.53 KB/场、90 B/行；100 场 1 698 行 |
| F | 在线 vs 本地性能基准。实测：SQLite 点查 0.002 ms；代理冷 playerData p50 1091 ms / p95 4343 ms；热 6.8–20.9 ms；图片 HIT 6.4 ms。结论：首访慢在上游，命中后慢在 SSR，SQLite 微秒级 | Agent F | `scripts/perf-bench.mjs`、`docs/round-6/02-perf.md` | ✅ 完成 |
| G | 容量模型：按 top5 / 全欧 / 全球 × 1/5/10 年测算 | Agent G | `docs/round-6/03-capacity.md`、`scripts/capacity-estimate.mjs` | ✅ 完成：A 3.55 MB / B 32.4 MB / C 324 MB / D 6.47 GB |

## 共同约束

- 不加依赖；不跑 `next build`（dev 在 :3000）；命令带 `env -u NODE_OPTIONS`；禁止 `as any`。
- 文件边界即权限：不在自己边界内改文件。要改边界外，写进交付说明由主 Agent 做。
- 数字必须来自实测或明确标注的估算公式，不许编。
- 读 `lib/db.ts`、`db/schema.sql`、`lib/ingest.ts`、`lib/matchTypes.ts` 后再动手。

## 不在本轮范围

- 不改 `globals.css` / `next.config.ts` / `app/api/fm/[...path]/route.ts`。
- 不做全站爬取、不预下载头像。
- 不对接部署。