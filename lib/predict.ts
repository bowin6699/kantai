/**
 * 赛前预测 —— Elo + 泊松混合模型，全部用本地 SQLite 里的历史赛果自算。
 *
 * 设计要点：
 * - 只读 `matches` 表里已完赛（status='FT' 且有比分）且开球时间 <= asOf 的比赛，
 *   避免把「未来赛果」泄漏进模型；
 * - 时间衰减：越久远的比赛权重越低，半衰期 365 天（w = 0.5 ^ (ageDays/365)）；
 * - 联赛基线：带 40 场先验向全局场均进球平滑；联赛权重 < 20 场直接退回全局；
 * - 球队强度：按所在联赛基线归一化，分别累计主场/客场的进攻（进球）与防守（失球），
 *   带 4 场收缩伪计数，避免小样本极端值；
 * - Elo：K=20、初始 1500、主场 +60，按时间顺序逐场更新（不衰减）；
 * - 预测：两支球队的「主导联赛」相同则用该联赛基线，否则取双方基线均值；
 *   λ主 = 联赛主队基线 × 主队主场进攻 × 客队客场防守，
 *   λ客 = 联赛客队基线 × 客队客场进攻 × 主队主场防守；
 *   独立泊松分布（0..10 球）给出胜平负、最可能比分、大/小 2.5 球；
 * - 最终概率 = 0.65 × 泊松 + 0.35 × Elo，再归一化。
 *
 * 纯计算部分（predictWithModel）不碰数据库，方便离线校验与单测。
 * 性能：模型构建一次约几百毫秒，之后在进程内缓存 10 分钟（数据版本变化会立即失效）；
 * 单场结果也按「matchId + 数据版本」缓存，热请求为亚毫秒级。
 *
 * 注意：这里算的是统计模型，不是官方预测，界面与接口都标注「模型预测，仅供参考」。
 */

import { getDb, getMatch } from "@/lib/db";
import type { MatchRow } from "@/lib/db";

/** 所有对外展示/返回都必须带上的免责声明。 */
export const PREDICTION_DISCLAIMER = "模型预测，仅供参考";

/** 模型参数（页面/脚本/文档引用的唯一来源）。 */
export const PREDICT_PARAMS = {
  model: "elo-poisson-v1",
  /** 时间衰减半衰期（天）。 */
  halfLifeDays: 365,
  /** Elo 初始分。 */
  eloInitial: 1500,
  /** Elo 每场 K 值。 */
  eloK: 20,
  /** Elo 主场加成（分）。 */
  homeAdvantage: 60,
  /** 球队攻防强度的收缩伪场次（先验比率 1.0）。 */
  shrinkMatches: 4,
  /** 最终概率中 Elo 的权重（泊松占 1 - 该值）。 */
  blendElo: 0.35,
  /** 泊松矩阵截断（每队最多 10 球）。 */
  poissonMaxGoals: 10,
  /** 上下文中未使用的字段保持最小化，见下方常量。 */
} as const;

const DAY_MS = 86_400_000;
const HALF_LIFE_DAYS = PREDICT_PARAMS.halfLifeDays;
const ELO_INITIAL = PREDICT_PARAMS.eloInitial;
const ELO_K = PREDICT_PARAMS.eloK;
const HOME_ADVANTAGE = PREDICT_PARAMS.homeAdvantage;
const SHRINK_MATCHES = PREDICT_PARAMS.shrinkMatches;
const BLEND_ELO = PREDICT_PARAMS.blendElo;
const POISSON_MAX_GOALS = PREDICT_PARAMS.poissonMaxGoals;

const LEAGUE_PRIOR_WEIGHT = 40;
const LEAGUE_MIN_WEIGHT = 20;
const LAMBDA_HOME_MIN = 0.2;
const LAMBDA_HOME_MAX = 4.2;
const LAMBDA_AWAY_MIN = 0.18;
const LAMBDA_AWAY_MAX = 4.2;
const ELO_DRAW_BASE = 0.28;
const ELO_DRAW_SLOPE = 0.13;
const ELO_DRAW_MIN = 0.16;
const MIN_TEAM_WEIGHT = 1;
const MODEL_TTL_MS = 10 * 60 * 1000;
const MAX_CACHED_PREDICTIONS = 256;

