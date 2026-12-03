/**
 * 球员生涯存档 payload 的构建与编解码（Next 服务端与 seed 脚本共用）。
 *
 * 为什么单独一个 .mjs：写入端有两处 —— 球员页的缓存穿透（`lib/careerDb.ts`）
 * 和 `scripts/seed-careers.mjs`（直接 node:sqlite 写库，不经过 HTTP 路由）。
 * 两边必须产出完全一致的 payload，否则读取端无法解码；放在纯 JS 模块里
 * 让 TS 侧和脚本侧 import 同一份实现，避免各写一份解码逻辑。
 *
 * 存储格式：`z1:` + base64(deflateRaw(JSON))。
 * 一名生涯 20 年的老将，原始 JSON 约 18–27 KB（Giroud 26.7 KB），
 * deflate 后 base64 只有 2.8–4.6 KB；而页面回放需要逐赛季、逐赛事的明细，
 * 直接存明文 JSON 平均会超过任务要求的 8 KB 预算。压缩不丢字段，
 * `SELECT length(payload)` 统计的是存储后的字符数。
 *
 * payload 结构（解码后）刻意只保留页面渲染用到的字段：
 *   {
 *     v: 1,
 *     careerHistory: { careerItems: { senior, "national team", coach } },
 *     statSeasons: [{ seasonName, tournaments: [{ name, tournamentId }] }],
 *     transfers: [{ fromClub, fromClubId, toClub, toClubId, transferDate, feeText, onLoan }],
 *     trophies: { playerTrophies, coachTrophies },
 *     primaryTeam: { teamId, teamName },
 *     positionDescription: { primaryPosition, positions },
 *     isCaptain,
 *     playerInformation: [{ title, value: { fallback, dateValue, numberValue } }],
 *     marketValues: { values: [{ date, value }] },
 *   }
 */

import { deflateRawSync, inflateRawSync } from "node:zlib";

export const CAREER_PAYLOAD_VERSION = 1;
export const CAREER_PAYLOAD_PREFIX = "z1:";

/** 页面只渲染这三种 careerItems 分组（`national team youth` / `youth` 直接丢掉）。 */
const CAREER_GROUPS = ["senior", "national team", "coach"];

/* ------------------------------------------------------------------------- *
 * 字段清洗
 * ------------------------------------------------------------------------- */

/** 上游字符串里混着字面量 `"undefined"`（assists 实测就有），统一当缺失处理。 */
function txt(v) {
  if (typeof v === "string") {
    const s = v.trim();
    return s && s !== "undefined" ? s : undefined;
  }
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

function posInt(v) {
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : undefined;
}

function shortDate(v) {
  const s = txt(v);
  return s ? s.slice(0, 10) : undefined;
}

function slimRating(rating) {
  const value = txt(rating && typeof rating === "object" ? rating.rating : undefined);
  return value ? { rating: value } : undefined;
}

/* ------------------------------------------------------------------------- *
 * careerHistory
 * ------------------------------------------------------------------------- */

function slimTournamentStats(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const t of list) {
    if (!t || typeof t !== "object") continue;
    const leagueName = txt(t.leagueName);
    if (!leagueName) continue;
    const row = { leagueName };
    const appearances = txt(t.appearances);
    const goals = txt(t.goals);
    const assists = txt(t.assists);
    if (appearances) row.appearances = appearances;
    if (goals) row.goals = goals;
    if (assists) row.assists = assists;
    const rating = slimRating(t.rating);
    if (rating) row.rating = rating;
    out.push(row);
  }
  return out.length > 0 ? out : undefined;
}

function slimSeasonEntry(e) {
  if (!e || typeof e !== "object") return undefined;
  const seasonName = txt(e.seasonName);
  if (!seasonName) return undefined;
  const row = { seasonName };
  const teamId = posInt(e.teamId);
  const team = txt(e.team);
  if (teamId) row.teamId = teamId;
  if (team) row.team = team;
  const appearances = txt(e.appearances);
  const goals = txt(e.goals);
  const assists = txt(e.assists);
  if (appearances) row.appearances = appearances;
  if (goals) row.goals = goals;
  if (assists) row.assists = assists;
  const rating = slimRating(e.rating);
  if (rating) row.rating = rating;
  const tournamentStats = slimTournamentStats(e.tournamentStats);
  if (tournamentStats) row.tournamentStats = tournamentStats;
  return row;
}

