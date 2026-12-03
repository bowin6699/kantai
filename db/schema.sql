-- OneFootball local mirror — canonical SQLite DDL.
--
-- Read at runtime by lib/db.ts (initDb) and by scripts/db-smoke.mjs, so this
-- file is the single source of truth for the on-disk shape.
--
-- Notes
--  * Every statement is idempotent (IF NOT EXISTS). initDb() may run on every
--    boot / HMR reload without dropping data.
--  * WAL is a property of the database file; foreign_keys is a property of each
--    connection (lib/db.ts sets it too, so a raw `sqlite3` shell also gets FK
--    enforcement when it sources this file).
--  * No FOREIGN KEY constraints on purpose: rows arrive endpoint by endpoint, so
--    a match or player can be written before its league / team is known.
--    Referential integrity is the ingest layer's job; the ids are still indexed.
--  * All timestamps (`updated_at`) are integer milliseconds since the Unix epoch
--    (Date.now()). `matches.utc_time` is an ISO-8601 UTC string.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS leagues (
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL,
  zh_name    TEXT,
  ccode      TEXT,
  season     TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL,
  zh_name    TEXT,
  league_id  INTEGER,
  crest_path TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL,
  zh_name     TEXT,
  team_id     INTEGER,
  position    TEXT,
  shirt_number INTEGER,
  photo_path  TEXT,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS matches (
  id         INTEGER PRIMARY KEY,
  league_id  INTEGER,
  utc_time   TEXT,
  home_id    INTEGER,
  away_id    INTEGER,
  home_score INTEGER,
  away_score INTEGER,
  status     TEXT,
  round      TEXT,
  updated_at INTEGER NOT NULL
);

-- Events have no surrogate id upstream; the natural key is
-- (match, minute, type, player). NOTE: SQLite treats NULLs as distinct in
-- unique indexes, so a NULL player_id never conflicts with another NULL row —
-- the ingest layer must normalise team-only events (e.g. player_id = 0) if it
-- needs ON CONFLICT to dedupe them. See docs/round-5/01-db.md.
CREATE TABLE IF NOT EXISTS match_events (
  match_id  INTEGER NOT NULL,
  minute    INTEGER,
  type      TEXT    NOT NULL,
  team_id   INTEGER,
  player_id INTEGER,
  detail    TEXT,
  PRIMARY KEY (match_id, minute, type, player_id)
);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Machine-translated news headlines. `id` is the upstream article id
-- (`ftbpro_…`), `title_en` is kept so a re-worded upstream title (same id) is
-- detected and re-translated instead of serving a stale translation. `model`
-- records which provider produced the row (`deepseek-chat`, `qwen-plus` or
-- `stub`); rows written by the stub are placeholder text and are re-translated
-- as soon as a real key is configured. See lib/translate.ts.
CREATE TABLE IF NOT EXISTS news_zh (
  id         TEXT PRIMARY KEY,
  title_en   TEXT    NOT NULL,
  title_zh   TEXT    NOT NULL,
  model      TEXT,
  updated_at INTEGER NOT NULL
);

-- Lookup paths used by the UI: squad by team, schedule by kickoff time,
-- timeline by match, league page by competition.
CREATE INDEX IF NOT EXISTS idx_players_team    ON players(team_id);
CREATE INDEX IF NOT EXISTS idx_matches_time    ON matches(utc_time);
CREATE INDEX IF NOT EXISTS idx_matches_league  ON matches(league_id);
CREATE INDEX IF NOT EXISTS idx_events_match    ON match_events(match_id);
CREATE INDEX IF NOT EXISTS idx_teams_league    ON teams(league_id);
CREATE INDEX IF NOT EXISTS idx_news_zh_updated ON news_zh(updated_at);
-- 站内新闻正文缓存：key = sha1(原文 URL)。body_en / body_zh 都是 JSON 字符串
-- 数组，逐段对齐（body_zh[i] 是 body_en[i] 的中文译文；翻译失败时回退英文，
-- 保证段落顺序与数量一致）。来源名/标题只用于展示与兜底。
CREATE TABLE IF NOT EXISTS articles (
  key        TEXT PRIMARY KEY,
  url        TEXT NOT NULL,
  source     TEXT,
  title_en   TEXT,
  title_zh   TEXT,
  body_en    TEXT,
  body_zh    TEXT,
  fetched_at INTEGER
);
