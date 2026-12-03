/**
 * 教练履历本地镜像（coaches / coach_seasons）。
 *
 * 教练独立页 `/coach/[id]` 只读本地库，不去上游取数：一次球队页请求就能拿到
 * 该队整条 `overview.coachHistory`（含每名教练每赛季的胜平负），顺手落库之后
 * 教练页在任何球队页被浏览过之后都能离线渲染。教练页本身不做惰性回填，
 * 冷数据由 `scripts/seed-coaches.mjs` 批量补齐。
 *
 * 设计取舍：
 *   - 教练是按赛季、按球队出现的，同一名教练可以在不同球队、同一球队不同赛季
 *     重复出现，所以 `coach_seasons` 的主键是 (coach_id, team_id, season)，
 *     而不是 (coach_id, season)；
 *   - 上游 `coachHistory` 里没有教练国籍，只有当前教练（`lastLineupStats.coach`）
 *     带 `countryCode / countryName`；能匹配上当前教练 id 时才写入国籍，其余留空，
 *     读取侧用 null 表示"未知"，不存英文兜底值；
 *   - 建表惰性执行（第一次调用本模块函数时），与 `lib/db.ts` 里 `league_seasons`
 *     的做法一致：老库不需要迁移，`db/schema.sql` 保持不动。
 */

import { getDb, getTeam, transaction, type SQLInputValue } from "./db";

/* ------------------------------------------------------------------ *
 * 表结构
 * ------------------------------------------------------------------ */

const SQL_CREATE_COACH_TABLES = `
CREATE TABLE IF NOT EXISTS coaches (
  id           INTEGER PRIMARY KEY,
  name         TEXT    NOT NULL,
  country_code TEXT,
  country      TEXT,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS coach_seasons (
  coach_id    INTEGER NOT NULL,
  team_id     INTEGER NOT NULL,
  team_name   TEXT,
  season      TEXT    NOT NULL,
  league_id   INTEGER,
  league_name TEXT,
  win         INTEGER,
  draw        INTEGER,
  loss        INTEGER,
  ppg         REAL,
  win_pct     REAL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (coach_id, team_id, season)
);

CREATE INDEX IF NOT EXISTS idx_coach_seasons_team ON coach_seasons(team_id);
`;

/* ------------------------------------------------------------------ *
 * SQL
 * ------------------------------------------------------------------ */

const SQL_UPSERT_COACH = `
INSERT INTO coaches (id, name, country_code, country, updated_at)
VALUES (?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  name         = excluded.name,
  country_code = COALESCE(excluded.country_code, coaches.country_code),
  country      = COALESCE(excluded.country, coaches.country),
  updated_at   = excluded.updated_at`;

const SQL_UPSERT_COACH_SEASON = `
INSERT INTO coach_seasons
  (coach_id, team_id, team_name, season, league_id, league_name,
   win, draw, loss, ppg, win_pct, updated_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(coach_id, team_id, season) DO UPDATE SET
  team_name   = COALESCE(excluded.team_name, coach_seasons.team_name),
  league_id   = COALESCE(excluded.league_id, coach_seasons.league_id),
  league_name = COALESCE(excluded.league_name, coach_seasons.league_name),
  win         = COALESCE(excluded.win, coach_seasons.win),
  draw        = COALESCE(excluded.draw, coach_seasons.draw),
  loss        = COALESCE(excluded.loss, coach_seasons.loss),
  ppg         = COALESCE(excluded.ppg, coach_seasons.ppg),
  win_pct     = COALESCE(excluded.win_pct, coach_seasons.win_pct),
  updated_at  = excluded.updated_at`;

const SQL_SELECT_COACH = `SELECT * FROM coaches WHERE id = ?`;

const SQL_SELECT_COACH_SEASONS = `
SELECT * FROM coach_seasons
WHERE coach_id = ?
ORDER BY season DESC, team_name ASC, team_id ASC`;

const SQL_SELECT_COACH_TEAMS = `
SELECT team_id,
       MAX(team_name)  AS team_name,
       MIN(season)     AS first_season,
       MAX(season)     AS last_season,
       COUNT(*)        AS seasons
FROM coach_seasons
WHERE coach_id = ?
GROUP BY team_id
ORDER BY last_season DESC, seasons DESC, team_id ASC`;

const SQL_COUNT_COACHES = `SELECT COUNT(*) AS n FROM coaches`;
const SQL_COUNT_COACH_SEASONS = `SELECT COUNT(*) AS n FROM coach_seasons`;

/* ------------------------------------------------------------------ *
 * 惰性建表
 * ------------------------------------------------------------------ */

let coachTablesReady = false;

/** 建表只跑一次（同一进程内）；HMR / 多 bundle 重复执行也幂等。 */
function ensureCoachTables(): void {
  if (coachTablesReady) return;
  getDb().exec(SQL_CREATE_COACH_TABLES);
  coachTablesReady = true;
}

/* ------------------------------------------------------------------ *
 * 内部小工具（db.ts 的 prepare/one 是私有的，这里按同样方式实现）
 * ------------------------------------------------------------------ */

