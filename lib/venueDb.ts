/**
 * 球场 / 裁判档案（本地 SQLite）
 *
 * 上游 FotMob 没有「球场」「裁判」列表接口，唯一的数据来源是每场比赛的详情
 * （`data/matchDetails?matchId=…`）里的 `content.matchFacts.infoBox`：
 *
 *   Stadium = {name, city, country, lat, long, capacity, surface}   // 没有 id
 *   Referee = {id, text, countryCode, country, imgUrl, leagueId, leagueName, stats}
 *
 * 所以这里自建三张表，由比赛页/回填脚本在拿到详情后顺手写入：
 *
 *   venues   球场（唯一键 norm_key = 规范化后的「名称 + 城市」；没有城市时用坐标兜底）
 *   referees 裁判（上游自带数字 id，直接当主键）
 *   match_meta 比赛 ↔ 球场/裁判 的关联（每场比赛一行）
 *
 * 连接复用 `lib/db.ts` 的单例（同一个 `.data/onefootball.db`），DDL 用
 * `CREATE TABLE IF NOT EXISTS` 在这里懒建，不改 `db/schema.sql`。
 *
 * 脚本可直接跑：`scripts/seed-venues.mjs` 通过 Node 的 TypeScript type-stripping
 * 引入本文件（会复制成 `.mts` 并改写 `./db` 为 `./db.mts`），因此本文件必须保持
 * erasable-TS 可擦除语法（不要 enum / namespace / 参数属性），且只依赖 `./db`。
 *
 * 服务端专用：不要从客户端组件 import（会碰 `fs` 与 sqlite 连接）。
 */

import { getDb, transaction } from "./db";

/* ------------------------------------------------------------------ *
 * Types
 * ------------------------------------------------------------------ */

/** `infoBox.Stadium` 里我们关心的字段（上游比这个多 lat/long，见下）。 */
export interface StadiumInput {
  name?: string | null;
  city?: string | null;
  country?: string | null;
  lat?: number | null;
  long?: number | null;
  capacity?: number | null;
  surface?: string | null;
}

/** `infoBox.Referee`（没有 id 的场次也会给一个空 text，此时不落档）。 */
export interface RefereeInput {
  id?: number | null;
  text?: string | null;
  name?: string | null;
  countryCode?: string | null;
  country?: string | null;
  imgUrl?: string | null;
  leagueId?: number | null;
  leagueName?: string | null;
  /** 上游原始 stats 数组，原样 JSON 存下来，页面再解析。 */
  stats?: unknown;
}

export interface VenueRow {
  id: number;
  norm_key: string;
  name: string;
  city: string | null;
  country: string | null;
  lat: number | null;
  long: number | null;
  capacity: number | null;
  surface: string | null;
  updated_at: number;
}

export interface RefereeRow {
  id: number;
  name: string;
  country_code: string | null;
  country: string | null;
  img_url: string | null;
  league_id: number | null;
  league_name: string | null;
  stats_json: string | null;
  updated_at: number;
}

/** 球场/裁判页的比赛行：JOIN `matches` + 主客队 + 联赛。 */
export interface VenueMatchRow {
  id: number;
  utc_time: string | null;
  status: string | null;
  home_id: number | null;
  home_name: string | null;
  home_zh_name: string | null;
  home_score: number | null;
  away_id: number | null;
  away_name: string | null;
  away_zh_name: string | null;
  away_score: number | null;
  league_id: number | null;
  league_name: string | null;
  league_ccode: string | null;
}

/** 球场页「常驻主队」：在该球场主场出战次数最多的球队。 */
export interface VenueTeamRow {
  id: number;
  name: string;
  zh_name: string | null;
  games: number;
}

/** 裁判页「场均出牌」等派生指标（解析 `stats_json`）。 */
export interface RefereeStatsSummary {
  matches: number | null;
  yellowPerMatch: number | null;
  redPerMatch: number | null;
  /** 场均出牌 = 场均黄牌 + 场均红牌；上游缺数据时为 null。 */
  cardsPerMatch: number | null;
}

export interface MatchMetaRefs {
  venueId: number | null;
  refereeId: number | null;
}