function slimTeamEntry(e) {
  if (!e || typeof e !== "object") return undefined;
  const teamId = posInt(e.teamId);
  const team = txt(e.team);
  if (!teamId && !team) return undefined;
  const row = {};
  if (teamId) row.teamId = teamId;
  if (team) row.team = team;
  const startDate = shortDate(e.startDate);
  const endDate = shortDate(e.endDate);
  if (startDate) row.startDate = startDate;
  if (endDate) row.endDate = endDate;
  if (e.active === true) row.active = true;
  const appearances = txt(e.appearances);
  const goals = txt(e.goals);
  const assists = txt(e.assists);
  if (appearances) row.appearances = appearances;
  if (goals) row.goals = goals;
  if (assists) row.assists = assists;
  const transferText = txt(e.transferType && typeof e.transferType === "object" ? e.transferType.text : undefined);
  if (transferText) row.transferType = { text: transferText };
  return row;
}

function slimCareerHistory(rawCareerHistory) {
  const items =
    rawCareerHistory && typeof rawCareerHistory === "object" ? rawCareerHistory.careerItems : undefined;
  if (!items || typeof items !== "object") return undefined;

  const careerItems = {};
  for (const key of CAREER_GROUPS) {
    const group = items[key];
    if (!group || typeof group !== "object") continue;
    const teamEntries = Array.isArray(group.teamEntries)
      ? group.teamEntries.map(slimTeamEntry).filter(Boolean)
      : [];
    const seasonEntries = Array.isArray(group.seasonEntries)
      ? group.seasonEntries.map(slimSeasonEntry).filter(Boolean)
      : [];
    if (teamEntries.length === 0 && seasonEntries.length === 0) continue;
    const slim = {};
    if (teamEntries.length > 0) slim.teamEntries = teamEntries;
    if (seasonEntries.length > 0) slim.seasonEntries = seasonEntries;
    careerItems[key] = slim;
  }
  return Object.keys(careerItems).length > 0 ? { careerItems } : undefined;
}

/* ------------------------------------------------------------------------- *
 * statSeasons / transfers / trophies
 * ------------------------------------------------------------------------- */

function slimStatSeasons(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const season of list) {
    if (!season || typeof season !== "object") continue;
    const seasonName = txt(season.seasonName);
    if (!seasonName) continue;
    const tournaments = [];
    for (const t of Array.isArray(season.tournaments) ? season.tournaments : []) {
      const name = txt(t && t.name);
      if (!name) continue;
      const tournamentId = posInt(t.tournamentId);
      const row = { name };
      if (tournamentId) row.tournamentId = tournamentId;
      tournaments.push(row);
    }
    const row = { seasonName };
    if (tournaments.length > 0) row.tournaments = tournaments;
    out.push(row);
  }
  return out.length > 0 ? out : undefined;
}

function slimTransfers(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const t of list) {
    if (!t || typeof t !== "object") continue;
    const fromClub = txt(t.fromClub);
    const toClub = txt(t.toClub);
    const transferDate = shortDate(t.transferDate);
    if (!fromClub && !toClub && !transferDate) continue;
    const row = {};
    if (fromClub) row.fromClub = fromClub;
    const fromClubId = posInt(t.fromClubId);
    if (fromClubId) row.fromClubId = fromClubId;
    if (toClub) row.toClub = toClub;
    const toClubId = posInt(t.toClubId);
    if (toClubId) row.toClubId = toClubId;
    if (transferDate) row.transferDate = transferDate;
    const feeText = txt(t.fee && typeof t.fee === "object" ? t.fee.feeText : undefined);
    if (feeText) row.feeText = feeText;
    if (t.onLoan === true) row.onLoan = true;
    out.push(row);
  }
  return out.length > 0 ? out : undefined;
}