/* ------------------------------------------------------------------ *
 * 类型
 * ------------------------------------------------------------------ */

/** 已完赛且比分有效的比赛（模型输入）。 */
export interface CompletedMatch {
  id: number;
  leagueId: number | null;
  utcTime: string;
  /** utc_time 的毫秒时间戳，加载时解析一次，避免反复 Date.parse。 */
  utcMs: number;
  homeId: number;
  awayId: number;
  homeScore: number;
  awayScore: number;
}

export interface LeagueGoalBase {
  home: number;
  away: number;
}

export interface LeagueStat {
  weight: number;
  homeGoals: number;
  awayGoals: number;
}

/** 单支球队的攻防强度（相对联赛平均的比率，1.0 为平均）。 */
export interface TeamStat {
  weight: number;
  homeWeight: number;
  awayWeight: number;
  homeAttack: number;
  homeDefense: number;
  awayAttack: number;
  awayDefense: number;
  /** 历史比赛权重最大的联赛（teams.league_id 不可靠，不能用）。 */
  dominantLeague: number | null;
  dominantLeagueWeight: number;
}

export interface PredictModel {
  /** 模型看到的截止时间（毫秒）。 */
  asOf: number;
  /** 数据版本（行数 + 最新 updated_at），缓存失效用。 */
  version: string;
  /** 参与训练的比赛场次。 */
  sampleSize: number;
  /** 构建耗时（毫秒，含数据库读取）。 */
  buildMs: number;
  global: LeagueGoalBase;
  leagues: Map<number, LeagueStat>;
  teams: Map<number, TeamStat>;
  elo: Map<number, number>;
}

export interface TopScoreline {
  home: number;
  away: number;
  probability: number;
}

/** 接口/面板使用的预测结果；概率均为 0..1。 */
export interface Prediction {
  matchId: number;
  leagueId: number | null;
  utcTime: string | null;
  homeTeamId: number;
  awayTeamId: number;
  homeWin: number;
  draw: number;
  awayWin: number;
  /** 概率最高的 3 个比分。 */
  topScorelines: TopScoreline[];
  over25: number;
  under25: number;
  expectedGoals: { home: number; away: number };
  elo: { home: number; away: number; difference: number };
  sampleSize: number;
  generatedAt: string;
  disclaimer: string;
}

export type PredictionFailureReason =
  | "match_not_found"
  | "match_started"
  | "match_cancelled"
  | "invalid_match"
  | "insufficient_data";

export type PredictionOutcome =
  | { ok: true; prediction: Prediction }
  | { ok: false; reason: PredictionFailureReason };

interface RawCompletedRow {
  id: number;
  leagueId: number | null;
  utcTime: string | null;
  homeId: number | null;
  awayId: number | null;
  homeScore: number | null;
  awayScore: number | null;
}

interface VersionRow {
  total: number | null;
  latest: number | null;
}

interface TeamAccumulator {
  weight: number;
  homeWeight: number;
  awayWeight: number;
  homeAttackSum: number;
  homeDefenseSum: number;
  awayAttackSum: number;
  awayDefenseSum: number;
  leagues: Map<number, number>;
}

/* ------------------------------------------------------------------ *
 * 数据库读取
 * ------------------------------------------------------------------ */

/**
 * 读取所有「已完赛且有比分」的比赛，按开球时间升序（Elo 需要时间顺序）。
 * 只做读取和字段整理，不做任何模型计算。
 */
