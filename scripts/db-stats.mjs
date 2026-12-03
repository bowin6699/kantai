/**
 * Report what the local mirror currently holds.
 *
 *   node scripts/db-stats.mjs            # uses .data/onefootball.db
 *   ONEFOOTBALL_DB=/path/to.db node scripts/db-stats.mjs
 *
 * The access layer is TypeScript; like scripts/db-smoke.mjs this copies it to a
 * temp `.mts` file first, which Node 24 imports with type stripping.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(repoRoot);
process.env.ONEFOOTBALL_DB ??= path.join(repoRoot, ".data", "onefootball.db");

const dbFile = process.env.ONEFOOTBALL_DB;
if (!fs.existsSync(dbFile)) {
  console.error(`database not found: ${dbFile}`);
  process.exit(1);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "onefootball-db-stats-"));
const mirror = path.join(tmpDir, "db.mts");
fs.writeFileSync(mirror, fs.readFileSync(path.join(repoRoot, "lib", "db.ts"), "utf8"));

const db = await import(pathToFileURL(mirror).href);
db.initDb();
const conn = db.getDb();

const one = (sql, ...args) => {
  const row = conn.prepare(sql).get(...args);
  return row ? { ...row } : row;
};

const count = (table, where = "") =>
  one(`SELECT COUNT(*) AS n FROM ${table} ${where}`).n;

const stats = db.stats();
const sizeBytes = fs.statSync(dbFile).size;
const zhPlayers = count("players", "WHERE zh_name IS NOT NULL");
const zhTeams = count("teams", "WHERE zh_name IS NOT NULL");
const withTeam = count("players", "WHERE team_id IS NOT NULL");

const perLeague = conn
  .prepare(
    `SELECT l.id, l.name, l.zh_name, COUNT(t.id) AS teams
       FROM leagues l LEFT JOIN teams t ON t.league_id = l.id
      GROUP BY l.id ORDER BY teams DESC, l.id`,
  )
  .all()
  .map((r) => ({ ...r }));

const fmt = (n) => n.toLocaleString("en-US");

console.log(`db         ${dbFile}`);
console.log(`size       ${(sizeBytes / 1024).toFixed(0)} KB`);
console.log(`leagues    ${fmt(stats.leagues)}`);
console.log(`teams      ${fmt(stats.teams)}  (zh ${fmt(zhTeams)})`);
console.log(
  `players    ${fmt(stats.players)}  (zh ${fmt(zhPlayers)}, 有球队 ${fmt(withTeam)})`,
);
console.log(`matches    ${fmt(stats.matches)}   events ${fmt(stats.events)}`);
console.log("\nper league:");
for (const row of perLeague) {
  console.log(
    `  ${String(row.id).padEnd(6)} ${String(row.zh_name ?? row.name).padEnd(10)} teams=${row.teams}`,
  );
}

fs.rmSync(tmpDir, { recursive: true, force: true });