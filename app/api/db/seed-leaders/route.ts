/**
 * 联赛榜单回填（league_leaders / league_season_index）：给每个联赛抓
 * `data/leagues?id=…`（写赛季索引：可选赛季 / 赛季 id / 历届冠亚军）以及
 * `data.fotmob.com/stats/{leagueId}/season/{seasonId}/topstats.json`（76 张数据榜，
 * 每榜上游只给 Top 3），瘦身后写进本地 SQLite，作为上游挂掉 / FM_FORCE_FAIL 演练时
 * 联赛页球员榜与赛季选择器的兜底。
 *
 * 为什么放进 HTTP 路由：服务器上由 `scripts/seed-leaders-night.sh` 用本机 curl
 * 串行循环调用，进程随 Next.js 走（不用常驻 shell），进度用 cursor 记录、按行
 * 幂等（已入库的联赛-赛季直接跳过），中断后从 cursor 继续。也可直接跑
 * `scripts/seed-leaders.mjs`（node:sqlite 直连，不经过 HTTP）。
 *
 *   curl -s "http://127.0.0.1:3100/api/db/seed-leaders?cursor=0&limit=2&maxSeasons=20"
 *   curl -s "http://127.0.0.1:3100/api/db/seed-leaders?cursor=0&limit=10&leagueIds=47,55"
 *
 * 参数：
 *   cursor     从第几个 (联赛, 赛季槽位) 开始（响应里的 cursor 即下一次要传的值）
 *   limit      每次最多抓几个赛季榜单（默认 2，1 req/s 建议 1–2）
 *   maxSeasons 每个联赛回填几个赛季（默认 20，上限 30）
 *   leagues    只处理按赛程数排序的前 N 个联赛（默认 0 = 全部）
 *   leagueIds  只处理指定联赛（逗号分隔，如 `47,55`；优先于 leagues，验证用）
 *   refresh    传 1 时重抓已入库的赛季（否则已入库直接跳过）
 *
 * cursor 是「pair 下标」：leagueIndex = floor(cursor / maxSeasons)，
 * slot = cursor % maxSeasons，total = 联赛数 × maxSeasons。**同一次回填循环里
 * maxSeasons 不能变**（变了游标含义就变了）；换值就从头 cursor=0 重扫，已入库会秒跳过。
 *
 * 限速：请求之间 sleep 1000ms；403/429 退避 15s × 重试次数；单个请求重试 3 次。
 * 仍失败时分两种：限流/网络类（403/429/5xx/超时/异常页）→ 返回 `blocked:true` 且
 * cursor 不动，让夜间循环歇几分钟再从同一位置重试；永久失败（404 等，上游确实没有
 * 该赛季的榜单）→ 记 meta `seedld:err:{id}:{season}` 并跳过；联赛索引抓不到（404 等）
 * → 记 meta `seedld:idxerr:{id}` 并整段跳过该联赛。连续 10 次 5xx 视为上游整体故障，
 * 熔断返回 blocked。
 *
 * 返回体除 cursor 进度外还带 rawBytes / slimBytes（本轮上游原始字节 / 实际入库字节），
 * 方便核对瘦身比例；失败列表在 failures。
 *
 * 安全：与 seed-history 相同——只允许本机 Host（127.0.0.1 / localhost / ::1），
 * 或带 `x-ingest-secret` 头（兼容 seed-all 的 `?secret=`）且等于 INGEST_SECRET。
 */

import { NextResponse } from "next/server";
import {
  getDb,
  getLeagueLeaders,
  getLeagueSeasonIndex,
  getMeta,
  setMeta,
  upsertLeagueLeaders,
  upsertLeagueSeasonIndex,
} from "@/lib/db";
import type {
  LeagueLeaderList,
  LeagueLeaderRow,
  LeagueSeasonIndexSlim,
  LeagueSeasonLink,
  LeagueSeasonWinner,
} from "@/lib/db";
import { FM_ORIGIN, UA } from "@/lib/fotmob";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/** 榜单 JSON 的数据域（和 www.fotmob.com 的 BFF 不是同一个域，但同源数据）。 */
const DATA_ORIGIN = "https://data.fotmob.com";