export function loadCompletedMatches(): CompletedMatch[] {
  const rows = getDb()
    .prepare(
      `SELECT id, league_id AS leagueId, utc_time AS utcTime, home_id AS homeId,
              away_id AS awayId, home_score AS homeScore, away_score AS awayScore
         FROM matches
        WHERE status = 'FT'
          AND home_score IS NOT NULL AND away_score IS NOT NULL
          AND utc_time IS NOT NULL
          AND home_id IS NOT NULL AND away_id IS NOT NULL`,
    )
    .all() as unknown as RawCompletedRow[];

  const out: CompletedMatch[] = [];
  for (const row of rows) {
    if (row.utcTime == null || row.homeId == null || row.awayId == null) continue;
    const utcMs = Date.parse(row.utcTime);
    if (!Number.isFinite(utcMs)) continue;
    out.push({
      id: row.id,
      leagueId: row.leagueId,
      utcTime: row.utcTime,
      utcMs,
      homeId: row.homeId,
      awayId: row.awayId,
      homeScore: row.homeScore ?? 0,
      awayScore: row.awayScore ?? 0,
    });
  }
  // SQL 已按 utc_time 升序；这里再按毫秒排一次，跨格式/时区也稳妥。
  out.sort((a, b) => a.utcMs - b.utcMs || a.id - b.id);
  return out;
}

