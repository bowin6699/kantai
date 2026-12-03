# Round 5 分工与验收看板

主 Agent 只做三件事：拆任务、守文件边界、验收。子 Agent 各自只改自己那份文件，互不合并冲突。

## 看板

| # | 工作流 | 负责人 | 文件边界 | 状态 |
|---|---|---|---|---|
| A | SQLite 数据层（schema + 访问层 + 冒烟） | Agent A | `db/schema.sql`、`lib/db.ts`、`scripts/db-smoke.mjs`、`.gitignore`、`docs/round-5/01-db.md` | ✅ 完成（DB_SMOKE_OK） |
| B | 五大联赛球员中文词典 | Agent B | `lib/zhPlayers.ts`、`lib/zh/league-*.ts`、`scripts/zh-dict-stats.mjs`、`.data/players-top5.json`、`docs/round-5/02-dict.md` | ✅ 完成（1828 条 / 67.7%） |
| C | 图片本地缓存（`/api/img`） | Agent C | `lib/imageCache.ts`、`app/api/img/route.ts`、`scripts/img-smoke.mjs`、`docs/round-5/03-img.md` | ✅ 完成（IMG_SMOKE_OK） |
| D | 独立审校（不写业务代码） | Agent D | `docs/round-5/04-review.md` | ✅ 完成（2 FAIL → 已修） |
| E | 接入：页面用上词典与图片缓存、跑门禁、提交 | 主 Agent | 组件与页面 | ✅ 完成（accept 38/38） |
| F | 本地镜像：页面按需落库 + 五大联赛 seed | 主 Agent | `lib/ingest.ts`、`app/api/db/seed/route.ts`、`scripts/db-stats.mjs`、`docs/round-5/05-ingest.md` | ✅ 完成（2 796 人 / 260 KB） |

## 并行为什么安全

- A 只碰数据库层；B 只产数据文件；C 只碰图片路由。三者没有共享文件。
- 共同约束：Node 24 内置 `node:sqlite`（不加依赖）、不跑 `next build`（dev 在 :3000）、命令带 `env -u NODE_OPTIONS`、禁止 `as any`。
- 谁需要边界外的改动，写进交付说明，由主 Agent 统一做。

## 验收标准（Agent D 按这个查）

1. `env -u NODE_OPTIONS npx tsc --noEmit` → 0 错误。
2. `node scripts/db-smoke.mjs` → `DB_SMOKE_OK`，重复 upsert 不覆盖已有中文名。
3. `node scripts/img-smoke.mjs` → `IMG_SMOKE_OK`，二次命中不重新下载；`/api/img` 对外 200。
4. 词典：`ZH_PLAYERS` 条目数与覆盖率有报告，抽查 30 个译名与中文媒体通行叫法一致，无编造。
5. `node scripts/accept.mjs` → pass=38 fail=0（主 Agent 在接入后跑）。

## 已知非目标（本轮不做）

- 不抓全量历史比赛、不把上游 JSON 整包入库（体积会失控）。
- 不做球员头像的全量预下载，只做按需缓存。
- 不改 `globals.css` / `next.config.ts` / 代理路由。