/* ------------------------------------------------------------------ *
 * Schema（懒建，不改 db/schema.sql）
 * ------------------------------------------------------------------ */

const DDL = `
CREATE TABLE IF NOT EXISTS venues (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  norm_key   TEXT    NOT NULL UNIQUE,
  name       TEXT    NOT NULL,
  city       TEXT,
  country    TEXT,
  lat        REAL,
  long       REAL,
  capacity   INTEGER,
  surface    TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS referees (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL,
  country_code TEXT,
  country     TEXT,
  img_url     TEXT,
  league_id   INTEGER,
  league_name TEXT,
  stats_json  TEXT,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS match_meta (
  match_id   INTEGER PRIMARY KEY,
  venue_id   INTEGER,
  referee_id INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_match_meta_venue   ON match_meta(venue_id);
CREATE INDEX IF NOT EXISTS idx_match_meta_referee ON match_meta(referee_id);
CREATE INDEX IF NOT EXISTS idx_referees_league    ON referees(league_id);
`;

let schemaReady = false;

/**
 * 建表（幂等）。页面/脚本都会先调一次；模块可能被 Next 的不同 bundle 重复加载，
 * 但 `CREATE ... IF NOT EXISTS` 本身可重入，所以用一个模块级标记省掉重复开销。
 */
