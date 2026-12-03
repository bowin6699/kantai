/**
 * One Football local mirror — SQLite access layer.
 *
 * Uses Node's built-in `node:sqlite` (DatabaseSync) instead of a native addon:
 * no extra dependency, and the exact same code runs inside `next dev` and in
 * plain-node scripts.
 *
 * Runtime notes
 *  - Server-only. Never import this from a client component; it touches `fs`
 *    and opens a file handle.
 *  - The database lives at `.data/onefootball.db`; set `ONEFOOTBALL_DB` to point
 *    elsewhere (scripts/db-smoke.mjs uses a temp file under /tmp).
 *  - Schema DDL is not duplicated here: `db/schema.sql` is read on init. It is
 *    located relative to the current working directory (project root), and can
 *    be overridden with `ONEFOOTBALL_SCHEMA`.
 *  - `@types/node@20` predates the `node:sqlite` typings (they landed in
 *    @types/node 22.5), so the module is pulled in with
 *    `process.getBuiltinModule("node:sqlite")` and typed by the interfaces
 *    below. Upgrading @types/node to ^24 would let us import it directly.
 *  - `scripts/db-smoke.mjs` imports this file directly through Node's TypeScript
 *    type-stripping, so keep the file erasable-TS only: no enums, no
 *    namespaces, no parameter properties (plain interfaces/types are fine).
 */

import fs from "node:fs";
import path from "node:path";

/* ------------------------------------------------------------------ *
 * node:sqlite typings (subset we use)
 * ------------------------------------------------------------------ */

export type SQLInputValue = string | number | bigint | null | Uint8Array;

export interface StatementSync {
  run(...params: SQLInputValue[]): {
    changes: number | bigint;
    lastInsertRowid: number | bigint;
  };
  get(...params: SQLInputValue[]): unknown;
  all(...params: SQLInputValue[]): unknown[];
}

export interface DatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): StatementSync;
  close(): void;
}

interface SqliteModule {
  DatabaseSync: new (file: string) => DatabaseSync;
}

function loadSqlite(): SqliteModule {
  const getBuiltinModule = (
    process as unknown as {
      getBuiltinModule?: (id: string) => unknown;
    }
  ).getBuiltinModule;

  if (typeof getBuiltinModule !== "function") {
    throw new Error(
      "node:sqlite needs Node >= 22.3 (process.getBuiltinModule is missing here); current " +
        process.version,
    );
  }

  const mod = getBuiltinModule.call(process, "node:sqlite");
  const Database = (mod as Partial<SqliteModule> | undefined)?.DatabaseSync;
  if (typeof Database !== "function") {
    throw new Error(`node:sqlite is unavailable in Node ${process.version}`);
  }
  return { DatabaseSync: Database };
}

/* ------------------------------------------------------------------ *
 * Rows and inputs
 * ------------------------------------------------------------------ */

export interface LeagueRow {
  id: number;
  name: string;
  zh_name: string | null;
  ccode: string | null;
  season: string | null;
  updated_at: number;
}

export interface TeamRow {
  id: number;
  name: string;
  zh_name: string | null;
  league_id: number | null;
  crest_path: string | null;
  updated_at: number;
}

export interface PlayerRow {
  id: number;
  name: string;
  zh_name: string | null;
  team_id: number | null;
  position: string | null;
  shirt_number: number | null;
  photo_path: string | null;
  updated_at: number;
}

export interface MatchRow {
  id: number;
  league_id: number | null;
  utc_time: string | null;
  home_id: number | null;
  away_id: number | null;
  home_score: number | null;
  away_score: number | null;
  status: string | null;
  round: string | null;
  updated_at: number;
}

/**
 * Upsert payloads. Only `id` + `name` (and the event key) are required; every
 * other field is optional and, when omitted or null, the stored value is kept
 * (see the COALESCE in the ON CONFLICT clauses below). Ingestion can therefore
 * write "id + name only" rows from a match list without wiping crests or
 * Chinese names written by a richer endpoint.
 */
export interface LeagueInput {
  id: number;
  name: string;
  zh_name?: string | null;
  ccode?: string | null;
  season?: string | null;
  updated_at?: number;
}

export interface TeamInput {
  id: number;
  name: string;
  zh_name?: string | null;
  league_id?: number | null;
  crest_path?: string | null;
  updated_at?: number;
}

export interface PlayerInput {
  id: number;
  name: string;
  zh_name?: string | null;
  team_id?: number | null;
  position?: string | null;
  shirt_number?: number | null;
  photo_path?: string | null;
  updated_at?: number;
}

export interface MatchInput {
  id: number;
  league_id?: number | null;
  utc_time?: string | null;
  home_id?: number | null;
  away_id?: number | null;
  home_score?: number | null;
  away_score?: number | null;
  status?: string | null;
  round?: string | null;
  updated_at?: number;
}

export interface EventInput {
  match_id: number;
  type: string;
  minute?: number | null;
  team_id?: number | null;
  player_id?: number | null;
  detail?: string | null;
}

export interface NewsZhRow {
  id: string;
  title_en: string;
  title_zh: string;
  model: string | null;
  updated_at: number;
}

export interface NewsZhInput {
  id: string;
  title_en: string;
  title_zh: string;
  model?: string | null;
  updated_at?: number;
}

export interface ArticleRow {
  key: string;
  url: string;
  source: string | null;
  title_en: string | null;
  title_zh: string | null;
  body_en: string | null;
  body_zh: string | null;
  /** 封面图 URL（后加列，老库由迁移补上）。 */
  image: string | null;
  /** 正文配图 URL 列表的 JSON 字符串（后加列，老库由迁移补上）。 */
  images: string | null;
  fetched_at: number | null;
}

export interface ArticleInput {
  key: string;
  url: string;
  source?: string | null;
  title_en?: string | null;
  title_zh?: string | null;
  body_en?: string | null;
  body_zh?: string | null;
  /** 封面图 URL。 */
  image?: string | null;
  /** 正文配图 URL 列表，序列化成 JSON 字符串后写入。 */
  images?: string | null;
  fetched_at?: number | null;
}

export interface DbStats {
  teams: number;
  players: number;
  leagues: number;
  matches: number;
  events: number;
}

/* ------------------------------------------------------------------ *
 * SQL
 * ------------------------------------------------------------------ */

const SQL_UPSERT_LEAGUE = `
INSERT INTO leagues (id, name, zh_name, ccode, season, updated_at)
VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  name       = excluded.name,
  zh_name    = COALESCE(excluded.zh_name, leagues.zh_name),
  ccode      = COALESCE(excluded.ccode, leagues.ccode),
  season     = COALESCE(excluded.season, leagues.season),
  updated_at = excluded.updated_at`;

const SQL_UPSERT_TEAM = `
INSERT INTO teams (id, name, zh_name, league_id, crest_path, updated_at)
VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  name       = excluded.name,
  zh_name    = COALESCE(excluded.zh_name, teams.zh_name),
  league_id  = COALESCE(excluded.league_id, teams.league_id),
  crest_path = COALESCE(excluded.crest_path, teams.crest_path),
  updated_at = excluded.updated_at`;

const SQL_UPSERT_PLAYER = `
INSERT INTO players (id, name, zh_name, team_id, position, shirt_number, photo_path, updated_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  name         = excluded.name,
  zh_name      = COALESCE(excluded.zh_name, players.zh_name),
  team_id      = COALESCE(excluded.team_id, players.team_id),
  position     = COALESCE(excluded.position, players.position),
  shirt_number = COALESCE(excluded.shirt_number, players.shirt_number),
  photo_path   = COALESCE(excluded.photo_path, players.photo_path),
  updated_at   = excluded.updated_at`;

