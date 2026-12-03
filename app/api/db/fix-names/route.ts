/**
 * 补齐本地镜像库里的中文名（zh_name）。
 *
 * 为什么需要：`scripts/seed-rosters-local.mjs` 是纯 Node 脚本，导不进 TS 词典，
 * 所以它只写英文 name、zh_name 留空。搜索（`app/api/search/local/route.ts`）是按
 * zh_name LIKE 匹配的，空值会让这些新球员搜不到中文。这个路由在 Next 运行时里跑，
 * 可以直接用 zhPlayer/zhTeam/zhLeague 回填。
 *
 * 安全：只允许本机调用，或带 `?secret=` 匹配 INGEST_SECRET。
 * 分页：`?cursor=N&limit=M`，按 id 升序，可反复调用直到 `remaining: 0`。
 */

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { zhPlayer } from "@/lib/zhPlayers";
import { zhTeam, zhLeague } from "@/lib/zhNames";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CJK = /[\u4e00-\u9fff]/;

type TableName = "players" | "teams" | "leagues";

interface Spec {
  table: TableName;
  translate: (name: string) => string;
}

const SPECS: Spec[] = [
  { table: "players", translate: (n) => zhPlayer(n) },
  { table: "teams", translate: (n) => zhTeam(n) },
  { table: "leagues", translate: (n) => zhLeague(n) },
];

export async function GET(req: Request) {
  const url = new URL(req.url);
  const host = url.hostname;
  const allowed =
    host === "127.0.0.1" ||
    host === "localhost" ||
    (process.env.INGEST_SECRET && url.searchParams.get("secret") === process.env.INGEST_SECRET);
  if (!allowed) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const limit = Math.min(5000, Math.max(100, Number(url.searchParams.get("limit") ?? "2000")));
  const db = getDb();
  const report: Record<string, { filled: number; remaining: number }> = {};

  for (const spec of SPECS) {
    const rows = db
      .prepare(
        `SELECT id, name FROM ${spec.table}
          WHERE zh_name IS NULL OR zh_name = ''
          ORDER BY id LIMIT ?`,
      )
      .all(limit) as { id: number; name: string }[];

    const update = db.prepare(`UPDATE ${spec.table} SET zh_name = ? WHERE id = ?`);
    let filled = 0;
    db.exec("begin");
    try {
      for (const row of rows) {
        const zh = spec.translate(String(row.name ?? "")).trim();
        // 翻不出来就当没有：宁可留空，也不要把英文再抄进 zh_name，否则搜索会命中两次。
        if (!zh || zh === row.name || !CJK.test(zh)) continue;
        update.run(zh, row.id);
        filled++;
      }
      db.exec("commit");
    } catch (err) {
      db.exec("rollback");
      return NextResponse.json({ error: String(err), stage: spec.table }, { status: 500 });
    }

    const remaining = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM ${spec.table} WHERE zh_name IS NULL OR zh_name = ''`)
        .get() as { c: number }
    ).c;
    report[spec.table] = { filled, remaining };
  }

  const done = Object.values(report).every((r) => r.remaining === 0);
  return NextResponse.json({ ok: true, done, ...report });
}