/** 数据版本：已完赛比赛数 + 最新更新时间。数据一变缓存立即失效。 */
export function datasetVersion(): string {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS total, COALESCE(MAX(updated_at), 0) AS latest
         FROM matches
        WHERE status = 'FT' AND home_score IS NOT NULL AND away_score IS NOT NULL`,
    )
    .get() as unknown as VersionRow | undefined;
  return `${row?.total ?? 0}:${row?.latest ?? 0}`;
}

/* ------------------------------------------------------------------ *
 * 纯计算
 * ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

/** 时间衰减：半衰期 365 天，指数衰减。 */
function decayWeight(matchMs: number, asOf: number): number {
  const ageDays = Math.max(0, asOf - matchMs) / DAY_MS;
  return Math.pow(0.5, ageDays / HALF_LIFE_DAYS);
}

/**
 * 联赛进球基线；样本不足 20 场的小联赛退回全局基线。
 * 40 场先验向全局均值平滑，防止赛季初联赛数据抖动。
 */
function leagueBaseline(
  leagues: Map<number, LeagueStat>,
  global: LeagueGoalBase,
  leagueId: number | null,
): LeagueGoalBase {
  if (leagueId != null) {
    const league = leagues.get(leagueId);
    if (league && league.weight >= LEAGUE_MIN_WEIGHT) {
      const total = league.weight + LEAGUE_PRIOR_WEIGHT;
      return {
        home: (league.homeGoals + LEAGUE_PRIOR_WEIGHT * global.home) / total,
        away: (league.awayGoals + LEAGUE_PRIOR_WEIGHT * global.away) / total,
      };
    }
  }
  return global;
}

/** 泊松分布 0..maxGoals 的概率质量函数。 */
function poissonPmf(lambda: number, maxGoals: number): number[] {
  const pmf = new Array<number>(maxGoals + 1);
  pmf[0] = Math.exp(-lambda);
  for (let k = 1; k <= maxGoals; k++) {
    pmf[k] = (pmf[k - 1] * lambda) / k;
  }
  return pmf;
}

/**
 * 用历史比赛构建模型。纯函数：不读数据库，方便脚本回测/复用同一份数据。
 */
export function buildModelFromMatches(
  asOf: number,
  rows: CompletedMatch[],
  version: string,
): PredictModel {
  // 第一遍：全局 + 各联赛的加权进球基线。
  const leagues = new Map<number, LeagueStat>();
  const playable: CompletedMatch[] = [];
  let globalHomeGoals = 0;
  let globalAwayGoals = 0;
  let globalWeight = 0;

  for (const row of rows) {
    if (row.utcMs > asOf) break; // rows 已按时间升序，后面的都还没发生
    const weight = decayWeight(row.utcMs, asOf);
    if (weight <= 0) continue;
    playable.push(row);
    globalHomeGoals += row.homeScore * weight;
    globalAwayGoals += row.awayScore * weight;
    globalWeight += weight;
    if (row.leagueId != null) {
      let league = leagues.get(row.leagueId);
      if (!league) {
        league = { weight: 0, homeGoals: 0, awayGoals: 0 };
        leagues.set(row.leagueId, league);
      }
      league.weight += weight;
      league.homeGoals += row.homeScore * weight;
      league.awayGoals += row.awayScore * weight;
    }
  }

  const global: LeagueGoalBase = {
    home: globalWeight > 0 ? globalHomeGoals / globalWeight : 1.5,
    away: globalWeight > 0 ? globalAwayGoals / globalWeight : 1.2,
  };

  // 第二遍：按各场所在联赛基线归一化，累计每队主场/客场攻防；同时更新 Elo。
  const accumulators = new Map<number, TeamAccumulator>();
  const elo = new Map<number, number>();

  const accumulatorFor = (teamId: number): TeamAccumulator => {
    let acc = accumulators.get(teamId);
    if (!acc) {
      acc = {
        weight: 0,
        homeWeight: 0,
        awayWeight: 0,
        homeAttackSum: 0,
        homeDefenseSum: 0,
        awayAttackSum: 0,
        awayDefenseSum: 0,
        leagues: new Map<number, number>(),
      };
      accumulators.set(teamId, acc);
    }
    return acc;
  };
  const eloFor = (teamId: number): number => elo.get(teamId) ?? ELO_INITIAL;

  for (const row of playable) {
    const weight = decayWeight(row.utcMs, asOf);
    const base = leagueBaseline(leagues, global, row.leagueId);
    const home = accumulatorFor(row.homeId);
    const away = accumulatorFor(row.awayId);

    home.weight += weight;
    home.homeWeight += weight;
    home.homeAttackSum += weight * (row.homeScore / base.home);
    home.homeDefenseSum += weight * (row.awayScore / base.away);

    away.weight += weight;
    away.awayWeight += weight;
    away.awayAttackSum += weight * (row.awayScore / base.away);
    away.awayDefenseSum += weight * (row.homeScore / base.home);

    if (row.leagueId != null) {
      home.leagues.set(row.leagueId, (home.leagues.get(row.leagueId) ?? 0) + weight);
      away.leagues.set(row.leagueId, (away.leagues.get(row.leagueId) ?? 0) + weight);
    }

    // Elo：主队预期得分包含主场加成。
    const eloHome = eloFor(row.homeId);
    const eloAway = eloFor(row.awayId);
    const expectedHome = 1 / (1 + Math.pow(10, -((eloHome + HOME_ADVANTAGE) - eloAway) / 400));
    const actualHome = row.homeScore > row.awayScore ? 1 : row.homeScore < row.awayScore ? 0 : 0.5;
    const delta = ELO_K * (actualHome - expectedHome);
    elo.set(row.homeId, eloHome + delta);
    elo.set(row.awayId, eloAway - delta);
  }

  // 收缩到 1.0 先验：样本少时更接近联赛平均。
  const teams = new Map<number, TeamStat>();
  for (const [teamId, acc] of accumulators) {
    let dominantLeague: number | null = null;
    let dominantLeagueWeight = 0;
    for (const [leagueId, leagueWeight] of acc.leagues) {
      if (leagueWeight > dominantLeagueWeight) {
        dominantLeague = leagueId;
        dominantLeagueWeight = leagueWeight;
      }
    }
    const homeDenominator = acc.homeWeight + SHRINK_MATCHES;
    const awayDenominator = acc.awayWeight + SHRINK_MATCHES;
    teams.set(teamId, {
      weight: acc.weight,
      homeWeight: acc.homeWeight,
      awayWeight: acc.awayWeight,
      homeAttack: (acc.homeAttackSum + SHRINK_MATCHES) / homeDenominator,
      homeDefense: (acc.homeDefenseSum + SHRINK_MATCHES) / homeDenominator,
      awayAttack: (acc.awayAttackSum + SHRINK_MATCHES) / awayDenominator,
      awayDefense: (acc.awayDefenseSum + SHRINK_MATCHES) / awayDenominator,
      dominantLeague,
      dominantLeagueWeight,
    });
  }

  return {
    asOf,
    version,
    sampleSize: playable.length,
    buildMs: 0,
    global,
    leagues,
    teams,
    elo,
  };
}

/**
 * 从数据库构建模型（asOf 默认当前时间；传过去时间可用于回测）。
 */
export function buildModel(asOf: number = Date.now()): PredictModel {
  const startedAt = Date.now();
  const version = datasetVersion();
  const rows = loadCompletedMatches();
  const model = buildModelFromMatches(asOf, rows, version);
  model.buildMs = Date.now() - startedAt;
  return model;
}

/** 预测时使用的联赛基线（模型级入口，供脚本/接口复用）。 */
export function leagueBase(model: PredictModel, leagueId: number | null): LeagueGoalBase {
  return leagueBaseline(model.leagues, model.global, leagueId);
}

/**
 * 赛前预测（纯计算）。数据不足或比赛信息不完整时返回 null。
 * 注意：是否「已开赛」由调用方判断，这里只要求两队有足够历史。
 */
export function predictWithModel(model: PredictModel, match: MatchRow): Prediction | null {
  const homeId = match.home_id;
  const awayId = match.away_id;
  if (homeId == null || awayId == null) return null;

  const home = model.teams.get(homeId);
  const away = model.teams.get(awayId);
  if (!home || !away) return null;
  if (home.weight < MIN_TEAM_WEIGHT || away.weight < MIN_TEAM_WEIGHT) return null;

  // 跨联赛对阵（欧冠/欧联等）没有共同联赛基线，取双方主导联赛均值。
  const homeLeague = home.dominantLeague;
  const awayLeague = away.dominantLeague;
  let base: LeagueGoalBase;
  if (homeLeague != null && homeLeague === awayLeague) {
    base = leagueBase(model, homeLeague);
  } else if (homeLeague != null && awayLeague != null) {
    const homeBase = leagueBase(model, homeLeague);
    const awayBase = leagueBase(model, awayLeague);
    base = { home: (homeBase.home + awayBase.home) / 2, away: (homeBase.away + awayBase.away) / 2 };
  } else {
    base = leagueBase(model, homeLeague ?? awayLeague);
  }

  const lambdaHome = clamp(
    base.home * home.homeAttack * away.awayDefense,
    LAMBDA_HOME_MIN,
    LAMBDA_HOME_MAX,
  );
  const lambdaAway = clamp(
    base.away * away.awayAttack * home.homeDefense,
    LAMBDA_AWAY_MIN,
    LAMBDA_AWAY_MAX,
  );

  const homePmf = poissonPmf(lambdaHome, POISSON_MAX_GOALS);
  const awayPmf = poissonPmf(lambdaAway, POISSON_MAX_GOALS);

  let total = 0;
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let under25 = 0;
  const scorelines: TopScoreline[] = [];
  for (let h = 0; h <= POISSON_MAX_GOALS; h++) {
    for (let a = 0; a <= POISSON_MAX_GOALS; a++) {
      const probability = homePmf[h] * awayPmf[a];
      total += probability;
      if (h > a) homeWin += probability;
      else if (h === a) draw += probability;
      else awayWin += probability;
      if (h + a <= 2) under25 += probability;
      scorelines.push({ home: h, away: a, probability });
    }
  }
  if (!(total > 0)) return null;

  homeWin /= total;
  draw /= total;
  awayWin /= total;
  const over25 = 1 - under25 / total;

  scorelines.sort((a, b) => b.probability - a.probability);
  const topScorelines = scorelines.slice(0, 3).map((item) => ({
    home: item.home,
    away: item.away,
    probability: item.probability / total,
  }));

  // Elo 概率：主队 400 分差 = 10 倍胜率；平局概率随实力接近而升高。
  const eloHome = model.elo.get(homeId) ?? ELO_INITIAL;
  const eloAway = model.elo.get(awayId) ?? ELO_INITIAL;
  const eloExpectedHome = 1 / (1 + Math.pow(10, -((eloHome + HOME_ADVANTAGE) - eloAway) / 400));
  const closeness = Math.min(1, Math.abs(eloExpectedHome - 0.5) * 2);
  const eloDraw = Math.max(ELO_DRAW_MIN, ELO_DRAW_BASE - ELO_DRAW_SLOPE * closeness);
  const eloHomeWin = eloExpectedHome - eloDraw / 2;
  const eloAwayWin = 1 - eloExpectedHome - eloDraw / 2;
  const eloTotal = eloHomeWin + eloDraw + eloAwayWin;

  let pHome = BLEND_ELO * (eloHomeWin / eloTotal) + (1 - BLEND_ELO) * homeWin;
  let pDraw = BLEND_ELO * (eloDraw / eloTotal) + (1 - BLEND_ELO) * draw;
  let pAway = BLEND_ELO * (eloAwayWin / eloTotal) + (1 - BLEND_ELO) * awayWin;

  // 融合后重新归一化，保证三个概率严格和为 1。
  const sum = pHome + pDraw + pAway;
  if (!(sum > 0)) return null;
  pHome /= sum;
  pDraw /= sum;
  pAway /= sum;

  return {
    matchId: match.id,
    leagueId: match.league_id,
    utcTime: match.utc_time,
    homeTeamId: homeId,
    awayTeamId: awayId,
    homeWin: pHome,
    draw: pDraw,
    awayWin: pAway,
    topScorelines,
    over25,
    under25: 1 - over25,
    expectedGoals: { home: round(lambdaHome, 2), away: round(lambdaAway, 2) },
    elo: { home: Math.round(eloHome), away: Math.round(eloAway), difference: Math.round(eloHome - eloAway) },
    sampleSize: model.sampleSize,
    generatedAt: new Date().toISOString(),
    disclaimer: PREDICTION_DISCLAIMER,
  };
}

/* ------------------------------------------------------------------ *
 * 缓存 + 对外入口
 * ------------------------------------------------------------------ */

interface ModelCacheEntry {
  version: string;
  builtAt: number;
  model: PredictModel;
}

interface CachedPrediction {
  version: string;
  at: number;
  prediction: Prediction | null;
}

let modelCache: ModelCacheEntry | null = null;
const predictionCache = new Map<number, CachedPrediction>();

/** 取模型：数据版本 + 10 分钟 TTL 双重校验，避免每次请求全量重算。 */
export function getPredictModel(): PredictModel {
  const version = datasetVersion();
  const now = Date.now();
  if (modelCache && modelCache.version === version && now - modelCache.builtAt < MODEL_TTL_MS) {
    return modelCache.model;
  }
  const model = buildModel(now);
  modelCache = { version: model.version, builtAt: now, model };
  return model;
}

/** 判断比赛能否预测（未开赛、未取消、信息完整）。 */
function predictabilityProblem(match: MatchRow, now: number): PredictionFailureReason | null {
  const status = (match.status ?? "").trim().toLowerCase();
  if (status === "cancelled" || status === "canceled" || status === "abandoned") {
    return "match_cancelled";
  }
  if (match.home_id == null || match.away_id == null) return "invalid_match";

  const notStarted =
    status === "" || status === "ns" || status === "not started" || status === "scheduled";
  if (!notStarted) return "match_started";

  const kickoff = match.utc_time ? Date.parse(match.utc_time) : NaN;
  if (!Number.isFinite(kickoff)) return "invalid_match";
  if (kickoff <= now) return "match_started";
  return null;
}

/**
 * 对外入口：单场比赛的赛前预测。
 * 返回 `{ ok: true, prediction }` 或 `{ ok: false, reason }`；不抛异常。
 */
export function getMatchPrediction(matchId: number): PredictionOutcome {
  const now = Date.now();
  const match = getMatch(matchId);
  if (!match) return { ok: false, reason: "match_not_found" };

  const problem = predictabilityProblem(match, now);
  if (problem) return { ok: false, reason: problem };

  const model = getPredictModel();
  const cached = predictionCache.get(matchId);
  if (cached && cached.version === model.version && now - cached.at < MODEL_TTL_MS) {
    return cached.prediction
      ? { ok: true, prediction: cached.prediction }
      : { ok: false, reason: "insufficient_data" };
  }

  const prediction = predictWithModel(model, match);
  predictionCache.set(matchId, { version: model.version, at: now, prediction });
  if (predictionCache.size > MAX_CACHED_PREDICTIONS) {
    for (const key of predictionCache.keys()) {
      predictionCache.delete(key);
      break;
    }
  }
  return prediction ? { ok: true, prediction } : { ok: false, reason: "insufficient_data" };
}

/** 测试/脚本用：清空进程内缓存。 */
export function clearPredictionCache(): void {
  modelCache = null;
  predictionCache.clear();
}