const SQL_UPSERT_MATCH = `
INSERT INTO matches (id, league_id, utc_time, home_id, away_id, home_score, away_score, status, round, updated_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  league_id  = COALESCE(excluded.league_id, matches.league_id),
  utc_time   = COALESCE(excluded.utc_time, matches.utc_time),
  home_id    = COALESCE(excluded.home_id, matches.home_id),
  away_id    = COALESCE(excluded.away_id, matches.away_id),
  home_score = COALESCE(excluded.home_score, matches.home_score),
  away_score = COALESCE(excluded.away_score, matches.away_score),
  status     = COALESCE(excluded.status, matches.status),
  round      = COALESCE(excluded.round, matches.round),
  updated_at = excluded.updated_at`;

const SQL_UPSERT_EVENT = `
INSERT INTO match_events (match_id, minute, type, team_id, player_id, detail)
VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT(match_id, minute, type, player_id) DO UPDATE SET
  team_id = COALESCE(excluded.team_id, match_events.team_id),
  detail  = COALESCE(excluded.detail, match_events.detail)`;

const SQL_UPSERT_META = `
INSERT INTO meta (key, value) VALUES (?, ?)
ON CONFLICT(key) DO UPDATE SET value = excluded.value`;

const SQL_UPSERT_NEWS_ZH = `
INSERT INTO news_zh (id, title_en, title_zh, model, updated_at)
VALUES (?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  title_en   = excluded.title_en,
  title_zh   = excluded.title_zh,
  model      = excluded.model,
  updated_at = excluded.updated_at`;

const SQL_COUNT_NEWS_ZH = `SELECT COUNT(*) AS n FROM news_zh`;

const SQL_UPSERT_ARTICLE = `
INSERT INTO articles (key, url, source, title_en, title_zh, body_en, body_zh, image, images, fetched_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(key) DO UPDATE SET
  url        = excluded.url,
  source     = COALESCE(excluded.source, articles.source),
  title_en   = COALESCE(excluded.title_en, articles.title_en),
  title_zh   = COALESCE(excluded.title_zh, articles.title_zh),
  body_en    = COALESCE(excluded.body_en, articles.body_en),
  body_zh    = COALESCE(excluded.body_zh, articles.body_zh),
  image      = COALESCE(excluded.image, articles.image),
  images     = COALESCE(excluded.images, articles.images),
  fetched_at = COALESCE(excluded.fetched_at, articles.fetched_at)`;

const SQL_SELECT_ARTICLE = `SELECT * FROM articles WHERE key = ?`;

const SQL_SELECT_LEAGUE = `SELECT * FROM leagues WHERE id = ?`;
const SQL_SELECT_TEAM = `SELECT * FROM teams WHERE id = ?`;
const SQL_SELECT_PLAYER = `SELECT * FROM players WHERE id = ?`;
const SQL_SELECT_MATCH = `SELECT * FROM matches WHERE id = ?`;
const SQL_SELECT_META = `SELECT value FROM meta WHERE key = ?`;

const SQL_STATS = `
SELECT
  (SELECT COUNT(*) FROM teams)        AS teams,
  (SELECT COUNT(*) FROM players)      AS players,
  (SELECT COUNT(*) FROM leagues)      AS leagues,
  (SELECT COUNT(*) FROM matches)      AS matches,
  (SELECT COUNT(*) FROM match_events) AS events`;

/* ------------------------------------------------------------------ *
 * Connection
 * ------------------------------------------------------------------ */

interface DbGlobal {
  __onefootballDb?: DatabaseSync;
}

const globalStore = globalThis as unknown as DbGlobal;
const prepared = new Map<string, StatementSync>();
let txDepth = 0;

function dbFile(): string {
  const override = process.env.ONEFOOTBALL_DB?.trim();
  if (override) return override;
  return path.join(process.cwd(), ".data", "onefootball.db");
}

