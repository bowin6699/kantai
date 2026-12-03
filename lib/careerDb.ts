/**
 * 球员生涯数据本地镜像（player_career）。
 *
 * 球员页的生涯 tab 需要 `careerHistory`（逐赛季 + 逐赛事明细）、`transfers`、
 * `trophies`、`marketValues` 等数据，而上游 `data/playerData` 只保留一小段时间
 * 的缓存；上游一抖动（403 / 5xx / 断网），整个球员页就 404 了。这里把球员页
 * 每次成功取到的生涯数据压缩存进本地 SQLite，上游取不到时页面可以退化为
 * 「本地存档」继续渲染生涯表 —— 与 `lib/coachDb.ts` 的教练履历镜像同一思路。
 *
 * 设计取舍：
 *   - 建表惰性执行（第一次调用本模块函数时），老库不需要迁移，
 *     `db/schema.sql` 保持不动；
 *   - payload 不存上游原始 JSON（一名老将 18–27 KB，压缩后 2.8–4.6 KB），
 *     只保留页面真正渲染的字段，再由 `lib/careerPayload.mjs` 统一做
 *     `z1:` + base64(deflate) 编码。写入端（球员页 / seed 路由）和
 *     `scripts/seed-careers.mjs` 共用同一份编解码实现，避免格式漂移；
 *   - 读取端解码失败返回 null（页面按"没有存档"处理，不影响 404 语义）。
 */

import { getDb, type SQLInputValue } from "./db";
import {
  careerPayloadJsonBytes as jsonBytesRaw,
  decodeCareerPayload as decodeRaw,
  encodeCareerPayload as encodeRaw,
  slimCareer as slimRaw,
} from "./careerPayload.mjs";

/* ------------------------------------------------------------------ *
 * 表结构
 * ------------------------------------------------------------------ */

export const PLAYER_CAREER_DDL = `
CREATE TABLE IF NOT EXISTS player_career (
  player_id  INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL,
  payload    TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
)`;

const SQL_UPSERT_PLAYER_CAREER = `
INSERT INTO player_career (player_id, name, payload, updated_at)
VALUES (?, ?, ?, ?)
ON CONFLICT(player_id) DO UPDATE SET
  name       = excluded.name,
  payload    = excluded.payload,
  updated_at = excluded.updated_at`;

const SQL_SELECT_PLAYER_CAREER = `SELECT * FROM player_career WHERE player_id = ?`;
const SQL_SELECT_PLAYER_CAREER_EXISTS = `SELECT 1 AS one FROM player_career WHERE player_id = ?`;
const SQL_SELECT_PLAYER_CAREER_UPDATED_AT = `SELECT updated_at FROM player_career WHERE player_id = ?`;
const SQL_COUNT_PLAYER_CAREERS = `SELECT COUNT(*) AS n FROM player_career`;
const SQL_PLAYER_CAREER_STATS = `
SELECT COUNT(*)              AS n,
       AVG(length(payload))  AS avg_bytes,
       MAX(length(payload))  AS max_bytes,
       SUM(length(payload))  AS total_bytes
FROM player_career`;
const SQL_DELETE_ALL_PLAYER_CAREERS = `DELETE FROM player_career`;

/* ------------------------------------------------------------------ *
 * 惰性建表
 * ------------------------------------------------------------------ */

let careerTablesReady = false;

/** 建表只跑一次（同一进程内）；HMR / 多 bundle 重复执行也幂等。 */
function ensureCareerTables(): void {
  if (careerTablesReady) return;
  getDb().exec(PLAYER_CAREER_DDL);
  careerTablesReady = true;
}

/* ------------------------------------------------------------------ *
 * 内部小工具（db.ts 的 prepare/one 是私有的，这里按同样方式实现）
 * ------------------------------------------------------------------ */

function one<T>(sql: string, ...params: SQLInputValue[]): T | null {
  const row = getDb().prepare(sql).get(...params);
  return row === undefined ? null : (row as T);
}

