#!/usr/bin/env node
/**
 * OneFootball local-mirror capacity estimate.
 *
 * Answers "how big does the SQLite mirror get?" without guessing row widths:
 * every coefficient below was measured with `dbstat` on a checkpointed copy of
 * `.data/onefootball.db` (and on synthetic inserts at 10x-200x scale).
 *
 * Usage
 *   env -u NODE_OPTIONS node scripts/capacity-estimate.mjs
 *   env -u NODE_OPTIONS node scripts/capacity-estimate.mjs --tier=A
 *   env -u NODE_OPTIONS node scripts/capacity-estimate.mjs \
 *     --leagues=20 --matches-per-league=380 --events-per-match=22 --years=10
 *   env -u NODE_OPTIONS node scripts/capacity-estimate.mjs --json
 *
 * Options
 *   --tier=A|B|C|D|all   Scenario preset (default: all)
 *   --leagues=N          Override leagues for every printed scenario
 *   --matches-per-league=N
 *   --events-per-match=N
 *   --years=N
 *   --teams-per-league=N (default 19.2, measured: top-5 = 96 teams / 5)
 *   --players-per-league=N (default 559.2, measured: top-5 = 2,796 / 5)
 *   --images=off         Hide the image-cache column
 *   --raw=off            Hide the raw-JSON comparison column
 *   --event-bytes=N      Override B/event (default 72.5; long detail = 128)
 *   --json               Machine-readable output
 *
 * Units: 1 KB = 1,000 B, 1 MB = 1e6 B, 1 GB = 1e9 B (disk tools show GiB).
 * No dependencies; Node >= 22 (only uses the standard library).
 */

const KB = 1000;
const MB = 1_000_000;
const GB = 1_000_000_000;

/* ------------------------------------------------------------------ *
 * Measured coefficients (2026-11-12, Node 24.22.2, SQLite 3.53.4, 4 KiB pages)
 *
 * Method: copy .data/onefootball.db + -wal to /tmp, open once so SQLite
 * replays the WAL, `PRAGMA wal_checkpoint(TRUNCATE)`, close, then
 *   SELECT name, sum(pgsize) FROM dbstat GROUP BY name
 * and divide the table btree + all of its indexes by the row count.
 * ------------------------------------------------------------------ */

const SCHEMA_BYTES = 14 * 4096; // 57,344 B: empty schema + 5 explicit/auto indexes

const ROW_BYTES = {
  // 1,000 rows inserted into an empty schema: 14 pages * 4,096 = 57,344 B,
  // minus its 4,096 B root page => 53.2 B/row. Page granularity is the floor.
  league: 55,
  // 20,000 rows: (teams 1,519,616 + idx_teams_league 221,184) / 20,000 = 87.0
  team: 87,
  // 200,000 rows: (players 17,620,992 + idx_players_team 2,392,064) / 200,000
  // = 100.1 with long names/paths. The real 2,824-row mirror is 82.7 B/player,
  // because most rows have a NULL photo_path and a short zh_name. 100 is the
  // conservative headroom used here.
  player: 100,
  // 19,000 rows: (matches 1,347,584 + idx_matches_time 614,400
  // + idx_matches_league 221,184) / 19,000 = 114.9.
  match: 115,
  // 436,996 rows: (match_events 13,459,456
  // + sqlite_autoindex_match_events_1 12,230,656
  // + idx_events_match 5,980,160) / 436,996 = 72.5.
  // Sensitivity: a ~56-char detail string makes it 122.5 B/event (table+indexes).
  event: 72.5,
};

// .data/img at measurement time: 128 PNGs (830,638 B, mean 6,489 B) plus 128
// JSON sidecars (19,137 B, mean 150 B). One portrait/crest + sidecar per asset.
const IMAGE_BYTES = 6_489 + 150;

// Mean of 20 real `data/matchDetails` payloads fetched through the local proxy:
// 5,236,120 B / 20 = 261,806 B. Top-5-only subset (10 matches): 295,600 B.
const RAW_MATCH_BYTES = 261_806;