function schemaFile(): string {
  const override = process.env.ONEFOOTBALL_SCHEMA?.trim();
  if (override) return path.resolve(override);

  let dir = process.cwd();
  for (let i = 0; i < 4; i += 1) {
    const candidate = path.join(dir, "db", "schema.sql");
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.join(process.cwd(), "db", "schema.sql");
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Path of the database file currently in use (`ONEFOOTBALL_DB` or the default). */
export function getDbPath(): string {
  return dbFile();
}

/**
 * 老库补列：文章配图字段 `image` / `images` 是后加的，`db/schema.sql` 里的
 * CREATE TABLE IF NOT EXISTS 只对新库生效，已有数据库必须 ALTER TABLE 补上。
 * 幂等：先查 PRAGMA table_info，缺哪列补哪列，重复执行无副作用。
 */
function migrateArticleImages(conn: DatabaseSync): void {
  const columns = new Set(
    conn
      .prepare("PRAGMA table_info(articles)")
      .all()
      .map((row) => String((row as { name?: unknown }).name ?? "")),
  );
  if (!columns.has("image")) {
    conn.exec("ALTER TABLE articles ADD COLUMN image TEXT");
  }
  if (!columns.has("images")) {
    conn.exec("ALTER TABLE articles ADD COLUMN images TEXT");
  }
}

/**
 * Open the connection (once per process) and apply `db/schema.sql` plus the
 * per-connection pragmas. Idempotent: repeated calls are no-ops, which keeps
 * Next.js HMR reloads and multiple route bundles on one shared connection.
 */
export function initDb(): void {
  if (globalStore.__onefootballDb) return;

  const file = dbFile();
  if (file !== ":memory:") {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }

  const { DatabaseSync: Database } = loadSqlite();
  const conn = new Database(file);

  try {
    // WAL: readers do not block the writer, and a crash leaves a consistent
    // file. NORMAL sync is the usual WAL pairing (fsync only at checkpoints).
    conn.exec("PRAGMA journal_mode = WAL");
    conn.exec("PRAGMA synchronous = NORMAL");
    conn.exec("PRAGMA busy_timeout = 5000");
    conn.exec("PRAGMA foreign_keys = ON");
    conn.exec(fs.readFileSync(schemaFile(), "utf8"));
    // 已有数据库补文章配图列；新库 schema.sql 建表后同样在这里补齐（幂等）。
    migrateArticleImages(conn);
  } catch (err) {
    conn.close();
    throw new Error(
      `initDb failed for ${file}: ${errorText(err)} (schema: ${schemaFile()})`,
    );
  }

  globalStore.__onefootballDb = conn;
  prepared.clear();
  txDepth = 0;
}

/** Shared connection. Opens it on first use, so `initDb()` is optional. */
export function getDb(): DatabaseSync {
  const conn = globalStore.__onefootballDb;
  if (conn) return conn;
  initDb();
  const opened = globalStore.__onefootballDb;
  if (!opened) throw new Error("One Football DB failed to open");
  return opened;
}

/** Close the connection and drop cached statements (tests / scripts). */
export function closeDb(): void {
  const conn = globalStore.__onefootballDb;
  prepared.clear();
  txDepth = 0;
  if (!conn) return;
  globalStore.__onefootballDb = undefined;
  conn.close();
}

function prepare(sql: string): StatementSync {
  let cached = prepared.get(sql);
  if (!cached) {
    cached = getDb().prepare(sql);
    prepared.set(sql, cached);
  }
  return cached;
}

function one<T>(sql: string, ...params: SQLInputValue[]): T | null {
  const row = prepare(sql).get(...params);
  return row === undefined ? null : (row as T);
}

/* ------------------------------------------------------------------ *
 * Upserts
 * ------------------------------------------------------------------ */

export function upsertLeague(l: LeagueInput): void {
  prepare(SQL_UPSERT_LEAGUE).run(
    l.id,
    l.name,
    l.zh_name ?? null,
    l.ccode ?? null,
    l.season ?? null,
    l.updated_at ?? Date.now(),
  );
}

export function upsertTeam(t: TeamInput): void {
  prepare(SQL_UPSERT_TEAM).run(
    t.id,
    t.name,
    t.zh_name ?? null,
    t.league_id ?? null,
    t.crest_path ?? null,
    t.updated_at ?? Date.now(),
  );
}

export function upsertPlayer(p: PlayerInput): void {
  prepare(SQL_UPSERT_PLAYER).run(
    p.id,
    p.name,
    p.zh_name ?? null,
    p.team_id ?? null,
    p.position ?? null,
    p.shirt_number ?? null,
    p.photo_path ?? null,
    p.updated_at ?? Date.now(),
  );
}

export function upsertMatch(m: MatchInput): void {
  prepare(SQL_UPSERT_MATCH).run(
    m.id,
    m.league_id ?? null,
    m.utc_time ?? null,
    m.home_id ?? null,
    m.away_id ?? null,
    m.home_score ?? null,
    m.away_score ?? null,
    m.status ?? null,
    m.round ?? null,
    m.updated_at ?? Date.now(),
  );
}

export interface LocalEventRow {
  minute: number | null;
  type: string;
  team_id: number | null;
  player_id: number | null;
  detail: string | null;
  player_name: string | null;
  player_zh: string | null;
}

/** 本地镜像是比赛事件的兜底数据源：上游 `matchDetails` 限流/缺数据时仍然能渲染。 */
export function listMatchEvents(matchId: number): LocalEventRow[] {
  return getDb()
    .prepare(
      `SELECT e.minute, e.type, e.team_id, e.player_id, e.detail,
              p.name AS player_name, p.zh_name AS player_zh
         FROM match_events e
         LEFT JOIN players p ON p.id = e.player_id
        WHERE e.match_id = ?
        ORDER BY e.minute ASC, e.type ASC`,
    )
    .all(matchId) as unknown as LocalEventRow[];
}

export function upsertEvent(e: EventInput): void {
  prepare(SQL_UPSERT_EVENT).run(
    e.match_id,
    e.minute ?? null,
    e.type,
    e.team_id ?? null,
    e.player_id ?? null,
    e.detail ?? null,
  );
}

/* ------------------------------------------------------------------ *
 * Reads
 * ------------------------------------------------------------------ */

export function getLeague(id: number): LeagueRow | null {
  return one<LeagueRow>(SQL_SELECT_LEAGUE, id);
}

export function getTeam(id: number): TeamRow | null {
  return one<TeamRow>(SQL_SELECT_TEAM, id);
}

export function getPlayer(id: number): PlayerRow | null {
  return one<PlayerRow>(SQL_SELECT_PLAYER, id);
}

export function getMatch(id: number): MatchRow | null {
  return one<MatchRow>(SQL_SELECT_MATCH, id);
}

export interface RecentTeamMatchRow {
  id: number;
  utc_time: string | null;
  home_id: number | null;
  away_id: number | null;
  home_name: string | null;
  away_name: string | null;
}

/**
 * 某支球队最近若干场**已完赛**的比赛（按时间倒序）。
 *
 * 用途：球员页的热区只能按场次取（上游 2026-11 删掉了赛季聚合热区坐标），
 * 所以先落到球员所在球队的最近几场 FT，再逐场试热区接口。
 * 没有球队（id 非法 / 库里没有）时返回空数组，不抛错。
 */
export function recentTeamMatches(teamId: number | null | undefined, limit = 3): RecentTeamMatchRow[] {
  if (typeof teamId !== "number" || !Number.isInteger(teamId) || teamId <= 0) return [];
  const n = Math.max(1, Math.min(10, Math.trunc(limit)));
  const rows = prepare(
    `SELECT m.id,
            m.utc_time,
            m.home_id,
            m.away_id,
            h.name AS home_name,
            a.name AS away_name
       FROM matches m
       LEFT JOIN teams h ON h.id = m.home_id
       LEFT JOIN teams a ON a.id = m.away_id
      WHERE (m.home_id = ? OR m.away_id = ?)
        AND m.status = 'FT'
      ORDER BY m.utc_time DESC
      LIMIT ?`,
  ).all(teamId, teamId, n) as unknown as RecentTeamMatchRow[];
  return rows;
}

/* ------------------------------------------------------------------ *
 * Meta
 * ------------------------------------------------------------------ */

export function setMeta(key: string, value: string): void {
  prepare(SQL_UPSERT_META).run(key, value);
}

export function getMeta(key: string): string | null {
  const row = one<{ value: string }>(SQL_SELECT_META, key);
  return row ? row.value : null;
}

/* ------------------------------------------------------------------ *
 * News translations (news_zh)
 * ------------------------------------------------------------------ */

/** SQLite's default parameter limit is 32 766; 100 keeps cached SQL bounded. */
const NEWS_ZH_CHUNK = 100;

/** Look up cached translations by upstream article id. Missing ids are absent. */
export function getNewsZh(ids: string[]): Map<string, NewsZhRow> {
  const rows = new Map<string, NewsZhRow>();
  const unique: string[] = [];
  const seen = new Set<string>();

  for (const raw of ids) {
    if (typeof raw !== "string") continue;
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
  }

  for (let i = 0; i < unique.length; i += NEWS_ZH_CHUNK) {
    const chunk = unique.slice(i, i + NEWS_ZH_CHUNK);
    const placeholders = chunk.map(() => "?").join(", ");
    const found = prepare(
      `SELECT id, title_en, title_zh, model, updated_at
         FROM news_zh WHERE id IN (${placeholders})`,
    ).all(...chunk) as NewsZhRow[];
    for (const row of found) rows.set(row.id, row);
  }

  return rows;
}

/** Insert or replace one cached headline translation. */
export function upsertNewsZh(n: NewsZhInput): void {
  prepare(SQL_UPSERT_NEWS_ZH).run(
    n.id,
    n.title_en,
    n.title_zh,
    n.model ?? null,
    n.updated_at ?? Date.now(),
  );
}

/** Number of cached headline translations (scripts / diagnostics). */
export function countNewsZh(): number {
  const row = one<{ n: number }>(SQL_COUNT_NEWS_ZH);
  return row ? row.n : 0;
}

/* ------------------------------------------------------------------ *
 * Article bodies (articles)
 * ------------------------------------------------------------------ */

/** Cached article body by `sha1(url)`; null when the URL was never stored. */
export function getArticle(key: string): ArticleRow | null {
  return one<ArticleRow>(SQL_SELECT_ARTICLE, key);
}

/**
 * Insert or refresh one article. `body_en` / `body_zh` are JSON string arrays
 * owned by the caller; `images` is a JSON string array of picture URLs.
 * NULLs fall back to the stored value so a partial refresh cannot wipe a good
 * translation or a previously found picture set.
 */
export function upsertArticle(a: ArticleInput): void {
  prepare(SQL_UPSERT_ARTICLE).run(
    a.key,
    a.url,
    a.source ?? null,
    a.title_en ?? null,
    a.title_zh ?? null,
    a.body_en ?? null,
    a.body_zh ?? null,
    a.image ?? null,
    a.images ?? null,
    a.fetched_at ?? Date.now(),
  );
}

/* ------------------------------------------------------------------ *
 * Stats
 * ------------------------------------------------------------------ */

export function stats(): DbStats {
  const row = one<DbStats>(SQL_STATS);
  if (!row) throw new Error("stats query returned no row");
  return row;
}

/* ------------------------------------------------------------------ *
 * Transactions
 * ------------------------------------------------------------------ */

/**
 * Run `fn` inside a write transaction (BEGIN IMMEDIATE; nested calls use
 * savepoints). Escaping via a thrown error rolls back, so ingestion can wrap a
 * few thousand upserts in one call instead of paying one fsync per row.
 */
export function transaction<T>(fn: () => T): T {
  const conn = getDb();
  const nested = txDepth > 0;
  const savepoint = `onefootball_sp_${txDepth}`;

  conn.exec(nested ? `SAVEPOINT ${savepoint}` : "BEGIN IMMEDIATE");
  txDepth += 1;

  try {
    const result = fn();
    // A callback that returns a Promise would commit before the async work
    // finishes (and any later rejection becomes an unhandledRejection). All
    // writes here are synchronous, so reject async callbacks loudly.
    if (result !== null && typeof result === "object" && typeof (result as { then?: unknown }).then === "function") {
      throw new Error(
        "transaction() does not support async callbacks; keep the body synchronous",
      );
    }
    conn.exec(nested ? `RELEASE ${savepoint}` : "COMMIT");
    return result;
  } catch (err) {
    try {
      if (nested) {
        conn.exec(`ROLLBACK TO ${savepoint}`);
        conn.exec(`RELEASE ${savepoint}`);
      } else {
        conn.exec("ROLLBACK");
      }
    } catch {
      // The original error is more useful than a rollback failure.
    }
    throw err;
  } finally {
    txDepth -= 1;
  }
}

/* ------------------------------------------------------------------ *
 * Historical league seasons (league_seasons)
 * ------------------------------------------------------------------ */

/**
 * 历史赛季冷数据（瘦身版）：只保留积分榜渲染需要的最小字段，赛程本来就在 `matches`
 * 表里，不再重复存。每条 `payload` 是形如下面的 JSON 文本（实测约 10–35 KB，原来
 * 存整份 `data/leagues` 响应是 0.8–3 MB/条）：
 *
 *   {"season":"2025/2026",
 *    "table":<上游 payload.table 字段，去掉只对当季有意义的 teamForm>,
 *    "legend":<上游 legend，颜色 + 晋级/降级说明>,
 *    "selectedSeason":"2025/2026"}
 *
 * DDL 放在这里（而不是 db/schema.sql）：本次改动只允许追加本文件；建表是惰性的
 * （第一次调用新增函数时执行），老库不需要迁移，语句本身也可重复执行。
 */
const SQL_CREATE_LEAGUE_SEASONS = `
CREATE TABLE IF NOT EXISTS league_seasons (
  league_id  INTEGER NOT NULL,
  season     TEXT    NOT NULL,
  payload    TEXT    NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (league_id, season)
)`;

const SQL_UPSERT_LEAGUE_SEASON = `
INSERT INTO league_seasons (league_id, season, payload, updated_at)
VALUES (?, ?, ?, ?)
ON CONFLICT(league_id, season) DO UPDATE SET
  payload    = excluded.payload,
  updated_at = excluded.updated_at`;

const SQL_SELECT_LEAGUE_SEASON = `
SELECT payload FROM league_seasons WHERE league_id = ? AND season = ?`;

const SQL_COUNT_LEAGUE_SEASONS = `SELECT COUNT(*) AS n FROM league_seasons`;
const SQL_LIST_LEAGUE_SEASONS = `SELECT season FROM league_seasons WHERE league_id = ? ORDER BY season DESC`;

const SQL_DELETE_LEAGUE_SEASONS = `
DELETE FROM league_seasons WHERE league_id = ?`;

const SQL_DELETE_ALL_LEAGUE_SEASONS = `DELETE FROM league_seasons`;

/** 清一条联赛的「已回填」标记（含旧版脚本写的失败标记）。 */
const SQL_DELETE_LEAGUE_SEASON_META = `
DELETE FROM meta WHERE key LIKE ? OR key LIKE ?`;

const SQL_DELETE_ALL_LEAGUE_SEASON_META = `
DELETE FROM meta WHERE key LIKE 'seedhs:%'`;

/** 历史赛季瘦身 payload 的解析结果（`getLeagueSeason` 返回）。 */
export interface LeagueSeasonSlim {
  /** 赛季 id，如 `2025/2026` / `2025`。 */
  season: string;
  /** 上游 `table` 字段（数组，通常 1 个 block；已去掉 teamForm）。 */
  table: unknown;
  /** 积分榜图例（颜色 + 晋级/降级说明）。 */
  legend: unknown;
  /** 上游回显的赛季 id（`details.selectedSeason`）。 */
  selectedSeason: string | null;
}

/** 建表只跑一次（同一进程内）；HMR / 多 bundle 重复执行也幂等。 */
let leagueSeasonsReady = false;

function ensureLeagueSeasons(): void {
  if (leagueSeasonsReady) return;
  getDb().exec(SQL_CREATE_LEAGUE_SEASONS);
  leagueSeasonsReady = true;
}

/**
 * 写入（或覆盖）一个历史赛季的瘦身 JSON。入参必须是瘦身格式（带 `season` 和
 * `table`）：旧版整份上游 payload 会被拒收并抛错，避免再把胖数据写回来。
 */
export function upsertLeagueSeason(
  leagueId: number,
  season: string,
  payload: string,
): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new TypeError("league season payload is not valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new TypeError("league season payload must be a JSON object");
  }
  const slim = parsed as Partial<LeagueSeasonSlim> & Record<string, unknown>;
  if (typeof slim.season !== "string" || slim.season !== season) {
    throw new TypeError(
      `league season payload has mismatched season (expected ${season})`,
    );
  }
  if (!("table" in slim)) {
    throw new TypeError("league season payload is missing table");
  }

  const normalized: LeagueSeasonSlim = {
    season,
    table: slim.table ?? null,
    legend: slim.legend ?? null,
    selectedSeason:
      typeof slim.selectedSeason === "string" ? slim.selectedSeason : null,
  };

  ensureLeagueSeasons();
  prepare(SQL_UPSERT_LEAGUE_SEASON).run(
    leagueId,
    season,
    JSON.stringify(normalized),
    Date.now(),
  );
}

/**
 * 读取一个历史赛季的瘦身 payload；没回填过、或库里还是旧版胖 payload 时返回
 * null（旧行会被重新抓取覆盖，见 docs/round-13/03-history-seasons.md 的迁移说明）。
 */
export function getLeagueSeason(
  leagueId: number,
  season: string,
): LeagueSeasonSlim | null {
  ensureLeagueSeasons();
  const row = one<{ payload: string }>(
    SQL_SELECT_LEAGUE_SEASON,
    leagueId,
    season,
  );
  if (!row) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(row.payload);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const slim = parsed as Partial<LeagueSeasonSlim>;
  if (typeof slim.season !== "string" || !("table" in slim)) {
    // 旧版整份响应（有 fixtures/overview，没有顶层 season）——当作未回填。
    return null;
  }
  return {
    season: slim.season,
    table: slim.table ?? null,
    legend: slim.legend ?? null,
    selectedSeason:
      typeof slim.selectedSeason === "string" ? slim.selectedSeason : null,
  };
}

/** 已回填的历史赛季条数（脚本 / 运维诊断用）。 */
export function countLeagueSeasons(): number {
  ensureLeagueSeasons();
  const row = one<{ n: number }>(SQL_COUNT_LEAGUE_SEASONS);
  return row ? row.n : 0;
}

/** 某个联赛已回填的赛季列表（新的在前），给赛季选择器兜底用。 */
export function listLeagueSeasons(leagueId: number): string[] {
  ensureLeagueSeasons();
  const rows = prepare(SQL_LIST_LEAGUE_SEASONS).all(leagueId) as { season: string }[];
  return rows.map((r) => r.season);
}

/** 清掉某个联赛的历史赛季 + 对应 meta 标记（清理后重跑会重新抓取）。 */
export function deleteLeagueSeasons(leagueId: number): void {
  ensureLeagueSeasons();
  prepare(SQL_DELETE_LEAGUE_SEASONS).run(leagueId);
  prepare(SQL_DELETE_LEAGUE_SEASON_META).run(
    `seedhs:${leagueId}:%`,
    `seedhs:err:${leagueId}:%`,
  );
}

/** 清空所有历史赛季 + 所有 meta 标记（切换存储格式后重新回填用）。 */
export function deleteAllLeagueSeasons(): void {
  ensureLeagueSeasons();
  getDb().exec(SQL_DELETE_ALL_LEAGUE_SEASONS);
  prepare(SQL_DELETE_ALL_LEAGUE_SEASON_META).run();
}

/* ------------------------------------------------------------------ *
 * League season index + leader boards (league_season_index / league_leaders)
 * ------------------------------------------------------------------ */

/**
 * 联赛「赛季索引」薄缓存（`league_season_index`，一联赛一行）。数据全部来自上游
 * `data/leagues?id=…`，只抽跟赛季选择器 / 榜单回填相关的字段：
 *
 *   {"available":["2026/2027","2025/2026", …],
 *    "links":[{"name":"2026/2027","seasonId":36781}, …],
 *    "winners":[{"seasonName":"2025/2026",
 *                "winner":{"id":8456,"name":"Manchester City"},"loser":null}, …]}
 *
 * 用途：
 *  - 上游整站挂掉 / FM_FORCE_FAIL 演练时，联赛页的赛季选择器仍有赛季可选；
 *  - 夜间榜单回填以 `links` 为任务表（拼 `stats/{leagueId}/season/{seasonId}/topstats.json`）。
 *
 * `available` 保持上游顺序（新的在前）；`links` 只含上游给了榜单路径的赛季，
 * 所以可能比 `available` 少。旧库里没有这张表也没关系：第一次调用时惰性建表。
 */
export interface LeagueSeasonLink {
  /** 上游赛季名，如 `2025/2026` / `2026`。 */
  name: string;
  /** 上游 TournamentId（topstats 路径里的数字 id）；上游缺字段时为 0。 */
  seasonId: number;
}

export interface LeagueSeasonWinner {
  seasonName: string;
  winner: { id: number; name: string } | null;
  loser: { id: number; name: string } | null;
}

export interface LeagueSeasonIndexSlim {
  available: string[];
  links: LeagueSeasonLink[];
  winners: LeagueSeasonWinner[];
}

/**
 * 单赛季榜单（`league_leaders.payload`，一联赛-赛季一条）。瘦身成只留渲染
 * LeaderBoards 需要的字段：
 *
 *   {"leagueName":"Premier League",
 *    "lists":[{"stat":"goals","title":"Top scorer","localizedTitleId":…,
 *              "rows":[{"name":…,"id":…,"teamId":…,"teamName":…,"value":9,
 *                       "sub":0,"rank":1,"ccode":"NOR","minutes":890,"matches":10}]}]}
 *
 * 上游 `data.fotmob.com/stats/{league}/season/{id}/topstats.json` 约 10–11 KB，
 * 76 张榜但**每张榜只给 Top 3**（完整榜要按 fetchAllUrl 逐榜再抓，一季 76 个请求，
 * 不在本任务范围）；所以每榜行数实际 2–3 行，MAX_LEADER_ROWS=30 只是防御上限。
 * 球队榜（`stat` 以 `_team` 结尾，或行里 `id` 为 0）也原样存着，页面按行 id 过滤。
 */
export interface LeagueLeaderRow {
  name: string;
  /** 球员 id；球队榜的行是 0。 */
  id: number;
  teamId: number;
  teamName: string;
  /** 榜单主数值（上游 StatValue）。 */
  value: number;
  /** 副数值（上游 SubStatValue，通常是出场数 / 分钟数）。 */
  sub: number | null;
  rank: number;
  /** 国籍三字码。 */
  ccode: string | null;
  minutes: number | null;
  matches: number | null;
}

export interface LeagueLeaderList {
  /** 上游 StatName，如 `goals` / `rating`。 */
  stat: string;
  title: string;
  localizedTitleId: string | null;
  rows: LeagueLeaderRow[];
}

export interface LeagueLeadersSlim {
  leagueName: string;
  lists: LeagueLeaderList[];
}

const SQL_CREATE_LEAGUE_SEASON_INDEX = `
CREATE TABLE IF NOT EXISTS league_season_index (
  league_id  TEXT    PRIMARY KEY,
  seasons    TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
)`;

const SQL_CREATE_LEAGUE_LEADERS = `
CREATE TABLE IF NOT EXISTS league_leaders (
  league_id  TEXT    NOT NULL,
  season     TEXT    NOT NULL,
  season_id  INTEGER,
  payload    TEXT    NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (league_id, season)
)`;

const SQL_UPSERT_LEAGUE_SEASON_INDEX = `
INSERT INTO league_season_index (league_id, seasons, updated_at)
VALUES (?, ?, ?)
ON CONFLICT(league_id) DO UPDATE SET
  seasons    = excluded.seasons,
  updated_at = excluded.updated_at`;

const SQL_SELECT_LEAGUE_SEASON_INDEX = `
SELECT seasons FROM league_season_index WHERE league_id = ?`;

const SQL_UPSERT_LEAGUE_LEADERS = `
INSERT INTO league_leaders (league_id, season, season_id, payload, updated_at)
VALUES (?, ?, ?, ?, ?)
ON CONFLICT(league_id, season) DO UPDATE SET
  season_id  = excluded.season_id,
  payload    = excluded.payload,
  updated_at = excluded.updated_at`;

const SQL_SELECT_LEAGUE_LEADERS = `
SELECT payload FROM league_leaders WHERE league_id = ? AND season = ?`;

const SQL_LIST_LEAGUE_LEADER_SEASONS = `
SELECT season FROM league_leaders WHERE league_id = ? ORDER BY season DESC`;

const SQL_COUNT_LEAGUE_LEADERS = `SELECT COUNT(*) AS n FROM league_leaders`;

const SQL_DELETE_ALL_LEAGUE_LEADERS = `DELETE FROM league_leaders`;

const SQL_DELETE_ALL_LEAGUE_LEADER_META = `
DELETE FROM meta WHERE key LIKE 'seedld:%'`;

/** 每张榜最多保留的行数（上游 topstats 实际只有 Top 3，仅作防御）。 */
const MAX_LEADER_ROWS = 30;

/** 建表只跑一次（同一进程内）；两个新表一起建，重复执行幂等。 */
let leagueMirrorReady = false;

function ensureLeagueMirror(): void {
  if (leagueMirrorReady) return;
  const conn = getDb();
  conn.exec(SQL_CREATE_LEAGUE_SEASON_INDEX);
  conn.exec(SQL_CREATE_LEAGUE_LEADERS);
  leagueMirrorReady = true;
}

/** null 安全的对象窄化：strict 模式下从 unknown 里安全取字段用。 */
function asObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nonEmptyText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizeSeasonWinner(
  value: unknown,
): { id: number; name: string } | null {
  const node = asObject(value);
  if (!node) return null;
  const id = finiteNumber(node.id);
  const name = nonEmptyText(node.name);
  if (id === null || name === null) return null;
  return { id, name };
}

/** 归一化 `league_season_index.seasons`；格式不对返回 null（当没缓存）。 */
function normalizeSeasonIndex(parsed: unknown): LeagueSeasonIndexSlim | null {
  const root = asObject(parsed);
  if (!root) return null;

  const available: string[] = [];
  if (Array.isArray(root.available)) {
    for (const value of root.available) {
      const season = nonEmptyText(value);
      if (season) available.push(season);
    }
  }

  const links: LeagueSeasonLink[] = [];
  if (Array.isArray(root.links)) {
    for (const value of root.links) {
      const link = asObject(value);
      if (!link) continue;
      const name = nonEmptyText(link.name);
      if (!name) continue;
      links.push({ name, seasonId: finiteNumber(link.seasonId) ?? 0 });
    }
  }

  const winners: LeagueSeasonWinner[] = [];
  if (Array.isArray(root.winners)) {
    for (const value of root.winners) {
      const entry = asObject(value);
      if (!entry) continue;
      const seasonName = nonEmptyText(entry.seasonName);
      if (!seasonName) continue;
      winners.push({
        seasonName,
        winner: normalizeSeasonWinner(entry.winner),
        loser: normalizeSeasonWinner(entry.loser),
      });
    }
  }

  return { available, links, winners };
}

function normalizeLeaderRow(
  value: unknown,
  fallbackRank: number,
): LeagueLeaderRow | null {
  const row = asObject(value);
  if (!row) return null;
  const name = nonEmptyText(row.name);
  if (!name) return null;
  return {
    name,
    id: finiteNumber(row.id) ?? 0,
    teamId: finiteNumber(row.teamId) ?? 0,
    teamName: nonEmptyText(row.teamName) ?? "",
    value: finiteNumber(row.value) ?? 0,
    sub: finiteNumber(row.sub),
    rank: finiteNumber(row.rank) ?? fallbackRank,
    ccode: nonEmptyText(row.ccode),
    minutes: finiteNumber(row.minutes),
    matches: finiteNumber(row.matches),
  };
}

function normalizeLeaderList(value: unknown): LeagueLeaderList | null {
  const list = asObject(value);
  if (!list) return null;
  const stat = nonEmptyText(list.stat);
  if (!stat) return null;
  const title = nonEmptyText(list.title) ?? stat;
  const rows: LeagueLeaderRow[] = [];
  const rawRows = Array.isArray(list.rows) ? list.rows : [];
  for (const raw of rawRows.slice(0, MAX_LEADER_ROWS)) {
    const row = normalizeLeaderRow(raw, rows.length + 1);
    if (row) rows.push(row);
  }
  if (rows.length === 0) return null;
  return {
    stat,
    title,
    localizedTitleId: nonEmptyText(list.localizedTitleId),
    rows,
  };
}

/** 归一化 `league_leaders.payload`；没有可用榜单返回 null。 */
function normalizeLeaders(parsed: unknown): LeagueLeadersSlim | null {
  const root = asObject(parsed);
  if (!root) return null;
  const lists: LeagueLeaderList[] = [];
  const rawLists = Array.isArray(root.lists) ? root.lists : [];
  for (const value of rawLists) {
    const list = normalizeLeaderList(value);
    if (list) lists.push(list);
  }
  if (lists.length === 0) return null;
  return { leagueName: nonEmptyText(root.leagueName) ?? "", lists };
}

/**
 * 写入（或覆盖）一个联赛的赛季索引。入参是已归一化的对象；落库前再做一次
 * 校验归一化，避免脏数据（比如上游字段缺失）把整行写坏。
 */
export function upsertLeagueSeasonIndex(
  leagueId: string | number,
  index: LeagueSeasonIndexSlim,
): void {
  const normalized = normalizeSeasonIndex(index);
  if (!normalized) throw new TypeError("league season index must be an object");
  ensureLeagueMirror();
  prepare(SQL_UPSERT_LEAGUE_SEASON_INDEX).run(
    String(leagueId),
    JSON.stringify(normalized),
    Date.now(),
  );
}

/** 读一个联赛的赛季索引；没镜像过返回 null（页面据此决定兜底）。 */
export function getLeagueSeasonIndex(
  leagueId: string | number,
): LeagueSeasonIndexSlim | null {
  ensureLeagueMirror();
  const row = one<{ seasons: string }>(
    SQL_SELECT_LEAGUE_SEASON_INDEX,
    String(leagueId),
  );
  if (!row) return null;
  try {
    return normalizeSeasonIndex(JSON.parse(row.seasons));
  } catch {
    return null;
  }
}

/**
 * 写入（或覆盖）一个联赛-赛季的榜单。`payload` 是 buildLeaders 生成的瘦身 JSON；
 * 不是瘦身格式（没有 lists / 全是空榜）会抛错，避免把脏数据写进兜底库。
 */
export function upsertLeagueLeaders(
  leagueId: string | number,
  season: string,
  seasonId: number,
  payload: string,
): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new TypeError("league leaders payload is not valid JSON");
  }
  const slim = normalizeLeaders(parsed);
  if (!slim) throw new TypeError("league leaders payload has no lists");
  ensureLeagueMirror();
  prepare(SQL_UPSERT_LEAGUE_LEADERS).run(
    String(leagueId),
    season,
    Number.isFinite(seasonId) ? seasonId : 0,
    JSON.stringify(slim),
    Date.now(),
  );
}