const FETCH_TRIES = 3;
/**
 * 两次上游请求之间的间隔。data.fotmob.com 的 CDN 对同一 IP 的突发比较敏感：
 * 实测 1 秒 1 个请求连续 80+ 次后会开始返回 403/429。夜间镜像任务通过
 * `SEED_LEADERS_GAP_MS=2000` 放慢到 2 秒 1 个（337 个联赛约 11 分钟），
 * 手动补数据时再调小。
 */
const REQUEST_GAP_MS = (() => {
  const raw = Number(process.env.SEED_LEADERS_GAP_MS ?? "");
  if (!Number.isFinite(raw) || raw <= 0) return 1_000;
  return Math.min(Math.max(Math.round(raw), 200), 10_000);
})();
const BACKOFF_403_MS = 15_000;
const DEFAULT_LIMIT = 2;
const MAX_LIMIT = 10;
const DEFAULT_MAX_SEASONS = 20;
const MAX_MAX_SEASONS = 30;
/** 每张榜最多保留的行数（上游 topstats 实际只有 Top 3，仅作防御）。 */
const MAX_ROWS_PER_LIST = 30;

interface LeagueDbRow {
  id: number;
  name: string;
  season: string | null;
  n: number;
}

interface FetchFailure {
  leagueId: number;
  /** 失败的赛季名；联赛索引失败时是 `index`。 */
  season: string;
  error: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function positiveInt(raw: string | null, fallback: number): number {
  const value = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** null 安全的对象窄化：strict 模式下从 unknown 里安全取字段用。 */
function asRecord(value: unknown): Record<string, unknown> | null {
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

/**
 * 任务池：按赛程数排序的联赛（和 seed-history 一致；有数据的知名联赛优先）。
 * `leagueIds` 非空时只取指定联赛（保持传入顺序）。
 */
function buildLeagues(
  leaguesLimit: number,
  leagueIds: number[],
): LeagueDbRow[] {
  const rows = getDb()
    .prepare(
      `SELECT l.id AS id, l.name AS name, l.season AS season, COUNT(m.id) AS n
         FROM leagues l
         LEFT JOIN matches m ON m.league_id = l.id
        GROUP BY l.id
        ORDER BY n DESC, l.id ASC`,
    )
    .all() as unknown as LeagueDbRow[];

  if (leagueIds.length > 0) {
    const byId = new Map(rows.map((row) => [row.id, row]));
    return leagueIds
      .map((id) => byId.get(id))
      .filter((row): row is LeagueDbRow => row !== undefined);
  }
  return leaguesLimit > 0 ? rows.slice(0, leaguesLimit) : rows;
}

function authorized(request: Request, url: URL): boolean {
  const hostname = url.hostname.toLowerCase();
  if (
    hostname === "127.0.0.1" ||
    hostname === "localhost" ||
    hostname === "[::1]" ||
    hostname === "::1"
  ) {
    return true;
  }
  const secret = process.env.INGEST_SECRET?.trim();
  if (!secret) return false;
  return (
    request.headers.get("x-ingest-secret") === secret ||
    url.searchParams.get("secret") === secret
  );
}

interface FetchResult {
  ok: boolean;
  text: string;
  /** 解析后的上游 JSON；成功时可用，失败为 null。 */
  parsed: unknown;
  error: string;
  /**
   * 上游限流 / 网络问题时为 true：调用方应保留 cursor、稍后重试，而不是把这一季
   * 标记成「永久失败」跳过去。
   */
  retryable: boolean;
}

/**
 * 抓一个 JSON 资源：403/429 退避 15s，其它错误小退避，共 3 次。`validate`
 * 用来识别「200 但返回了挑战页 / 结构不对」的情况（按可重试处理）。
 */
async function fetchJson(
  url: string,
  validate: (parsed: unknown) => boolean,
): Promise<FetchResult> {
  let lastError = "unknown";
  let retryable = false;

  for (let attempt = 0; attempt < FETCH_TRIES; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": UA,
          Accept: "application/json, text/plain, */*",
          Referer: `${FM_ORIGIN}/`,
          "Accept-Language": "en-US,en;q=0.9",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      });

      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
        // 只有 403/429 是「限流，稍后重试」；5xx 由调用方用「连续 10 个 5xx」判定熔断。
        retryable = response.status === 403 || response.status === 429;
        const wait = retryable
          ? BACKOFF_403_MS * (attempt + 1)
          : 600 * (attempt + 1);
        await sleep(wait);
        continue;
      }

      const text = await response.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        lastError = "unexpected payload (invalid JSON)";
        retryable = true;
        await sleep(1_500 * (attempt + 1));
        continue;
      }
      if (!validate(parsed)) {
        lastError = "unexpected payload";
        retryable = true; // 可能是被拦后返回的挑战页，稍后再试
        await sleep(1_500 * (attempt + 1));
        continue;
      }
      return { ok: true, text, parsed, error: "", retryable: false };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      retryable = true;
      await sleep(2_000 * (attempt + 1));
    }
  }

  return { ok: false, text: "", parsed: null, error: lastError, retryable };
}