const PRESETS = {
  A: {
    label: "五大联赛 · 只存当前赛季",
    leagues: 5,
    matchesPerLeague: 380,
    eventsPerMatch: 21.7,
    years: 1,
  },
  B: {
    label: "五大联赛 · 存 10 年",
    leagues: 5,
    matchesPerLeague: 380,
    eventsPerMatch: 21.7,
    years: 10,
  },
  C: {
    label: "全欧主流 ~50 联赛 · 存 10 年",
    leagues: 50,
    matchesPerLeague: 380,
    eventsPerMatch: 21.7,
    years: 10,
  },
  D: {
    label: "全球 1,000 联赛 · 存 10 年",
    leagues: 1000,
    matchesPerLeague: 380,
    eventsPerMatch: 21.7,
    years: 10,
  },
};

const DEFAULTS = {
  teamsPerLeague: 19.2,
  playersPerLeague: 559.2,
  images: true,
  raw: true,
  eventBytes: ROW_BYTES.event,
};

const CUSTOM_PRESET = {
  label: "自定义场景",
  leagues: 5,
  matchesPerLeague: 380,
  eventsPerMatch: 21.7,
  years: 1,
};

/* ------------------------------------------------------------------ *
 * CLI
 * ------------------------------------------------------------------ */

function parseArgs(argv) {
  const opts = { tier: null, ...DEFAULTS, json: false };
  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    }
    if (arg === "--json") {
      opts.json = true;
      continue;
    }
    if (arg === "--images=off") {
      opts.images = false;
      continue;
    }
    if (arg === "--raw=off") {
      opts.raw = false;
      continue;
    }
    const m = /^--([a-z-]+)=(.*)$/.exec(arg);
    if (!m) throw new Error(`unknown argument: ${arg}`);
    const [, key, value] = m;
    switch (key) {
      case "tier":
        opts.tier = value.toUpperCase();
        break;
      case "leagues":
        opts.leagues = num(value, key);
        break;
      case "matches-per-league":
        opts.matchesPerLeague = num(value, key);
        break;
      case "events-per-match":
        opts.eventsPerMatch = num(value, key);
        break;
      case "years":
        opts.years = num(value, key);
        break;
      case "teams-per-league":
        opts.teamsPerLeague = num(value, key);
        break;
      case "players-per-league":
        opts.playersPerLeague = num(value, key);
        break;
      case "event-bytes":
        opts.eventBytes = num(value, key);
        break;
      default:
        throw new Error(`unknown option: --${key}`);
    }
  }
  if (opts.tier !== null && opts.tier !== "ALL" && !PRESETS[opts.tier]) {
    throw new Error(`--tier must be A, B, C, D or all (got ${opts.tier})`);
  }
  return opts;
}

function num(value, key) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(`--${key} needs a non-negative number`);
  return n;
}

function printHelp() {
  console.log(`OneFootball capacity estimate

  env -u NODE_OPTIONS node scripts/capacity-estimate.mjs [options]

  --tier=A|B|C|D|all        presets (default all; any sized override prints one X row)
  --leagues=N               override for every printed scenario
  --matches-per-league=N    matches per league per season (default 380)
  --events-per-match=N      stored events per match (default 21.7)
  --years=N                 seasons retained (default per preset)
  --teams-per-league=N      default 19.2 (top-5 measured)
  --players-per-league=N    default 559.2 (top-5 measured)
  --images=off              omit the image-cache column
  --raw=off                 omit the raw-JSON comparison column
  --event-bytes=N           override B/event (72.5 normal, 128 long detail)
  --json                    machine-readable output`);
}

/* ------------------------------------------------------------------ *
 * Model
 * ------------------------------------------------------------------ */