function isId(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0;
}

/* ------------------------------------------------------------------ *
 * payload 类型与编解码
 *
 * 结构与 `components/player/types.ts` 里页面实际消费的类型保持一致，
 * 兜底页可以直接把 payload 拼回 `PlayerDataExt`，不需要再做一层映射。
 * ------------------------------------------------------------------ */

/** 存档里的一场转会（页面兜底时渲染"转会记录"用）。 */
export interface CareerTransfer {
  fromClub?: string;
  fromClubId?: number;
  toClub?: string;
  toClubId?: number;
  transferDate?: string;
  feeText?: string;
  onLoan?: boolean;
}

/** `player_career.payload` 解码后的结构（只含渲染用到的字段）。 */
export interface CareerPayload {
  v?: number;
  careerHistory?: {
    careerItems?: Record<
      string,
      {
        teamEntries?: {
          teamId?: number;
          team?: string;
          startDate?: string;
          endDate?: string;
          active?: boolean;
          appearances?: string;
          goals?: string;
          transferType?: { text?: string } | null;
        }[];
        seasonEntries?: {
          seasonName?: string;
          teamId?: number;
          team?: string;
          appearances?: string;
          goals?: string;
          assists?: string;
          rating?: { rating?: string | null } | null;
          tournamentStats?: {
            leagueName?: string;
            appearances?: string;
            goals?: string;
            assists?: string;
            rating?: { rating?: string | null } | null;
          }[];
        }[];
      }
    >;
  };
  statSeasons?: {
    seasonName?: string;
    tournaments?: { name?: string; tournamentId?: number }[];
  }[];
  transfers?: CareerTransfer[];
  trophies?: {
    playerTrophies?: {
      teamName?: string;
      teamId?: number;
      ccode?: string;
      tournaments?: {
        leagueName?: string;
        seasonsWon?: string[];
        seasonsRunnerUp?: string[];
      }[];
    }[];
    coachTrophies?: {
      teamName?: string;
      teamId?: number;
      ccode?: string;
      tournaments?: {
        leagueName?: string;
        seasonsWon?: string[];
        seasonsRunnerUp?: string[];
      }[];
    }[];
  };
  primaryTeam?: { teamId?: number; teamName?: string };
  positionDescription?: {
    primaryPosition?: { label?: string; key?: string };
    positions?: {
      strPos?: { label?: string; key?: string };
      occurences?: number;
      occurrences?: number;
      isMainPosition?: boolean;
    }[];
  };
  isCaptain?: boolean;
  playerInformation?: {
    title?: string;
    value?: { fallback?: unknown; dateValue?: string; numberValue?: number };
  }[];
  marketValues?: { values?: { date?: string; value?: number }[] };
}

/** 上游 `playerData` → 存档 payload（字段级裁剪，不抛错）。 */
export function slimCareer(playerData: unknown): CareerPayload {
  return slimRaw(playerData) as CareerPayload;
}

/** 存档 payload → `player_career.payload`（`z1:` + base64(deflate)）。 */
export function encodeCareerPayload(payload: CareerPayload): string {
  return encodeRaw(payload);
}

/** `player_career.payload` → 存档 payload；损坏 / 未知格式返回 null。 */
export function decodeCareerPayload(payload: string): CareerPayload | null {
  return decodeRaw(payload) as CareerPayload | null;
}

/** payload 解码后的 JSON 明文大小（诊断用，不是入库大小）。 */
export function careerPayloadJsonBytes(payload: CareerPayload): number {
  return jsonBytesRaw(payload);
}

/* ------------------------------------------------------------------ *
 * 写入
 * ------------------------------------------------------------------ */

/**
 * 写入 / 覆盖一名球员的生涯存档。
 *
 * 入参 `payload` 是已经编码好的字符串（`encodeCareerPayload(slimCareer(p))`），
 * 校验在边界完成：非法 id / 空 payload 直接忽略，返回 false。
 *
 * @returns 是否写入成功。
 */