/** 读一个联赛-赛季的榜单；没镜像过 / 格式不认识返回 null。 */
export function getLeagueLeaders(
  leagueId: string | number,
  season: string,
): LeagueLeadersSlim | null {
  ensureLeagueMirror();
  const row = one<{ payload: string }>(
    SQL_SELECT_LEAGUE_LEADERS,
    String(leagueId),
    season,
  );
  if (!row) return null;
  try {
    return normalizeLeaders(JSON.parse(row.payload));
  } catch {
    return null;
  }
}

/** 某个联赛已镜像的赛季列表（新的在前），给赛季选择器 / 运维诊断用。 */
export function listLeagueLeaderSeasons(leagueId: string | number): string[] {
  ensureLeagueMirror();
  const rows = prepare(SQL_LIST_LEAGUE_LEADER_SEASONS).all(
    String(leagueId),
  ) as { season: string }[];
  return rows.map((r) => r.season);
}

/** 已镜像的联赛-赛季榜单条数（脚本 / 运维诊断用）。 */
export function countLeagueLeaders(): number {
  ensureLeagueMirror();
  const row = one<{ n: number }>(SQL_COUNT_LEAGUE_LEADERS);
  return row ? row.n : 0;
}

/** 清空所有榜单镜像 + 回填进度 meta（重灌存储格式时用）。 */
export function deleteAllLeagueLeaders(): void {
  ensureLeagueMirror();
  getDb().exec(SQL_DELETE_ALL_LEAGUE_LEADERS);
  prepare(SQL_DELETE_ALL_LEAGUE_LEADER_META).run();
}
/* ------------------------------------------------------------------ *
 * 镜像总览（运维用：/api/health/sources 会带上这里的数字）
 * ------------------------------------------------------------------ */