function scenario(name, preset, opts) {
  const leagues = opts.leagues ?? preset.leagues;
  const matchesPerLeague = opts.matchesPerLeague ?? preset.matchesPerLeague;
  const eventsPerMatch = opts.eventsPerMatch ?? preset.eventsPerMatch;
  const years = opts.years ?? preset.years;
  const teamsPerLeague = opts.teamsPerLeague ?? DEFAULTS.teamsPerLeague;
  const playersPerLeague = opts.playersPerLeague ?? DEFAULTS.playersPerLeague;
  const custom =
    opts.leagues !== undefined ||
    opts.matchesPerLeague !== undefined ||
    opts.eventsPerMatch !== undefined ||
    opts.years !== undefined;

  const rows = {
    leagues: Math.round(leagues),
    teams: Math.round(leagues * teamsPerLeague),
    players: Math.round(leagues * playersPerLeague),
    matches: Math.round(leagues * matchesPerLeague * years),
    events: Math.round(leagues * matchesPerLeague * years * eventsPerMatch),
  };

  const bytes = {
    schema: SCHEMA_BYTES,
    leagues: rows.leagues * ROW_BYTES.league,
    teams: rows.teams * ROW_BYTES.team,
    players: rows.players * ROW_BYTES.player,
    matches: rows.matches * ROW_BYTES.match,
    events: rows.events * (opts.eventBytes ?? ROW_BYTES.event),
  };
  bytes.total = Object.values(bytes).reduce((a, b) => a + b, 0);

  const images = opts.images
    ? (rows.players + rows.teams + rows.leagues) * IMAGE_BYTES
    : null;
  const rawJson = opts.raw ? rows.matches * RAW_MATCH_BYTES : null;

  return {
    name,
    label: custom
      ? `${leagues} 联赛 · ${years} 年（自定义）`
      : preset.label,
    params: { leagues, matchesPerLeague, eventsPerMatch, years, teamsPerLeague, playersPerLeague },
    rows,
    bytes,
    images,
    rawJson,
  };
}

function isCustom(opts) {
  return (
    opts.leagues !== undefined ||
    opts.matchesPerLeague !== undefined ||
    opts.eventsPerMatch !== undefined ||
    opts.years !== undefined ||
    opts.teamsPerLeague !== DEFAULTS.teamsPerLeague ||
    opts.playersPerLeague !== DEFAULTS.playersPerLeague ||
    opts.eventBytes !== DEFAULTS.eventBytes
  );
}

function build(opts) {
  if (opts.tier === null) {
    if (isCustom(opts)) return [scenario("X", CUSTOM_PRESET, opts)];
    return Object.keys(PRESETS).map((name) => scenario(name, PRESETS[name], opts));
  }
  const names = opts.tier === "ALL" ? Object.keys(PRESETS) : [opts.tier];
  return names.map((name) => scenario(name, PRESETS[name], opts));
}

/* ------------------------------------------------------------------ *
 * Output
 * ------------------------------------------------------------------ */

const nf = new Intl.NumberFormat("en-US");

function bytes(n) {
  if (n === null) return "—";
  if (n >= GB) return `${(n / GB).toFixed(2)} GB`;
  if (n >= MB) return `${(n / MB).toFixed(2)} MB`;
  if (n >= KB) return `${(n / KB).toFixed(1)} KB`;
  return `${Math.round(n)} B`;
}

function pct(part, total) {
  return `${((part / total) * 100).toFixed(0)}%`;
}