function slimTrophyTeams(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const team of list) {
    if (!team || typeof team !== "object") continue;
    const tournaments = [];
    for (const t of Array.isArray(team.tournaments) ? team.tournaments : []) {
      const leagueName = txt(t && t.leagueName);
      const seasonsWon = Array.isArray(t && t.seasonsWon)
        ? t.seasonsWon.map(txt).filter(Boolean)
        : [];
      if (!leagueName || seasonsWon.length === 0) continue;
      const row = { leagueName, seasonsWon };
      const seasonsRunnerUp = Array.isArray(t.seasonsRunnerUp)
        ? t.seasonsRunnerUp.map(txt).filter(Boolean)
        : [];
      if (seasonsRunnerUp.length > 0) row.seasonsRunnerUp = seasonsRunnerUp;
      tournaments.push(row);
    }
    if (tournaments.length === 0) continue;
    const row = { tournaments };
    const teamName = txt(team.teamName);
    const teamId = posInt(team.teamId);
    const ccode = txt(team.ccode);
    if (teamName) row.teamName = teamName;
    if (teamId) row.teamId = teamId;
    if (ccode) row.ccode = ccode;
    out.push(row);
  }
  return out.length > 0 ? out : undefined;
}

function slimTrophies(rawTrophies) {
  if (!rawTrophies || typeof rawTrophies !== "object") return undefined;
  const trophies = {};
  const playerTrophies = slimTrophyTeams(rawTrophies.playerTrophies);
  const coachTrophies = slimTrophyTeams(rawTrophies.coachTrophies);
  if (playerTrophies) trophies.playerTrophies = playerTrophies;
  if (coachTrophies) trophies.coachTrophies = coachTrophies;
  return trophies.playerTrophies || trophies.coachTrophies ? trophies : undefined;
}

/* ------------------------------------------------------------------------- *
 * 身份 / 属性（本地兜底页的 hero 与属性行要能独立渲染）
 * ------------------------------------------------------------------------- */

function slimPrimaryTeam(primaryTeam) {
  if (!primaryTeam || typeof primaryTeam !== "object") return undefined;
  const teamId = posInt(primaryTeam.teamId);
  const teamName = txt(primaryTeam.teamName);
  if (!teamId && !teamName) return undefined;
  const row = {};
  if (teamId) row.teamId = teamId;
  if (teamName) row.teamName = teamName;
  return row;
}

function slimPositionDescription(desc) {
  if (!desc || typeof desc !== "object") return undefined;
  const primary = desc.primaryPosition;
  const primaryPosition = {};
  const label = txt(primary && primary.label);
  const key = txt(primary && primary.key);
  if (label) primaryPosition.label = label;
  if (key) primaryPosition.key = key;

  const positions = [];
  for (const p of Array.isArray(desc.positions) ? desc.positions : []) {
    if (!p || typeof p !== "object") continue;
    const strPos = p.strPos;
    const positionLabel = txt(strPos && strPos.label);
    if (!positionLabel) continue;
    const row = { strPos: { label: positionLabel } };
    const positionKey = txt(strPos && strPos.key);
    if (positionKey) row.strPos.key = positionKey;
    // 上游把 occurrences 拼成了 occurences，两种都兜住
    const count =
      typeof p.occurences === "number" && Number.isFinite(p.occurences)
        ? p.occurences
        : typeof p.occurrences === "number" && Number.isFinite(p.occurrences)
          ? p.occurrences
          : undefined;
    if (count !== undefined) row.occurences = count;
    if (p.isMainPosition === true) row.isMainPosition = true;
    positions.push(row);
  }

  const out = {};
  if (primaryPosition.label) out.primaryPosition = primaryPosition;
  if (positions.length > 0) out.positions = positions;
  return out.primaryPosition || out.positions ? out : undefined;
}