/** 上游 `data/leagues?id=…` 是否长得像我们认识的联赛详情页。 */
function isLeaguePayload(parsed: unknown): boolean {
  const root = asRecord(parsed);
  return root !== null && asRecord(root.details) !== null;
}

/** 上游 topstats 是否带 TopLists 数组（哪怕是空数组也算结构正确）。 */
function isTopStatsPayload(parsed: unknown): boolean {
  const root = asRecord(parsed);
  return root !== null && Array.isArray(root.TopLists);
}

function normalizeWinner(
  value: unknown,
): { id: number; name: string } | null {
  const node = asRecord(value);
  if (!node) return null;
  const id = finiteNumber(node.id);
  const name = nonEmptyText(node.name);
  if (id === null || name === null) return null;
  return { id, name };
}

/**
 * 上游 `data/leagues` 响应 → 赛季索引瘦身对象：
 *  - available：allAvailableSeasons（赛季选择器用；缺失时退回 links 的赛季名）；
 *  - links：seasonStatLinks 的 {Name, TournamentId}（topstats 路径里要的数字 seasonId）；
 *  - winners：seasons 里历届冠亚军（联赛页/赛季选择器展示用，也便于核对赛季对应关系）。
 */
function buildSeasonIndex(parsed: unknown): LeagueSeasonIndexSlim | null {
  const root = asRecord(parsed);
  if (!root) return null;
  const stats = asRecord(root.stats);

  const available: string[] = [];
  if (Array.isArray(root.allAvailableSeasons)) {
    for (const value of root.allAvailableSeasons) {
      const season = nonEmptyText(value);
      if (season) available.push(season);
    }
  }

  const links: LeagueSeasonLink[] = [];
  const seenLink = new Set<string>();
  if (stats && Array.isArray(stats.seasonStatLinks)) {
    for (const value of stats.seasonStatLinks) {
      const link = asRecord(value);
      if (!link) continue;
      const name = nonEmptyText(link.Name) ?? nonEmptyText(link.name);
      if (!name || seenLink.has(name)) continue;
      const seasonId =
        finiteNumber(link.TournamentId) ?? finiteNumber(link.tournamentId) ?? 0;
      seenLink.add(name);
      links.push({ name, seasonId });
    }
  }

  const winners: LeagueSeasonWinner[] = [];
  if (Array.isArray(root.seasons)) {
    for (const value of root.seasons) {
      const entry = asRecord(value);
      if (!entry) continue;
      const seasonName = nonEmptyText(entry.seasonName);
      if (!seasonName) continue;
      winners.push({
        seasonName,
        winner: normalizeWinner(entry.winner),
        loser: normalizeWinner(entry.loser),
      });
    }
  }

  if (available.length === 0 && links.length === 0 && winners.length === 0) {
    return null;
  }
  // allAvailableSeasons 偶发缺失时，用有榜单的赛季兜底，保证赛季选择器不为空。
  const seasons = available.length > 0 ? available : links.map((l) => l.name);
  return { available: seasons, links, winners };
}

