#!/usr/bin/env node
/**
 * Smoke test for the OneFootball SQLite layer (lib/db.ts + db/schema.sql).
 *
 *   env -u NODE_OPTIONS node scripts/db-smoke.mjs
 *
 * What it does, against a throw-away database under /tmp (never `.data/`):
 *   1. initDb() — creates the schema, WAL on, all tables/indexes present
 *   2. inserts 1 league + 1 team + 1 player + 1 match + 2 events
 *   3. reads everything back and compares every column
 *   4. re-upserts with partial payloads: idempotent, zh_name / crest / league
 *      and other omitted columns are preserved, explicit values do update
 *   5. meta set/get, stats() counters, transaction commit + nested savepoint +
 *      rollback
 *   6. prints DB_SMOKE_OK and the stats line, exit code 0
 *
 * lib/db.ts is loaded straight through Node's TypeScript type-stripping, so the
 * smoke test exercises the real module. The source is copied byte-for-byte into
 * the temp dir with an `.mts` extension first: importing a `.ts` file from a
 * package without `"type": "module"` makes Node re-detect the module kind and
 * print a MODULE_TYPELESS_PACKAGE_JSON warning, which would clutter the output.
 * Consequence: lib/db.ts must stay self-contained (only `node:*` imports).
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "onefootball-db-smoke-"));
const dbPath = path.join(tmpDir, "onefootball.db");

// The layer reads ONEFOOTBALL_DB on init; set it before importing/using db.ts.
process.env.ONEFOOTBALL_DB = dbPath;
process.chdir(repoRoot);

const dbMirror = path.join(tmpDir, "db.mts");
fs.writeFileSync(dbMirror, fs.readFileSync(path.join(repoRoot, "lib", "db.ts"), "utf8"));
const dbModuleUrl = pathToFileURL(dbMirror).href;

const T0 = 1_700_000_000_000;

/** @type {typeof import("../lib/db.ts") | null} */
let db = null;

function check(condition, message) {
  assert.ok(condition, message);
}

function plain(row) {
  // node:sqlite hands back null-prototype objects; compare against plain ones.
  return row ? { ...row } : row;
}

function countRows(conn, table) {
  return conn.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
}

