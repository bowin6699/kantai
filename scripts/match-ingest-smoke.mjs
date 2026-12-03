#!/usr/bin/env node
/**
 * Smoke test for lib/matchIngest.ts.
 *
 *   env -u NODE_OPTIONS node scripts/match-ingest-smoke.mjs
 *
 * Uses a throw-away database under /tmp (never `.data/`), copies the real
 * `lib/db.ts` and `lib/matchIngest.ts` to `.mts` files, then imports them
 * through Node's TypeScript type-stripping. The import specifier `./db` is
 * rewritten to `./db.mts` in the temporary copy only, because Node's ESM
 * resolver does not add extensions; the logic under test is untouched.
 *
 * Checks:
 *   1. one realistic matchDetails payload -> 1 match + 5 events
 *   2. every column of the match row and the mapped event rows
 *   3. a team-only card is normalised to player_id = 0
 *   4. a second call is idempotent (same counts, same row counts)
 *   5. an unplayed match gets status "NS" and 0 events
 *   6. malformed payloads return zeros and never throw
 * Prints MATCH_INGEST_OK on success, exits 1 otherwise.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "onefootball-match-smoke-"));
const dbPath = path.join(tmpDir, "onefootball.db");
process.env.ONEFOOTBALL_DB = dbPath;
process.chdir(repoRoot);

const dbMirror = path.join(tmpDir, "db.mts");
fs.writeFileSync(
  dbMirror,
  fs.readFileSync(path.join(repoRoot, "lib", "db.ts"), "utf8"),
);

const matchMirror = path.join(tmpDir, "matchIngest.mts");
const matchSource = fs
  .readFileSync(path.join(repoRoot, "lib", "matchIngest.ts"), "utf8")
  .replaceAll('from "./db"', 'from "./db.mts"');
fs.writeFileSync(matchMirror, matchSource);

const dbUrl = pathToFileURL(dbMirror).href;
const matchUrl = pathToFileURL(matchMirror).href;

const finishedMatch = {
  general: {
    matchId: "900001",
    matchRound: "3",
    leagueId: 47,
    leagueName: "Premier League",
    homeTeam: { id: 11, name: "Arsenal" },
    awayTeam: { id: 12, name: "Chelsea" },
    matchTimeUTCDate: "2025-08-30T14:00:00.000Z",
    matchTimeUTC: "Sat, Aug 30, 2025, 14:00 UTC",
    started: true,
    finished: true,
  },
  header: {
    // Deliberately reversed: scores must be matched by team id, not position.
    teams: [
      { id: 12, name: "Chelsea", score: 1 },
      { id: 11, name: "Arsenal", score: 2 },
    ],
    status: {
      utcTime: "2025-08-30T14:00:00.000Z",
      started: true,
      finished: true,
      cancelled: false,
      reason: { short: "FT", long: "Full-Time" },
    },
  },
  content: {
    matchFacts: {
      events: {
        events: [
          {
            type: "Goal",
            time: 12,
            isHome: true,
            playerId: 101,
            player: { id: 101, name: "Scorer One" },
            assistPlayerId: 201,
            assistStr: "assist by Assister One",
            ownGoal: null,
            goalDescription: null,
          },
          {
            type: "Card",
            time: 30,
            isHome: false,
            playerId: 202,
            player: { id: 202, name: "Booked One" },
            card: "Yellow",
          },
          {
            type: "Substitution",
            time: 60,
            isHome: true,
            swap: [
              { id: 102, name: "Player In" },
              { id: 103, name: "Player Out" },
            ],
          },
          { type: "AddedTime", time: 45, isHome: null },
          { type: "Half", time: 45, isHome: null },
          {
            type: "Goal",
            time: 70,
            isHome: false,
            playerId: 204,
            player: { id: 204, name: "Own Goal Scorer" },
            ownGoal: true,
          },
          {
            type: "Card",
            time: 80,
            isHome: true,
            card: "Red",
          },
        ],
      },
    },
  },
};

const upcomingMatch = {
  general: {
    matchId: "900002",
    matchRound: "4",
    leagueId: 47,
    homeTeam: { id: 11, name: "Arsenal" },
    awayTeam: { id: 12, name: "Chelsea" },
    started: false,
    finished: false,
  },
  header: {
    teams: [
      { id: 11, name: "Arsenal", score: 0 },
      { id: 12, name: "Chelsea", score: 0 },
    ],
    status: {
      utcTime: "2025-09-06T14:00:00Z",
      started: false,
      finished: false,
      cancelled: false,
    },
  },
  content: { matchFacts: { events: { events: [] } } },
};

let db = null;
let ingestMatchDetails = null;

try {
  if (process.features.typescript === "none") {
    throw new Error(
      "this Node build cannot strip TypeScript types; use Node >= 22.18",
    );
  }

  db = await import(dbUrl);
  ({ ingestMatchDetails } = await import(matchUrl));
  db.initDb();

  // --- 1/2. realistic payload + column-by-column mapping -------------------
  assert.deepEqual(ingestMatchDetails(finishedMatch), { matches: 1, events: 5 });

  const match = db.getMatch(900001);
  assert.ok(match, "match 900001 must exist");
  assert.equal(match.league_id, 47);
  assert.equal(match.utc_time, "2025-08-30T14:00:00.000Z");
  assert.equal(match.home_id, 11);
  assert.equal(match.away_id, 12);
  assert.equal(match.home_score, 2);
  assert.equal(match.away_score, 1);
  assert.equal(match.status, "FT");
  assert.equal(match.round, "3");

  const conn = db.getDb();
  const events = conn
    .prepare(
      "SELECT minute, type, team_id, player_id, detail FROM match_events WHERE match_id = ? ORDER BY minute, type",
    )
    .all(900001)
    .map((row) => ({ ...row }));

  assert.equal(events.length, 5, "AddedTime/Half must be skipped");
  assert.deepEqual(events[0], {
    minute: 12,
    type: "Goal",
    team_id: 11,
    player_id: 101,
    detail: "assist: Assister One",
  });
  assert.deepEqual(events[1], {
    minute: 30,
    type: "YellowCard",
    team_id: 12,
    player_id: 202,
    detail: "Yellow",
  });
  assert.deepEqual(events[2], {
    minute: 60,
    type: "Substitution",
    team_id: 11,
    player_id: 102,
    detail: "out: Player Out",
  });
  assert.deepEqual(events[3], {
    minute: 70,
    type: "Goal",
    team_id: 12,
    player_id: 204,
    detail: "own goal",
  });
  assert.deepEqual(events[4], {
    minute: 80,
    type: "RedCard",
    team_id: 11,
    player_id: 0,
    detail: "Red",
  });

  // --- 3/4. idempotency, including the player_id = 0 dedupe -----------------
  assert.deepEqual(ingestMatchDetails(finishedMatch), { matches: 1, events: 5 });
  assert.deepEqual(ingestMatchDetails(finishedMatch), { matches: 1, events: 5 });
  assert.equal(
    conn.prepare("SELECT COUNT(*) AS n FROM matches WHERE id = 900001").get().n,
    1,
  );
  assert.equal(
    conn
      .prepare("SELECT COUNT(*) AS n FROM match_events WHERE match_id = 900001")
      .get().n,
    5,
  );

  // --- 5. unplayed match ---------------------------------------------------
  assert.deepEqual(ingestMatchDetails(upcomingMatch), { matches: 1, events: 0 });
  const upcoming = db.getMatch(900002);
  assert.equal(upcoming.status, "NS");
  assert.equal(upcoming.utc_time, "2025-09-06T14:00:00.000Z");
  assert.equal(upcoming.home_score, 0);
  assert.equal(upcoming.away_score, 0);

  // --- 6. malformed payloads never throw -----------------------------------
  for (const bad of [
    null,
    undefined,
    "not-json",
    [],
    {},
    { general: null },
    { general: { matchId: "x" } },
    { general: { matchId: 0 } },
  ]) {
    assert.deepEqual(ingestMatchDetails(bad), { matches: 0, events: 0 });
  }

  console.log(`match db: ${dbPath}`);
  console.log(`stats: ${JSON.stringify(db.stats())}`);
  console.log("MATCH_INGEST_OK");
} catch (error) {
  console.error("MATCH_INGEST_FAIL");
  console.error(error);
  process.exitCode = 1;
}