function printHuman(rows) {
  console.log("OneFootball capacity estimate — measured row widths, not guesses");
  console.log(
    `row bytes (table + indexes): league ${ROW_BYTES.league} | team ${ROW_BYTES.team} | ` +
      `player ${ROW_BYTES.player} | match ${ROW_BYTES.match} | event ${ROW_BYTES.event}`,
  );
  console.log(`schema baseline ${bytes(SCHEMA_BYTES)} | image ${bytes(IMAGE_BYTES)}/asset | raw matchDetails ${bytes(RAW_MATCH_BYTES)}/match\n`);

  const header = [
    "tier",
    "scenario",
    "leagues",
    "matches",
    "events",
    "DB size",
    "DB/season",
    "images",
    "raw JSON",
  ];
  const table = rows.map((r) => [
    r.name,
    r.label,
    nf.format(r.params.leagues),
    nf.format(r.rows.matches),
    nf.format(r.rows.events),
    bytes(r.bytes.total),
    bytes(r.bytes.total / r.params.years),
    bytes(r.images),
    bytes(r.rawJson),
  ]);
  printTable(header, table);

  for (const r of rows) {
    console.log(`\n${r.name} · ${r.label}`);
    printTable(
      ["table", "rows", "bytes", "share"],
      [
        ["leagues", nf.format(r.rows.leagues), bytes(r.bytes.leagues), pct(r.bytes.leagues, r.bytes.total)],
        ["teams", nf.format(r.rows.teams), bytes(r.bytes.teams), pct(r.bytes.teams, r.bytes.total)],
        ["players", nf.format(r.rows.players), bytes(r.bytes.players), pct(r.bytes.players, r.bytes.total)],
        ["matches", nf.format(r.rows.matches), bytes(r.bytes.matches), pct(r.bytes.matches, r.bytes.total)],
        ["match_events", nf.format(r.rows.events), bytes(r.bytes.events), pct(r.bytes.events, r.bytes.total)],
        ["schema + pages", "—", bytes(r.bytes.schema), pct(r.bytes.schema, r.bytes.total)],
        ["DB total", "—", bytes(r.bytes.total), "100%"],
      ],
    );
    if (r.images !== null) {
      console.log(`images (${nf.format(r.rows.players + r.rows.teams + r.rows.leagues)} assets, separate cache): ${bytes(r.images)}`);
    }
    if (r.rawJson !== null) {
      console.log(`raw matchDetails JSON (what a naive full-payload archive would cost): ${bytes(r.rawJson)}`);
    }
  }

  console.log("\nAssumptions: one 20-team double round-robin (380 matches) per league-season;");
  console.log("21.7 stored key events per match (measured mean); rosters are current, not multiplied");
  console.log("by seasons; images are one portrait/crest per player/team, not per season.");
  console.log("30 GB of normalized DB needs ~17.8M matches; 30 GB of raw JSON needs ~115k matches.");
}

// Chinese labels are double-width in a terminal; String.length would misalign.
function displayWidth(text) {
  let width = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    const wide =
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe30 && cp <= 0xfe4f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6);
    width += wide ? 2 : 1;
  }
  return width;
}

function pad(text, width, left) {
  const gap = " ".repeat(Math.max(0, width - displayWidth(text)));
  return left ? text + gap : gap + text;
}

function printTable(header, rows) {
  const widths = header.map((h, i) =>
    Math.max(displayWidth(h), ...rows.map((r) => displayWidth(String(r[i])))),
  );
  const line = (cells) =>
    cells.map((c, i) => pad(String(c), widths[i], i < 2)).join("  ");
  console.log(line(header));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const row of rows) console.log(line(row));
}

function printJson(rows) {
  console.log(
    JSON.stringify(
      {
        coefficients: {
          rowBytes: ROW_BYTES,
          schemaBytes: SCHEMA_BYTES,
          imageBytes: IMAGE_BYTES,
          rawMatchBytes: RAW_MATCH_BYTES,
          eventBytes: ROW_BYTES.event,
        },
        scenarios: rows.map((r) => ({
          tier: r.name,
          label: r.label,
          params: r.params,
          rows: r.rows,
          bytes: r.bytes,
          images: r.images,
          rawJson: r.rawJson,
        })),
      },
      null,
      2,
    ),
  );
}

/* ------------------------------------------------------------------ */

try {
  const opts = parseArgs(process.argv.slice(2));
  const rows = build(opts);
  if (opts.json) printJson(rows);
  else printHuman(rows);
} catch (err) {
  console.error(`capacity-estimate: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}