function normalizeLeaderRow(value: unknown, fallbackRank: number): LeagueLeaderRow | null {
  const row = asRecord(value);
  if (!row) return null;
  const name =
    nonEmptyText(row.ParticipantName) ??
    nonEmptyText(row.participantName) ??
    nonEmptyText(row.name);
  if (!name) return null;
  const id =
    finiteNumber(row.ParticiantId) ??
    finiteNumber(row.ParticipantId) ??
    finiteNumber(row.participantId) ??
    0;
  return {
    name,
    id,
    teamId: finiteNumber(row.TeamId) ?? finiteNumber(row.teamId) ?? 0,
    teamName:
      nonEmptyText(row.TeamName) ?? nonEmptyText(row.teamName) ?? "",
    value: finiteNumber(row.StatValue) ?? finiteNumber(row.statValue) ?? 0,
    sub: finiteNumber(row.SubStatValue) ?? finiteNumber(row.subStatValue),
    rank: finiteNumber(row.Rank) ?? finiteNumber(row.rank) ?? fallbackRank,
    ccode:
      nonEmptyText(row.ParticipantCountryCode) ??
      nonEmptyText(row.participantCountryCode),
    minutes:
      finiteNumber(row.MinutesPlayed) ?? finiteNumber(row.minutesPlayed),
    matches:
      finiteNumber(row.MatchesPlayed) ?? finiteNumber(row.matchesPlayed),
  };
}

/** 上游 TopLists / ExtraTopLists 里的一张榜 → 瘦身榜（行过滤靠 stage-1 数据，这里不砍球队榜）。 */
function buildLeaderList(value: unknown): LeagueLeaderList | null {
  const list = asRecord(value);
  if (!list) return null;
  const stat = nonEmptyText(list.StatName) ?? nonEmptyText(list.stat);
  if (!stat) return null;
  const rawRows = Array.isArray(list.StatList) ? list.StatList : [];
  const rows: LeagueLeaderRow[] = [];
  for (const raw of rawRows.slice(0, MAX_ROWS_PER_LIST)) {
    const row = normalizeLeaderRow(raw, rows.length + 1);
    if (row) rows.push(row);
  }
  if (rows.length === 0) return null;
  return {
    stat,
    title:
      nonEmptyText(list.Title) ??
      nonEmptyText(list.LocalizedTitle) ??
      nonEmptyText(list.title) ??
      stat,
    localizedTitleId:
      nonEmptyText(list.LocalizedTitleId) ??
      nonEmptyText(list.localizedTitleId),
    rows,
  };
}

/**
 * 上游 topstats 响应 → 瘦身 payload。TopLists 按上游数组顺序（= Order 升序），
 * ExtraTopLists（球队总身价之类）追在后面；同 StatName 去重。
 */
function buildLeadersPayload(
  parsed: unknown,
  fallbackLeagueName: string,
): { leagueName: string; lists: LeagueLeaderList[] } | null {
  const root = asRecord(parsed);
  if (!root) return null;

  const lists: LeagueLeaderList[] = [];
  const seenStat = new Set<string>();
  const append = (rawLists: unknown): void => {
    if (!Array.isArray(rawLists)) return;
    for (const value of rawLists) {
      const list = buildLeaderList(value);
      if (!list || seenStat.has(list.stat)) continue;
      seenStat.add(list.stat);
      lists.push(list);
    }
  };
  append(root.TopLists);
  append(root.ExtraTopLists);

  if (lists.length === 0) return null;
  return {
    leagueName:
      nonEmptyText(root.LeagueName) ??
      nonEmptyText(root.leagueName) ??
      fallbackLeagueName,
    lists,
  };
}