export function initVenueDb(): void {
  if (schemaReady) return;
  getDb().exec(DDL);
  schemaReady = true;
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function int(value: unknown): number | null {
  const n = num(value);
  return n !== null && Number.isInteger(n) && n > 0 ? n : null;
}

/** 名称规范化：去变音符号、小写、标点折叠成空格，用作球场唯一键。 */
function slug(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** 球场身份 = 名称 + 城市；城市缺失时（上游偶发）用经纬度到 3 位小数兜底。 */
function venueKey(name: string, city: string | null, lat: number | null, long: number | null): string {
  const base = [slug(name), city ? slug(city) : ""].filter(Boolean).join("|");
  if (base && !city && lat !== null && long !== null) {
    return `${base}|${lat.toFixed(3)},${long.toFixed(3)}`;
  }
  return base || slug(name) || "unknown";
}

function clampLimit(limit: number, fallback: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return fallback;
  return Math.min(200, Math.floor(limit));
}

/* ------------------------------------------------------------------ *
 * Writes
 * ------------------------------------------------------------------ */

function upsertVenue(stadium: StadiumInput | null): number | null {
  if (!stadium) return null;
  const name = text(stadium.name);
  if (!name) return null;

  const city = text(stadium.city);
  const country = text(stadium.country);
  const lat = num(stadium.lat);
  const long = num(stadium.long);
  const capacity = int(stadium.capacity);
  const surface = text(stadium.surface);
  const key = venueKey(name, city, lat, long);
  const now = Date.now();
  const conn = getDb();

  const existing = conn.prepare("SELECT id FROM venues WHERE norm_key = ?").get(key) as
    | { id: number }
    | undefined;

  if (existing) {
    conn
      .prepare(
        `UPDATE venues
            SET name = ?,
                city = COALESCE(?, city),
                country = COALESCE(?, country),
                lat = COALESCE(?, lat),
                long = COALESCE(?, long),
                capacity = COALESCE(?, capacity),
                surface = COALESCE(?, surface),
                updated_at = ?
          WHERE id = ?`,
      )
      .run(name, city, country, lat, long, capacity, surface, now, existing.id);
    return existing.id;
  }

  const info = conn
    .prepare(
      `INSERT INTO venues (norm_key, name, city, country, lat, long, capacity, surface, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(key, name, city, country, lat, long, capacity, surface, now);
  return Number(info.lastInsertRowid);
}

function upsertReferee(referee: RefereeInput | null): number | null {
  if (!referee) return null;
  const id = int(referee.id);
  const name = text(referee.text) ?? text(referee.name);
  // 没有数字 id（或 text 为空）的场次无法与后续场次对齐，不落档。
  if (id === null || !name) return null;

  const countryCode = text(referee.countryCode);
  const country = text(referee.country);
  const imgUrl = text(referee.imgUrl);
  const leagueId = int(referee.leagueId);
  const leagueName = text(referee.leagueName);
  const statsJson = referee.stats === undefined || referee.stats === null
    ? null
    : JSON.stringify(referee.stats);
  const now = Date.now();

  getDb()
    .prepare(
      `INSERT INTO referees (id, name, country_code, country, img_url, league_id, league_name, stats_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         country_code = COALESCE(excluded.country_code, referees.country_code),
         country = COALESCE(excluded.country, referees.country),
         img_url = COALESCE(excluded.img_url, referees.img_url),
         league_id = COALESCE(excluded.league_id, referees.league_id),
         league_name = COALESCE(excluded.league_name, referees.league_name),
         stats_json = COALESCE(excluded.stats_json, referees.stats_json),
         updated_at = excluded.updated_at`,
    )
    .run(id, name, countryCode, country, imgUrl, leagueId, leagueName, statsJson, now);

  return id;
}

/**
 * 写入一场比赛的球场/裁判关联（比赛页在拿到 matchDetails 后调用；回填脚本同）。
 *
 * - 球场按「名称 + 城市」去重，重复出现（同一球场多场比赛）只更新档案；
 * - 裁判按上游 id upsert；
 * - 每一项允许为空（上游低级别联赛经常整段缺失）；
 * - 整个过程在一个事务里，`match_meta` 用 INSERT OR REPLACE 保证每场一行。
 */
export function upsertMatchMeta(
  matchId: number,
  stadium: StadiumInput | null,
  referee: RefereeInput | null,
): MatchMetaRefs {
  if (!Number.isInteger(matchId) || matchId <= 0) {
    throw new Error(`upsertMatchMeta: invalid matchId ${matchId}`);
  }

  initVenueDb();
  return transaction(() => {
    const venueId = upsertVenue(stadium);
    const refereeId = upsertReferee(referee);

    getDb()
      .prepare(
        `INSERT OR REPLACE INTO match_meta (match_id, venue_id, referee_id, updated_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(matchId, venueId, refereeId, Date.now());

    return { venueId, refereeId };
  });
}

/* ------------------------------------------------------------------ *
 * Reads
 * ------------------------------------------------------------------ */

/** 按本地 id 取球场档案；不存在返回 null。 */
export function getVenue(id: number): VenueRow | null {
  initVenueDb();
  if (!Number.isInteger(id) || id <= 0) return null;
  const row = getDb().prepare("SELECT * FROM venues WHERE id = ?").get(id);
  return row ? (row as VenueRow) : null;
}

/** 按上游裁判 id 取档案；不存在返回 null。 */
export function getReferee(id: number): RefereeRow | null {
  initVenueDb();
  if (!Number.isInteger(id) || id <= 0) return null;
  const row = getDb().prepare("SELECT * FROM referees WHERE id = ?").get(id);
  return row ? (row as RefereeRow) : null;
}

const MATCH_SELECT = `
SELECT m.id,
       m.utc_time,
       m.status,
       m.home_id,
       h.name     AS home_name,
       h.zh_name  AS home_zh_name,
       m.home_score,
       m.away_id,
       a.name     AS away_name,
       a.zh_name  AS away_zh_name,
       m.away_score,
       m.league_id,
       l.name     AS league_name,
       l.ccode    AS league_ccode
  FROM match_meta mm
  JOIN matches m ON m.id = mm.match_id
  LEFT JOIN teams h    ON h.id = m.home_id
  LEFT JOIN teams a    ON a.id = m.away_id
  LEFT JOIN leagues l  ON l.id = m.league_id
 WHERE mm.%COLUMN% = ?
 ORDER BY (m.utc_time IS NULL), m.utc_time DESC
 LIMIT ?`;

/** 这座球场关联过的比赛（时间倒序）。 */
export function listVenueMatches(venueId: number, limit = 12): VenueMatchRow[] {
  initVenueDb();
  if (!Number.isInteger(venueId) || venueId <= 0) return [];
  const sql = MATCH_SELECT.replace("%COLUMN%", "venue_id");
  return getDb().prepare(sql).all(venueId, clampLimit(limit, 12)) as VenueMatchRow[];
}

/** 这位裁判执法过的比赛（时间倒序）。 */
export function listRefereeMatches(refereeId: number, limit = 12): VenueMatchRow[] {
  initVenueDb();
  if (!Number.isInteger(refereeId) || refereeId <= 0) return [];
  const sql = MATCH_SELECT.replace("%COLUMN%", "referee_id");
  return getDb().prepare(sql).all(refereeId, clampLimit(limit, 12)) as VenueMatchRow[];
}

/** 「常驻主队」：在该球场主场出战场次最多的球队。 */
export function listVenueTeams(venueId: number, limit = 8): VenueTeamRow[] {
  initVenueDb();
  if (!Number.isInteger(venueId) || venueId <= 0) return [];
  return getDb()
    .prepare(
      `SELECT t.id,
              t.name,
              t.zh_name,
              COUNT(*) AS games
         FROM match_meta mm
         JOIN matches m ON m.id = mm.match_id
         JOIN teams t   ON t.id = m.home_id
        WHERE mm.venue_id = ?
        GROUP BY t.id
        ORDER BY games DESC, t.name ASC
        LIMIT ?`,
    )
    .all(venueId, clampLimit(limit, 8)) as VenueTeamRow[];
}

/** 本地已建档的球场数。 */
export function countVenues(): number {
  initVenueDb();
  const row = getDb().prepare("SELECT COUNT(*) AS n FROM venues").get() as { n: number };
  return row.n;
}

/** 本地已建档的裁判数。 */
export function countReferees(): number {
  initVenueDb();
  const row = getDb().prepare("SELECT COUNT(*) AS n FROM referees").get() as { n: number };
  return row.n;
}

/* ------------------------------------------------------------------ *
 * Derived stats
 * ------------------------------------------------------------------ */

/**
 * 把上游 `Referee.stats` 解析成页面要显示的几个数：
 *  - `matches`：执法场次（上游 valueType=total，取 value/total）
 *  - `yellowPerMatch` / `redPerMatch`：场均黄/红牌
 *  - `cardsPerMatch`：场均出牌（黄+红）
 *
 * 上游不同联赛字段不完全一致：有的项是 `perMatch`（value 就是场均），有的是
 * `total`（value 是总数，用 total/场次换算）；缺失项一律返回 null，页面负责隐藏。
 */
export function refereeStatsSummary(referee: RefereeRow | null): RefereeStatsSummary {
  const empty: RefereeStatsSummary = {
    matches: null,
    yellowPerMatch: null,
    redPerMatch: null,
    cardsPerMatch: null,
  };
  if (!referee?.stats_json) return empty;

  let parsed: unknown;
  try {
    parsed = JSON.parse(referee.stats_json);
  } catch {
    return empty;
  }
  if (!Array.isArray(parsed)) return empty;

  const byType = new Map<string, Record<string, unknown>>();
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const type = typeof entry.type === "string" ? entry.type : "";
    if (type) byType.set(type, entry);
  }

  const matchesEntry = byType.get("matches");
  const matches =
    num(matchesEntry?.total) ?? num(matchesEntry?.value) ?? null;

  const perMatch = (entry: Record<string, unknown> | undefined): number | null => {
    if (!entry) return null;
    const value = num(entry.value);
    const total = num(entry.total);
    // 上游两种形态：valueType=perMatch（value 就是场均）与 valueType=total
    // （value 是总数，必须除以执法场次；个别项还会额外给 total 字段）。
    if (entry.valueType === "perMatch" && value !== null) return value;
    if (entry.valueType === "total") {
      const count = total ?? value;
      return count !== null && matches !== null && matches > 0 ? count / matches : null;
    }
    if (total !== null && matches !== null && matches > 0) return total / matches;
    return value ?? null;
  };

  const yellowPerMatch = perMatch(byType.get("yellowCards"));
  const redPerMatch = perMatch(byType.get("redCards"));
  const cardsPerMatch =
    yellowPerMatch === null && redPerMatch === null
      ? null
      : (yellowPerMatch ?? 0) + (redPerMatch ?? 0);

  return { matches, yellowPerMatch, redPerMatch, cardsPerMatch };
}