function slimPlayerInformation(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const title = txt(item.title);
    const v = item.value;
    if (!title || !v || typeof v !== "object") continue;
    const value = {};
    const fallback = v.fallback;
    if (typeof fallback === "string" || typeof fallback === "number") {
      value.fallback = fallback;
    } else if (fallback && typeof fallback === "object" && txt(fallback.utcTime)) {
      // 出生日期等复合值：infoRows() 会从 fallback.utcTime 里取日期
      value.fallback = { utcTime: txt(fallback.utcTime) };
    }
    const dateValue = txt(v.dateValue);
    if (dateValue) value.dateValue = dateValue;
    if (typeof v.numberValue === "number" && Number.isFinite(v.numberValue)) {
      value.numberValue = v.numberValue;
    }
    if (!value.fallback && !value.dateValue && value.numberValue === undefined) continue;
    out.push({ title, value });
  }
  return out.length > 0 ? out : undefined;
}

function slimMarketValues(rawMarketValues) {
  const values = rawMarketValues && typeof rawMarketValues === "object" ? rawMarketValues.values : undefined;
  if (!Array.isArray(values)) return undefined;
  const out = [];
  for (const v of values) {
    if (!v || typeof v !== "object") continue;
    const date = shortDate(v.date);
    const value = v.value;
    if (!date || typeof value !== "number" || !Number.isFinite(value)) continue;
    out.push({ date, value });
  }
  return out.length > 0 ? { values: out } : undefined;
}

/* ------------------------------------------------------------------------- *
 * 入口：上游 playerData → 存档 payload
 * ------------------------------------------------------------------------- */

/**
 * 把上游 `data/playerData` 的返回压缩成存档 payload。
 * 入参可以是任意 JSON（缺失字段全部忽略），不会抛错。
 */
export function slimCareer(rawPlayerData) {
  const src = rawPlayerData && typeof rawPlayerData === "object" ? rawPlayerData : {};
  const payload = { v: CAREER_PAYLOAD_VERSION };

  const careerHistory = slimCareerHistory(src.careerHistory);
  if (careerHistory) payload.careerHistory = careerHistory;

  const statSeasons = slimStatSeasons(src.statSeasons);
  if (statSeasons) payload.statSeasons = statSeasons;

  const transfers = slimTransfers(src.transfers);
  if (transfers) payload.transfers = transfers;

  const trophies = slimTrophies(src.trophies);
  if (trophies) payload.trophies = trophies;

  const primaryTeam = slimPrimaryTeam(src.primaryTeam);
  if (primaryTeam) payload.primaryTeam = primaryTeam;

  const positionDescription = slimPositionDescription(src.positionDescription);
  if (positionDescription) payload.positionDescription = positionDescription;

  if (src.isCaptain === true) payload.isCaptain = true;

  const playerInformation = slimPlayerInformation(src.playerInformation);
  if (playerInformation) payload.playerInformation = playerInformation;

  const marketValues = slimMarketValues(src.marketValues);
  if (marketValues) payload.marketValues = marketValues;

  return payload;
}

/* ------------------------------------------------------------------------- *
 * 编解码
 * ------------------------------------------------------------------------- */

/** payload 对象 → 存入 `player_career.payload` 的字符串（`z1:` + base64(deflate)）。 */
export function encodeCareerPayload(payload) {
  const json = JSON.stringify(payload && typeof payload === "object" ? payload : {});
  const deflated = deflateRawSync(Buffer.from(json, "utf8"), { level: 9 });
  return CAREER_PAYLOAD_PREFIX + deflated.toString("base64");
}

/** 解码 `player_career.payload`；损坏 / 未知格式 / 非对象一律返回 null。 */
export function decodeCareerPayload(payload) {
  if (typeof payload !== "string" || payload.length === 0) return null;
  try {
    const json = payload.startsWith(CAREER_PAYLOAD_PREFIX)
      ? inflateRawSync(Buffer.from(payload.slice(CAREER_PAYLOAD_PREFIX.length), "base64")).toString("utf8")
      : payload.startsWith("{")
        ? payload
        : null;
    if (json === null) return null;
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** JSON 明文大小（诊断 / 报表用；不是入库大小）。 */
export function careerPayloadJsonBytes(payload) {
  try {
    return Buffer.byteLength(JSON.stringify(payload), "utf8");
  } catch {
    return 0;
  }
}