function seasonLinkPath(leagueId: number, seasonId: number): string {
  return `${DATA_ORIGIN}/stats/${leagueId}/season/${seasonId}/topstats.json`;
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (!authorized(request, url)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const started = Date.now();
  const cursor = Math.max(
    0,
    Number.parseInt(url.searchParams.get("cursor") ?? "0", 10) || 0,
  );
  const limit = clamp(
    positiveInt(url.searchParams.get("limit"), DEFAULT_LIMIT),
    1,
    MAX_LIMIT,
  );
  const maxSeasons = clamp(
    positiveInt(url.searchParams.get("maxSeasons"), DEFAULT_MAX_SEASONS),
    1,
    MAX_MAX_SEASONS,
  );
  const leaguesLimit = Math.max(
    0,
    Number.parseInt(url.searchParams.get("leagues") ?? "0", 10) || 0,
  );
  const leagueIds = (url.searchParams.get("leagueIds") ?? "")
    .split(",")
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((id) => Number.isFinite(id) && id > 0);
  const refresh = url.searchParams.get("refresh") === "1";
  /**
   * 夜间长跑模式：上游限流时不在原地死等，而是把当前这一项记为「本轮失败」并继续推进。
   * 只影响本次请求的推进策略，失败项仍写 seedld:err meta，下次夜间任务会重新扫到。
   */
  const forceSkip = url.searchParams.get("forceSkip") === "1";

  const leagues = buildLeagues(leaguesLimit, leagueIds);
  const total = leagues.length * maxSeasons;
  let index = Math.min(cursor, total);
  let processed = 0;
  let saved = 0;
  let indexSaved = 0;
  let blocked = false;
  let rawBytes = 0;
  let slimBytes = 0;
  // 连续 5xx 计数：单赛季 5xx 是「上游没有这个赛季」，但连续多次说明上游整体故障。
  const OUTAGE_STREAK = 10;
  let errorStreak = 0;
  const failures: FetchFailure[] = [];
  // 本次运行内缓存联赛索引，避免同一联赛的每个赛季槽位都重新读库 / 重新抓取。
  const indexCache = new Map<number, LeagueSeasonIndexSlim | null>();

  /** 读索引（内存 → 库 → 上游）；永久失败返回 null 并记 err meta（本次运行不再重试）。 */
  const loadIndex = async (
    league: LeagueDbRow,
  ): Promise<LeagueSeasonIndexSlim | null> => {
    const cached = indexCache.get(league.id);
    if (cached !== undefined) return cached;

    const stored = getLeagueSeasonIndex(league.id);
    if (stored && stored.links.length > 0) {
      indexCache.set(league.id, stored);
      return stored;
    }
    if (getMeta(`seedld:idxerr:${league.id}`) !== null) {
      indexCache.set(league.id, stored);
      return stored;
    }

    const fetched = await fetchJson(
      `${FM_ORIGIN}/api/data/leagues?id=${league.id}`,
      isLeaguePayload,
    );
    if (!fetched.ok) {
      failures.push({ leagueId: league.id, season: "index", error: fetched.error });
      console.warn(
        `[db/seed-leaders] index ${league.id} failed: ${fetched.error}`,
      );
      if (fetched.retryable) {
        if (forceSkip) {
          setMeta(`seedld:idxerr:${league.id}`, fetched.error);
          indexCache.set(league.id, stored);
          return stored;
        }
        blocked = true;
        return null;
      }
      setMeta(`seedld:idxerr:${league.id}`, fetched.error);
      indexCache.set(league.id, stored);
      return stored;
    }

    const built = buildSeasonIndex(fetched.parsed);
    if (built) {
      upsertLeagueSeasonIndex(league.id, built);
      setMeta(`seedld:index:${league.id}`, String(Date.now()));
      indexSaved += 1;
      rawBytes += fetched.text.length;
      slimBytes += JSON.stringify(built).length;
      indexCache.set(league.id, built);
      return built;
    }

    // 200 但结构不认识：当可重试的异常页处理，不写 err、不推进 cursor。
    failures.push({
      leagueId: league.id,
      season: "index",
      error: "unexpected payload (missing season index fields)",
    });
    blocked = true;
    return null;
  };

  while (index < total && processed < limit) {
    const leagueIndex = Math.floor(index / maxSeasons);
    const slot = index % maxSeasons;
    const league = leagues[leagueIndex];

    // 联赛索引：拿不到（上游限流）就停在这个 cursor；永久拿不到就整段跳过。
    const seasonIndex = await loadIndex(league);
    if (seasonIndex === null) {
      if (blocked) {
        processed += 1;
        break;
      }
      index = (leagueIndex + 1) * maxSeasons;
      continue;
    }

    if (slot >= seasonIndex.links.length) {
      // 这个联赛没有这么多赛季（或该赛季上游没给榜单路径）：跳过该槽位。
      index += 1;
      continue;
    }
    const link = seasonIndex.links[slot];
    if (link.seasonId <= 0) {
      index += 1;
      continue;
    }

    // 已入库直接跳过（断点续跑的关键；meta 只是给脚本/运维看的冗余标记）。
    if (!refresh && getLeagueLeaders(league.id, link.name) !== null) {
      const metaKey = `seedld:${league.id}:${link.name}`;
      if (getMeta(metaKey) === null) setMeta(metaKey, String(Date.now()));
      index += 1;
      continue;
    }

    const fetched = await fetchJson(
      seasonLinkPath(league.id, link.seasonId),
      isTopStatsPayload,
    );
    if (!fetched.ok) {
      failures.push({
        leagueId: league.id,
        season: link.name,
        error: fetched.error,
      });
      console.warn(
        `[db/seed-leaders] ${league.id} ${link.name} failed: ${fetched.error}`,
      );

      if (fetched.retryable) {
        if (forceSkip) {
          // 夜间长跑：连续被拦时把这季记成「本轮失败」并推进，歇一会儿继续；
          // 否则一个资源卡死整条任务（下次夜间任务会重新扫这一季）。
          setMeta(`seedld:err:${league.id}:${link.name}`, fetched.error);
          processed += 1;
          index += 1;
          await sleep(BACKOFF_403_MS);
          continue;
        }
        // 上游限流：cursor 停在这一季，让夜间 shell 歇一会儿再重试。
        blocked = true;
        processed += 1;
        break;
      }

      if (/^HTTP 5\d\d$/.test(fetched.error)) {
        errorStreak += 1;
        if (errorStreak >= OUTAGE_STREAK) {
          blocked = true;
          processed += 1;
          break;
        }
      } else {
        errorStreak = 0;
      }

      // 永久失败（如该赛季上游没有榜单）：记 err 后跳过，下一轮夜里再整体重扫。
      setMeta(`seedld:err:${league.id}:${link.name}`, fetched.error);
      processed += 1;
      index += 1;
    } else {
      const built = buildLeadersPayload(fetched.parsed, league.name);
      if (!built) {
        const message = "unexpected payload (no usable leader lists)";
        failures.push({ leagueId: league.id, season: link.name, error: message });
        setMeta(`seedld:err:${league.id}:${link.name}`, message);
      } else {
        try {
          const payload = JSON.stringify(built);
          upsertLeagueLeaders(league.id, link.name, link.seasonId, payload);
          setMeta(`seedld:${league.id}:${link.name}`, String(Date.now()));
          saved += 1;
          rawBytes += fetched.text.length;
          slimBytes += payload.length;
          errorStreak = 0;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          failures.push({
            leagueId: league.id,
            season: link.name,
            error: message,
          });
          setMeta(`seedld:err:${league.id}:${link.name}`, message);
        }
      }
      processed += 1;
      index += 1;
    }

    if (index < total) await sleep(REQUEST_GAP_MS);
  }

  return NextResponse.json({
    done: index >= total,
    cursor: index,
    nextCursor: index,
    processed,
    saved,
    total,
    indexSaved,
    blocked,
    partial: processed >= limit && index < total,
    rawBytes,
    slimBytes,
    failures,
    elapsedMs: Date.now() - started,
  });
}