export interface MirrorSummary {
  /** 历史赛季积分榜存档：行数 / 最近写入时间（ms） */
  seasons: { rows: number; updatedAt: number | null };
  /** 联赛榜单镜像 */
  leaders: { rows: number; updatedAt: number | null };
  /** 联赛赛季索引 */
  seasonIndex: { rows: number; updatedAt: number | null };
  /** 球员生涯镜像 */
  careers: { rows: number; updatedAt: number | null };
}

function tableStats(table: string, timeColumn = "updated_at"): { rows: number; updatedAt: number | null } {
  try {
    const row = one<{ c: number | bigint; t: number | bigint | null }>(
      `SELECT COUNT(*) AS c, MAX(${timeColumn}) AS t FROM ${table}`,
    );
    const rows = row ? Number(row.c) : 0;
    const t = row?.t == null ? null : Number(row.t);
    return { rows, updatedAt: Number.isFinite(t as number) ? (t as number) : null };
  } catch {
    // 表还没建（镜像从未写入过）时按 0 处理，不要让健康检查本身报错。
    return { rows: 0, updatedAt: null };
  }
}

/** 各镜像表行数与最近写入时间；表不存在时该栏为 0/null。 */
export function mirrorSummary(): MirrorSummary {
  return {
    seasons: tableStats("league_seasons"),
    leaders: tableStats("league_leaders"),
    seasonIndex: tableStats("league_season_index"),
    careers: tableStats("player_career"),
  };
}

