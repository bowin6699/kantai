/**
 * 联赛赛季索引的「写穿」镜像（server-only）。
 *
 * 为什么需要：`data/leagues` 的响应里带着 `allAvailableSeasons`（赛季选择器）、
 * `stats.seasonStatLinks`（每个赛季的 TournamentId = topstats 的数字 seasonId）
 * 和 `seasons`（历届冠亚军）。这些数据每次打开联赛页都免费拿到，顺手写进
 * `league_season_index` 就能让「上游临时不可用」时赛季选择器依然完整。
 *
 * 写库由调用方用 `lib/ingestThrottle.ts` 节流（同一联赛 60 秒内只写一次），
 * 这里只负责「从 payload 里安全地抠字段 + 归一化」，任何异常都吞掉 ——
 * 镜像永远只是兜底，不能影响页面。
 */

import { upsertLeagueSeasonIndex } from "./db";
import type {
  LeagueSeasonIndexSlim,
  LeagueSeasonLink,
  LeagueSeasonWinner,
} from "./db";

type Rec = Record<string, unknown>;

function asRecord(value: unknown): Rec | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Rec)
    : null;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function normTeam(value: unknown): { id: number; name: string } | null {
  const node = asRecord(value);
  if (!node) return null;
  const id = num(node.id);
  const name = text(node.name);
  if (id === null || name === null) return null;
  return { id, name };
}

/** 把 `data/leagues` 的 payload 归一化成赛季索引；结构不对就返回 null。 */
export function buildSeasonIndexMirror(payload: unknown): LeagueSeasonIndexSlim | null {
  const root = asRecord(payload);
  if (!root) return null;
  const stats = asRecord(root.stats);

  const available: string[] = [];
  if (Array.isArray(root.allAvailableSeasons)) {
    for (const value of root.allAvailableSeasons) {
      const season = text(value);
      if (season && !available.includes(season)) available.push(season);
    }
  }

  const links: LeagueSeasonLink[] = [];
  const seen = new Set<string>();
  if (stats && Array.isArray(stats.seasonStatLinks)) {
    for (const value of stats.seasonStatLinks) {
      const link = asRecord(value);
      if (!link) continue;
      const name = text(link.Name) ?? text(link.name);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      links.push({ name, seasonId: num(link.TournamentId) ?? num(link.tournamentId) ?? 0 });
    }
  }

  const winners: LeagueSeasonWinner[] = [];
  if (Array.isArray(root.seasons)) {
    for (const value of root.seasons) {
      const entry = asRecord(value);
      if (!entry) continue;
      const seasonName = text(entry.seasonName) ?? text(entry.name);
      if (!seasonName) continue;
      winners.push({
        seasonName,
        winner: normTeam(entry.winner),
        loser: normTeam(entry.runnerUp) ?? normTeam(entry.loser),
      });
    }
  }

  if (available.length === 0 && links.length === 0 && winners.length === 0) return null;
  // 上游没给 allAvailableSeasons 时，用 links 的赛季名兜底，保证选择器不为空。
  if (available.length === 0) {
    for (const link of links) available.push(link.name);
  }
  return { available, links, winners };
}

/**
 * 写穿：把 payload 里的赛季索引写进镜像。返回是否真的写了（结构不合法时 false）。
 * 调用方负责节流；这里吞掉所有异常。
 */
export function writeSeasonIndexMirror(leagueId: string | number, payload: unknown): boolean {
  try {
    const index = buildSeasonIndexMirror(payload);
    if (!index) return false;
    upsertLeagueSeasonIndex(leagueId, index);
    return true;
  } catch {
    return false;
  }
}
