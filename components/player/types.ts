/**
 * 球员页本地扩展类型。
 *
 * `components/team/types.ts` 的 `PlayerData` 只覆盖了概览所需的字段，
 * 这里按实测 payload（2026-11-11）补齐 `firstSeasonStats` / `mainLeague` /
 * `seasonEntries` / `occurences` 等，不去改 `components/team/`（该目录只读复用）。
 */
import type { PlayerData, TrophyTeam } from "@/components/team/types";

export interface KeyStatValue {
  title?: string;
  localizedTitleId?: string;
  value?: number | string;
}

export interface MainLeagueStats {
  leagueId?: number;
  leagueName?: string;
  season?: string;
  stats?: KeyStatValue[] | null;
}

/** 注意：上游把 occurrences 拼成了 `occurences` */
export interface PositionOccurrence {
  strPos?: { label?: string; key?: string };
  strPosShort?: { label?: string; key?: string };
  occurences?: number;
  occurrences?: number;
  isMainPosition?: boolean;
}

export interface InjuryInformation {
  name?: string;
  key?: string;
  expectedReturn?: { expectedReturnFallback?: string; expectedReturnDate?: string };
  lastUpdated?: { utcTime?: string };
}

export interface StatItem {
  localizedTitleId?: string;
  title?: string;
  statValue?: string;
  per90?: number;
  percentileRank?: number;
  percentileRankPer90?: number;
  statFormat?: string;
}

export interface StatGroup {
  display?: string;
  title?: string;
  localizedTitleId?: string;
  items?: StatItem[];
}

export interface StatsSection {
  items?: StatGroup[];
}

export interface Shot {
  x?: number;
  y?: number;
  expectedGoals?: number;
  eventType?: string;
  shotType?: string;
  situation?: string;
  min?: number;
  playerName?: string;
  matchId?: number;
}

export interface HeatPoint {
  x?: number;
  y?: number;
}

export interface FirstSeasonStats {
  statsSection?: StatsSection | null;
  shotmap?: Shot[] | null;
  keeperShotmap?: Shot[] | null;
  heatmap?: { coordinates?: HeatPoint[] } | null;
}

export interface TournamentStat {
  leagueId?: number;
  leagueName?: string;
  seasonName?: string;
  appearances?: string;
  goals?: string;
  assists?: string;
  rating?: { rating?: string | null } | null;
}

export interface SeasonEntry {
  seasonName?: string;
  teamId?: number;
  team?: string;
  appearances?: string;
  goals?: string;
  assists?: string;
  rating?: { rating?: string | null } | null;
  tournamentStats?: TournamentStat[];
}

export interface TeamEntry {
  teamId?: number;
  team?: string;
  /** 上游实测两种形态：ISO 字符串 或 毫秒时间戳（如 1725148800000） */
  startDate?: string | number | null;
  endDate?: string | number | null;
  active?: boolean;
  appearances?: string | null;
  goals?: string | null;
  assists?: string | null;
  transferType?: { text?: string; localizationKey?: string } | null;
}

export interface CareerGroup {
  teamEntries?: TeamEntry[];
  seasonEntries?: SeasonEntry[];
}

export interface MarketValue {
  date?: string;
  value?: number;
  currency?: string;
}

/** 球员特性对比（`playerData.traits`）：value 是 0–1 的百分位 */
export interface PlayerTraitsData {
  key?: string;
  title?: string;
  items?: { key?: string; title?: string; value?: number }[];
}

export type PlayerDataExt = Omit<PlayerData, "marketValues" | "careerHistory"> & {
  mainLeague?: MainLeagueStats | null;
  injuryInformation?: InjuryInformation | null;
  marketValues?: { values?: MarketValue[] } | null;
  careerHistory?: { careerItems?: Record<string, CareerGroup> } | null;
  firstSeasonStats?: FirstSeasonStats | null;
  traits?: PlayerTraitsData | null;
};

export type TrophyRows = {
  name: string;
  count: number;
  seasons: string[];
  clubs: string[];
}[];

export type TrophyList = TrophyTeam[];