/* ------------------------------------------------------------------ *
 * 比赛高光集锦缓存（Hoofoot highlights，只服务「比赛详情页」的集锦入口）
 *
 * 详情页打开时按 matchId 查一次本地缓存，避免每次都打 hoofoot.net（外网 + 1.3MB
 * 列表页）。命中 / 负命中都写库，TTL 由 `lib/sources/hoofoot.ts` 决定：
 *  - 命中且比赛刚结束：45 分钟（集锦可能还在补）；
 *  - 命中且已归档：30 天；
 *  - 负命中：6 小时。
 * 表在首次使用时懒创建，老库不需要跑迁移；读写失败由调用方 try/catch 兜底，
 * 集锦降级不影响比赛页本身。
 * ------------------------------------------------------------------ */

const SQL_CREATE_MATCH_HIGHLIGHTS = `
CREATE TABLE IF NOT EXISTS match_highlights (
  match_id   TEXT    PRIMARY KEY,
  payload    TEXT    NOT NULL,
  fetched_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
)`;

const SQL_SELECT_MATCH_HIGHLIGHT = `
SELECT match_id, payload, fetched_at, updated_at
FROM match_highlights
WHERE match_id = ?`;

const SQL_UPSERT_MATCH_HIGHLIGHT = `
INSERT INTO match_highlights (match_id, payload, fetched_at, updated_at)
VALUES (?, ?, ?, ?)
ON CONFLICT(match_id) DO UPDATE SET
  payload    = excluded.payload,
  fetched_at = excluded.fetched_at,
  updated_at = excluded.updated_at`;