export function upsertPlayerCareer(playerId: number, name: string, payload: string): boolean {
  if (!isId(playerId)) return false;
  if (typeof payload !== "string" || payload.length === 0) return false;
  const safeName = typeof name === "string" && name.trim() ? name.trim() : String(playerId);

  ensureCareerTables();
  getDb()
    .prepare(SQL_UPSERT_PLAYER_CAREER)
    .run(playerId, safeName, payload, Date.now());
  return true;
}

/* ------------------------------------------------------------------ *
 * 读取 / 运维
 * ------------------------------------------------------------------ */

export interface PlayerCareerRow {
  player_id: number;
  name: string;
  payload: string;
  updated_at: number;
}

/** 页面兜底用的存档：payload 已解码。 */
export interface PlayerCareerRecord {
  playerId: number;
  name: string;
  payload: CareerPayload;
  updatedAt: number;
  /** 入库 payload 的字符数（`length(payload)`）。 */
  size: number;
}

/** 是否已有该球员的存档（seed 路由 / 脚本断点续跑用）。 */
export function hasPlayerCareer(playerId: number): boolean {
  if (!isId(playerId)) return false;
  ensureCareerTables();
  return one<{ one: number }>(SQL_SELECT_PLAYER_CAREER_EXISTS, playerId) !== null;
}

/**
 * 存档是否需要刷新：没有记录，或比 `maxAgeMs` 更旧。
 *
 * 球员页是逐请求渲染的（force-dynamic），不加这道闸每打开一次球员页就写一次
 * payload；存档本身按上游 `revalidate: 3600` 的节奏更新，默认 6 小时足够。
 */
export function needsCareerRefresh(playerId: number, maxAgeMs = 6 * 60 * 60 * 1000): boolean {
  if (!isId(playerId)) return false;
  ensureCareerTables();
  const row = one<{ updated_at: number }>(SQL_SELECT_PLAYER_CAREER_UPDATED_AT, playerId);
  if (!row) return true;
  return Date.now() - row.updated_at > maxAgeMs;
}

/** 读一名球员的生涯存档；没有 / 解码失败返回 null。 */
export function getPlayerCareer(playerId: number): PlayerCareerRecord | null {
  if (!isId(playerId)) return null;
  ensureCareerTables();
  const row = one<PlayerCareerRow>(SQL_SELECT_PLAYER_CAREER, playerId);
  if (!row) return null;
  const payload = decodeCareerPayload(row.payload);
  if (!payload) return null;
  return {
    playerId: row.player_id,
    name: row.name,
    payload,
    updatedAt: row.updated_at,
    size: row.payload.length,
  };
}

/** 已镜像的球员数（页面 / 脚本 / 运维诊断用）。 */
export function countPlayerCareers(): number {
  ensureCareerTables();
  return one<{ n: number }>(SQL_COUNT_PLAYER_CAREERS)?.n ?? 0;
}

/** 入库规模统计：条数 / 平均 payload 字符数 / 最大 / 合计。 */
export function playerCareerStats(): {
  count: number;
  avgBytes: number;
  maxBytes: number;
  totalBytes: number;
} {
  ensureCareerTables();
  const row = one<{ n: number; avg_bytes: number | null; max_bytes: number | null; total_bytes: number | null }>(
    SQL_PLAYER_CAREER_STATS,
  );
  return {
    count: row?.n ?? 0,
    avgBytes: Math.round((row?.avg_bytes ?? 0) * 10) / 10,
    maxBytes: row?.max_bytes ?? 0,
    totalBytes: row?.total_bytes ?? 0,
  };
}

/** 清空全部存档（回滚 / 压测用），返回删除条数。 */
export function deleteAllPlayerCareers(): number {
  ensureCareerTables();
  const result = getDb().prepare(SQL_DELETE_ALL_PLAYER_CAREERS).run();
  return Number(result.changes) || 0;
}