function one<T>(sql: string, ...params: SQLInputValue[]): T | null {
  const row = getDb().prepare(sql).get(...params);
  return row === undefined ? null : (row as T);
}

function all<T>(sql: string, ...params: SQLInputValue[]): T[] {
  return getDb().prepare(sql).all(...params) as T[];
}

/** 上游数字字段可能是 `undefined` / `null` / `NaN`，统一收敛成 number | null。 */
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function isId(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0;
}

/* ------------------------------------------------------------------ *
 * 行类型
 * ------------------------------------------------------------------ */

export interface CoachRow {
  id: number;
  name: string;
  country_code: string | null;
  country: string | null;
  updated_at: number;
}

export interface CoachSeasonRow {
  coach_id: number;
  team_id: number;
  team_name: string | null;
  season: string;
  league_id: number | null;
  league_name: string | null;
  win: number | null;
  draw: number | null;
  loss: number | null;
  ppg: number | null;
  win_pct: number | null;
  updated_at: number;
}

/**
 * `overview.coachHistory[]` 的一行（上游字段名），额外允许带
 * `countryCode / country`：调用方可以拿 `lastLineupStats.coach` 补齐当前教练国籍，
 * 校验和映射在本模块内完成，调用方不必先转换。
 */
export interface CoachHistoryRow {
  id?: number | null;
  name?: string | null;
  season?: string | null;
  leagueId?: number | null;
  leagueName?: string | null;
  win?: number | null;
  draw?: number | null;
  loss?: number | null;
  pointsPerGame?: number | null;
  winPercentage?: number | null;
  countryCode?: string | null;
  country?: string | null;
}

/** 某个教练执教过的球队（按最后一次执教时间倒序）。 */
export interface CoachTeamRow {
  team_id: number;
  team_name: string | null;
  first_season: string;
  last_season: string;
  seasons: number;
}

/* ------------------------------------------------------------------ *
 * 写入
 * ------------------------------------------------------------------ */

/**
 * 把一支球队的 `overview.coachHistory` 写进本地库。
 *
 * 入参就是上游原样数组（防御性过滤掉缺 id / name / season 的行）；
 * 同一个 (教练, 球队, 赛季) 重复写入是覆盖，不是追加。
 *
 * @returns 实际写入的 `coach_seasons` 行数（`coaches` 行数不会超过它）。
 */
export function upsertTeamCoachHistory(
  teamId: number,
  history: readonly CoachHistoryRow[] | null | undefined,
): number {
  if (!isId(teamId)) return 0;

  const rows: CoachHistoryRow[] = [];
  for (const item of history ?? []) {
    if (!isId(item?.id) || !str(item.name) || !str(item.season)) continue;
    rows.push(item);
  }
  if (rows.length === 0) return 0;

  ensureCoachTables();

  const teamName = getTeam(teamId)?.name ?? null;
  const updatedAt = Date.now();

  const upsertCoach = getDb().prepare(SQL_UPSERT_COACH);
  const upsertSeason = getDb().prepare(SQL_UPSERT_COACH_SEASON);

  return transaction(() => {
    for (const row of rows) {
      const coachId = row.id as number;
      const countryCode = str(row.countryCode);
      const country = str(row.country);

      upsertCoach.run(coachId, str(row.name), countryCode, country, updatedAt);
      upsertSeason.run(
        coachId,
        teamId,
        teamName,
        str(row.season),
        num(row.leagueId),
        str(row.leagueName),
        num(row.win),
        num(row.draw),
        num(row.loss),
        num(row.pointsPerGame),
        num(row.winPercentage),
        updatedAt,
      );
    }
    return rows.length;
  });
}

/* ------------------------------------------------------------------ *
 * 读取
 * ------------------------------------------------------------------ */

/** 教练档案；库里没有这个人时返回 null（页面据此 404）。 */
export function getCoach(id: number): CoachRow | null {
  if (!isId(id)) return null;
  ensureCoachTables();
  return one<CoachRow>(SQL_SELECT_COACH, id);
}

/** 该教练的全部执教赛季（新赛季在前）。 */
export function listCoachSeasons(coachId: number): CoachSeasonRow[] {
  if (!isId(coachId)) return [];
  ensureCoachTables();
  return all<CoachSeasonRow>(SQL_SELECT_COACH_SEASONS, coachId);
}

/** 该教练执教过的球队汇总（最后一次执教时间倒序）。 */
export function listCoachTeams(coachId: number): CoachTeamRow[] {
  if (!isId(coachId)) return [];
  ensureCoachTables();
  return all<CoachTeamRow>(SQL_SELECT_COACH_TEAMS, coachId);
}

/** 已镜像的教练人数（脚本 / 运维诊断用）。 */
export function countCoaches(): number {
  ensureCoachTables();
  return one<{ n: number }>(SQL_COUNT_COACHES)?.n ?? 0;
}

/** 已镜像的教练-球队-赛季行数（脚本 / 运维诊断用）。 */
export function countCoachSeasons(): number {
  ensureCoachTables();
  return one<{ n: number }>(SQL_COUNT_COACH_SEASONS)?.n ?? 0;
}