const SQL_COUNT_MATCH_HIGHLIGHTS = `
SELECT COUNT(*) AS n FROM match_highlights`;

/** `match_highlights` 的一行；`payload` 是 `HighlightResult` 的 JSON。 */
export interface MatchHighlightRow {
  /** 比赛 id（fotmob / 生产 API 的 match id，统一转成字符串） */
  matchId: string;
  /** 集锦结果 JSON（含 matched:false 的负缓存） */
  payload: string;
  /** 上次抓取 hoofoot 的时间（ms），TTL 从这一刻算 */
  fetchedAt: number;
  /** 上次写入 / 覆盖时间（ms） */
  updatedAt: number;
}

let matchHighlightsReady = false;

function ensureMatchHighlights(): void {
  if (matchHighlightsReady) return;
  getDb().exec(SQL_CREATE_MATCH_HIGHLIGHTS);
  matchHighlightsReady = true;
}

/** 读一条集锦缓存；没写过返回 null。DB 异常由调用方兜底。 */
export function getMatchHighlightRow(
  matchId: string | number,
): MatchHighlightRow | null {
  ensureMatchHighlights();
  const row = one<{
    match_id: string;
    payload: string;
    fetched_at: number | bigint;
    updated_at: number | bigint;
  }>(SQL_SELECT_MATCH_HIGHLIGHT, String(matchId));
  if (!row) return null;
  return {
    matchId: row.match_id,
    payload: row.payload,
    fetchedAt: Number(row.fetched_at),
    updatedAt: Number(row.updated_at),
  };
}

/** 写入 / 覆盖一条集锦缓存（负缓存也走这里）。 */
export function upsertMatchHighlightRow(row: MatchHighlightRow): void {
  ensureMatchHighlights();
  prepare(SQL_UPSERT_MATCH_HIGHLIGHT).run(
    String(row.matchId),
    row.payload,
    Math.trunc(row.fetchedAt),
    Math.trunc(row.updatedAt),
  );
}

/** 集锦缓存行数（运维 / 探针用）。 */
export function countMatchHighlights(): number {
  ensureMatchHighlights();
  const row = one<{ n: number | bigint }>(SQL_COUNT_MATCH_HIGHLIGHTS);
  return row ? Number(row.n) : 0;
}

/* ------------------------------------------------------------------ *
 * 站内播放视频流缓存（Hoofoot 详情页 data-token → Worker HLS 代理）
 *
 * `/api/highlights/stream` 先用比赛详情页 `pageUrl` 查这张表：命中就完全
 * 不请求 hoofoot（省掉一次 ~430KB 的详情页外网流量）。表在首次使用时懒
 * 创建，老库不需要跑迁移，与 `match_highlights` 保持一致。
 *
 * 只缓存成功解析出视频的结果（没有视频时不写，避免视频刚上传就 30 天
 * 不可用）；30 天 TTL 由本层判断，过期行会被当作未命中，调用方重新抓取。
 * ------------------------------------------------------------------ */

/** 视频流缓存有效期：30 天（同一个 pageUrl 的 videoId 实际上不会变）。 */
const HIGHLIGHT_STREAM_TTL_MS = 30 * 24 * 60 * 60_000;

const SQL_CREATE_MATCH_HIGHLIGHT_STREAMS = `
CREATE TABLE IF NOT EXISTS match_highlight_streams (
  page_url   TEXT    PRIMARY KEY,
  video_id   TEXT    NOT NULL,
  variants   TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
)`;

const SQL_SELECT_MATCH_HIGHLIGHT_STREAM = `
SELECT page_url, video_id, variants, updated_at
FROM match_highlight_streams
WHERE page_url = ?`;

const SQL_UPSERT_MATCH_HIGHLIGHT_STREAM = `
INSERT INTO match_highlight_streams (page_url, video_id, variants, updated_at)
VALUES (?, ?, ?, ?)
ON CONFLICT(page_url) DO UPDATE SET
  video_id   = excluded.video_id,
  variants   = excluded.variants,
  updated_at = excluded.updated_at`;

/**
 * 一路可选视频的最小结构，与 `lib/highlights.ts` 的 `HighlightStreamVariant` 同构。
 * 本文件刻意不 import 非 `node:*` 模块（scripts/*.mjs 会把 db.ts 单独复制到
 * /tmp 再用 Node type-stripping 加载），所以这里镜像结构，不引入跨模块依赖。
 */