try {
  if (process.features.typescript === "none") {
    throw new Error(
      "this Node build cannot strip TypeScript types; use Node >= 22.18 to run the smoke test",
    );
  }

  db = await import(dbModuleUrl);
  db.initDb();

  // --- 1. connection, WAL, schema -----------------------------------------
  assert.equal(db.getDbPath(), dbPath, "initDb must use ONEFOOTBALL_DB");
  const conn = db.getDb();
  assert.equal(conn.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  assert.equal(conn.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);

  const tables = conn
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((r) => r.name);
  for (const table of ["leagues", "teams", "players", "matches", "match_events", "meta"]) {
    check(tables.includes(table), `missing table: ${table}`);
  }

  const indexes = conn
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
    .all()
    .map((r) => r.name);
  for (const index of [
    "idx_players_team",
    "idx_matches_time",
    "idx_matches_league",
    "idx_events_match",
    "idx_teams_league",
  ]) {
    check(indexes.includes(index), `missing index: ${index}`);
  }

  // initDb() a second time must be a no-op (HMR / double bootstrap).
  db.initDb();
  assert.equal(db.getDbPath(), dbPath);

  // --- 2. inserts ---------------------------------------------------------
  db.upsertLeague({
    id: 47,
    name: "Premier League",
    zh_name: "英超",
    ccode: "ENG",
    season: "2025/2026",
    updated_at: T0,
  });
  db.upsertTeam({
    id: 11,
    name: "Arsenal",
    zh_name: "阿森纳",
    league_id: 47,
    crest_path: "/crest/11.png",
    updated_at: T0,
  });
  db.upsertPlayer({
    id: 101,
    name: "Bukayo Saka",
    zh_name: "萨卡",
    team_id: 11,
    position: "RW",
    shirt_number: 7,
    photo_path: "/player/101.png",
    updated_at: T0,
  });
  db.upsertMatch({
    id: 9001,
    league_id: 47,
    utc_time: "2025-11-30T17:30:00Z",
    home_id: 11,
    away_id: 12,
    home_score: 2,
    away_score: 1,
    status: "FT",
    round: "Round 13",
    updated_at: T0,
  });
  db.upsertEvent({
    match_id: 9001,
    minute: 12,
    type: "goal",
    team_id: 11,
    player_id: 101,
    detail: "Right-footed shot",
  });
  db.upsertEvent({
    match_id: 9001,
    minute: 54,
    type: "yellow_card",
    team_id: 12,
    player_id: 202,
    detail: "Foul",
  });

  // --- 3. read back -------------------------------------------------------
  assert.deepEqual(plain(db.getLeague(47)), {
    id: 47,
    name: "Premier League",
    zh_name: "英超",
    ccode: "ENG",
    season: "2025/2026",
    updated_at: T0,
  });
  assert.deepEqual(plain(db.getTeam(11)), {
    id: 11,
    name: "Arsenal",
    zh_name: "阿森纳",
    league_id: 47,
    crest_path: "/crest/11.png",
    updated_at: T0,
  });
  assert.deepEqual(plain(db.getPlayer(101)), {
    id: 101,
    name: "Bukayo Saka",
    zh_name: "萨卡",
    team_id: 11,
    position: "RW",
    shirt_number: 7,
    photo_path: "/player/101.png",
    updated_at: T0,
  });
  assert.deepEqual(plain(db.getMatch(9001)), {
    id: 9001,
    league_id: 47,
    utc_time: "2025-11-30T17:30:00Z",
    home_id: 11,
    away_id: 12,
    home_score: 2,
    away_score: 1,
    status: "FT",
    round: "Round 13",
    updated_at: T0,
  });
  assert.equal(db.getTeam(404), null, "missing team must read back as null");
  assert.equal(db.getPlayer(404), null, "missing player must read back as null");
  assert.equal(db.getMatch(404), null, "missing match must read back as null");

  assert.deepEqual(plain(db.stats()), {
    teams: 1,
    players: 1,
    leagues: 1,
    matches: 1,
    events: 2,
  });

  // --- 4. idempotent upserts, zh_name preservation ------------------------
  db.upsertTeam({ id: 11, name: "Arsenal FC", updated_at: T0 + 1_000 });
  const mergedTeam = db.getTeam(11);
  assert.equal(mergedTeam.name, "Arsenal FC", "name always updates");
  assert.equal(mergedTeam.zh_name, "阿森纳", "zh_name survives a null payload");
  assert.equal(mergedTeam.league_id, 47, "league_id survives an omitted payload");
  assert.equal(mergedTeam.crest_path, "/crest/11.png", "crest_path survives an omitted payload");
  assert.equal(mergedTeam.updated_at, T0 + 1_000);

  // Same full payload twice: still one row, last write wins.
  const teamPayload = {
    id: 11,
    name: "Arsenal FC",
    zh_name: "阿森纳",
    league_id: 47,
    crest_path: "/crest/11.png",
  };
  db.upsertTeam({ ...teamPayload, updated_at: T0 + 2_000 });
  db.upsertTeam({ ...teamPayload, updated_at: T0 + 2_000 });
  assert.equal(db.stats().teams, 1, "duplicate upsert must not add rows");
  assert.equal(db.getTeam(11).updated_at, T0 + 2_000);

  // Explicit non-null values do overwrite.
  db.upsertTeam({ id: 11, name: "Arsenal FC", zh_name: "阿仙奴", updated_at: T0 + 3_000 });
  assert.equal(db.getTeam(11).zh_name, "阿仙奴");

  db.upsertPlayer({ id: 101, name: "Bukayo Saka", shirt_number: 7, updated_at: T0 + 4_000 });
  const mergedPlayer = db.getPlayer(101);
  assert.equal(mergedPlayer.zh_name, "萨卡", "player zh_name survives a null payload");
  assert.equal(mergedPlayer.team_id, 11);
  assert.equal(mergedPlayer.photo_path, "/player/101.png");
  assert.equal(db.stats().players, 1);

  // Same natural key twice: the event is updated, not duplicated.
  db.upsertEvent({
    match_id: 9001,
    minute: 12,
    type: "goal",
    team_id: 11,
    player_id: 101,
    detail: "Header",
  });
  assert.equal(db.stats().events, 2, "event upsert must dedupe on its primary key");
  assert.equal(
    conn.prepare("SELECT detail FROM match_events WHERE match_id = 9001 AND minute = 12").get()
      .detail,
    "Header",
  );

  // --- 5. meta, transactions ---------------------------------------------
  assert.equal(db.getMeta("schema_version"), null);
  db.setMeta("schema_version", "1");
  db.setMeta("schema_version", "2");
  assert.equal(db.getMeta("schema_version"), "2", "setMeta must upsert");
  assert.equal(db.getMeta("does_not_exist"), null);

  db.transaction(() => {
    db.upsertTeam({ id: 12, name: "Chelsea", updated_at: T0 });
    db.transaction(() => {
      db.upsertTeam({ id: 13, name: "Liverpool", updated_at: T0 });
    });
    db.upsertTeam({ id: 14, name: "Spurs", updated_at: T0 });
  });
  assert.equal(db.stats().teams, 4, "nested transaction must commit");

  assert.throws(
    () =>
      db.transaction(() => {
        db.upsertTeam({ id: 99, name: "Rollback FC", updated_at: T0 });
        throw new Error("intentional rollback");
      }),
    /intentional rollback/,
  );
  assert.equal(db.getTeam(99), null, "rolled back team must not exist");
  assert.equal(db.stats().teams, 4, "rollback must not change other rows");

  // txDepth is reset by the failure, so a later transaction still works.
  db.transaction(() => db.setMeta("tx_state", "ok"));
  assert.equal(db.getMeta("tx_state"), "ok");

  // --- 6. WAL side files, final counters ----------------------------------
  check(fs.existsSync(dbPath), "database file was not created");
  check(fs.existsSync(`${dbPath}-wal`), "WAL file was not created");
  check(fs.statSync(dbPath).size > 0, "database file is empty");

  const final = plain(db.stats());
  assert.deepEqual(final, { teams: 4, players: 1, leagues: 1, matches: 1, events: 2 });
  assert.equal(countRows(conn, "teams"), final.teams);

  console.log(`db: ${dbPath}`);
  console.log(`stats: ${JSON.stringify(final)}`);
  console.log("DB_SMOKE_OK");
} catch (err) {
  console.error("DB_SMOKE_FAIL");
  console.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
  process.exitCode = 1;
} finally {
  if (db) {
    try {
      db.closeDb();
    } catch (err) {
      console.error(`cleanup: closeDb failed: ${err instanceof Error ? err.message : err}`);
      process.exitCode = 1;
    }
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
}