export interface HighlightStreamVariantRow {
  /** 详情页按钮文案（已清洗成大写），如 `EXT` / `S-EXT` / `SH` */
  label: string;
  /** hoofoot 详情页 `data-token="r2:<videoId>"` 里的视频 id */
  videoId: string;
  /** Worker 代理的 HLS 主播放列表 */
  masterUrl: string;
}

/** `match_highlight_streams` 的一行；`variants` 是 `HighlightStreamVariantRow[]` 的 JSON。 */
export interface MatchHighlightStreamRow {
  /** hoofoot 详情页绝对 URL（`https://hoofoot.net/full-matches/…`） */
  pageUrl: string;
  /** 首选版本的 videoId（从 `variants` 里取 preferred 用） */
  videoId: string;
  /** 全部可选版本，preferred 在最前 */
  variants: HighlightStreamVariantRow[];
  /** 上次写入 / 覆盖时间（ms） */
  updatedAt: number;
}

let matchHighlightStreamsReady = false;

function ensureMatchHighlightStreams(): void {
  if (matchHighlightStreamsReady) return;
  getDb().exec(SQL_CREATE_MATCH_HIGHLIGHT_STREAMS);
  matchHighlightStreamsReady = true;
}

/** 校验 JSON 里的 variants 结构；损坏的 payload 当未命中（必要时重新抓）。 */
function isStreamVariants(value: unknown): value is HighlightStreamVariantRow[] {
  if (!Array.isArray(value) || value.length === 0) return false;
  return value.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const record = item as Record<string, unknown>;
    return (
      typeof record.label === "string" &&
      record.label.length > 0 &&
      typeof record.videoId === "string" &&
      record.videoId.length > 0 &&
      typeof record.masterUrl === "string" &&
      record.masterUrl.startsWith("http")
    );
  });
}

/**
 * 读一条视频流缓存；没写过 / 超过 30 天 / payload 损坏都返回 null。
 * 30 天 TTL 在本层判断，调用方拿到的就是可用数据，不需要再看时间戳。
 */
export function getHighlightStreamRow(
  pageUrl: string,
): MatchHighlightStreamRow | null {
  ensureMatchHighlightStreams();
  const row = one<{
    page_url: string;
    video_id: string;
    variants: string;
    updated_at: number | bigint;
  }>(SQL_SELECT_MATCH_HIGHLIGHT_STREAM, String(pageUrl));
  if (!row) return null;

  const updatedAt = Number(row.updated_at);
  const age = Date.now() - updatedAt;
  if (!Number.isFinite(age) || age < 0 || age > HIGHLIGHT_STREAM_TTL_MS) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(row.variants);
  } catch {
    return null;
  }
  if (!isStreamVariants(parsed)) return null;

  return {
    pageUrl: row.page_url,
    videoId: row.video_id,
    variants: parsed,
    updatedAt,
  };
}

/** 写入 / 覆盖一条视频流缓存（只缓存解析成功的正结果）。 */
export function upsertHighlightStreamRow(row: {
  pageUrl: string;
  videoId: string;
  variants: HighlightStreamVariantRow[];
}): void {
  ensureMatchHighlightStreams();
  const now = Date.now();
  prepare(SQL_UPSERT_MATCH_HIGHLIGHT_STREAM).run(
    String(row.pageUrl),
    String(row.videoId),
    JSON.stringify(row.variants),
    now,
  );
}

/* ------------------------------------------------------------------ *
 * 集锦负缓存主动轮询候选（Round 43）
 *
 * 背景：hoofoot 集锦上传有延迟，比赛刚结束时经常还不存在；旧的负缓存固定 6 小时，
 * 用户在这期间反复打开详情页也不会重查，错过刚上传的集锦。
 *
 * 候选完全从现有两张表派生，不新增表、不依赖进程内存（服务器重启后下一轮 cron
 * 自动恢复）：
 *  - `match_highlights`：`payload.matched`（只轮询负缓存）、`fetched_at`（上次查询时间）；
 *  - `matches`：`utc_time`（算近似结束时间与 24h 轮询窗口）、`status`（只轮询终态）。
 * 这里只负责「按时间与状态粗筛 + 排序」，精确过滤（24h 窗口 / 1h 间隔 / payload
 * 合法性）在 `lib/sources/hoofoot.ts` 的纯函数里做，方便单测。
 * 只读查询：DB 异常不在此捕获，由调用方（轮询入口）兜底。
 * ------------------------------------------------------------------ */

/** 一条「负缓存 + 已完赛」的候选行（含派生的比赛 / 球队 / 联赛名，供匹配用）。 */
export interface HighlightPollRow {
  /** 比赛 id（`match_highlights.match_id`，TEXT） */
  matchId: string;
  /** 上次查询 hoofoot 的时间（ms），轮询间隔从这一刻算 */
  fetchedAt: number;
  /** 集锦结果 JSON（这里只会是负缓存，正缓存由上层过滤掉） */
  payload: string;
  /** 开球时间（ISO UTC），用于算近似结束时间与轮询窗口 */
  utcTime: string | null;
  /** 比赛状态（SQL 侧已限定为终态 FT/AET/Pen/AW） */
  status: string | null;
  /** 主队英文名（hoofoot 匹配输入） */
  homeName: string | null;
  /** 客队英文名 */
  awayName: string | null;
  /** 联赛英文名（匹配同分时的加分项，可能为 null） */
  leagueName: string | null;
}

const SQL_LIST_HIGHLIGHT_POLL_ROWS = `
SELECT h.match_id AS match_id, h.payload AS payload, h.fetched_at AS fetched_at,
       m.utc_time AS utc_time, m.status AS status,
       th.name AS home_name, ta.name AS away_name, l.name AS league_name
FROM match_highlights h
JOIN matches m ON CAST(h.match_id AS INTEGER) = m.id
LEFT JOIN teams th ON th.id = m.home_id
LEFT JOIN teams ta ON ta.id = m.away_id
LEFT JOIN leagues l ON l.id = m.league_id
WHERE m.utc_time >= ? AND m.status IN ('FT','AET','Pen','AW')
  AND json_valid(h.payload) AND json_extract(h.payload, '$.matched') = 0
ORDER BY h.fetched_at ASC
LIMIT ?`;

/**
 * 列出「开球时间不早于 utcTimeFloor 的终态比赛」的集锦缓存行，按 `fetched_at`
 * 升序（查得越久越靠前，优先重查），最多 `limit` 行。精确的轮询窗口 / 间隔过滤
 * 由 `selectHighlightPollCandidates()` 完成。
 */
export function listHighlightPollRows(
  utcTimeFloor: string,
  limit: number,
): HighlightPollRow[] {
  ensureMatchHighlights();
  const rows = prepare(SQL_LIST_HIGHLIGHT_POLL_ROWS).all(
    String(utcTimeFloor),
    Math.trunc(limit),
  ) as Array<{
    match_id: string;
    payload: string;
    fetched_at: number | bigint;
    utc_time: string | null;
    status: string | null;
    home_name: string | null;
    away_name: string | null;
    league_name: string | null;
  }>;

  return rows.map((row) => ({
    matchId: String(row.match_id),
    fetchedAt: Number(row.fetched_at),
    payload: String(row.payload),
    utcTime: row.utc_time ?? null,
    status: row.status ?? null,
    homeName: row.home_name ?? null,
    awayName: row.away_name ?? null,
    leagueName: row.league_name ?? null,
  }));
}
