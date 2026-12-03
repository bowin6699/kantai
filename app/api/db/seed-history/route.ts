/**
 * 历史赛季回填（league_seasons）：给每个联赛抓 10+ 个已完赛赛季的
 * `data/leagues?id=…&season=…` 响应，但**只抽积分榜**存进本地 SQLite。
 *
 * 存储格式（瘦身，约 10–35 KB/条）：
 *   {"season":"2025/2026","table":<上游 table 字段，去掉 teamForm>,
 *    "legend":<图例>,"selectedSeason":"2025/2026"}
 * 上游整份响应 0.8–3 MB（380–3800 场赛程），而赛程本来就在 `matches` 表里，
 * 整份存会让 100 联赛 × 20 赛季膨胀到 ~6 GB；只留积分榜后同样规模约几十 MB。
 *
 * 为什么放进 HTTP 路由：服务器上由 `scripts/seed-history-night.sh` 用本机 curl
 * 串行循环调用，进程随 Next.js 走（不用常驻 shell），进度用 cursor 记录、按行
 * 幂等（已入库的赛季直接跳过），中断后从 cursor 继续。
 *
 *   curl -s "http://127.0.0.1:3100/api/db/seed-history?cursor=0&limit=2&maxSeasons=20"
 *
 * 参数：
 *   cursor     从第几个 (league, season) 开始（响应里的 cursor 即下一次要传的值）
 *   limit      每次最多抓几个赛季（默认 2，1 req/s 建议 1–2）
 *   maxSeasons 每个联赛回填几个赛季（默认 20）
 *   leagues    只处理按赛程数排序的前 N 个联赛（默认 0 = 全部）
 *
 * 限速：请求之间 sleep 1000ms；403/429 退避 15s × 重试次数；单个赛季重试 3 次。
 * 仍失败时分两种：限流/网络类（403/429/5xx/超时/异常页）→ 返回 `blocked:true` 且
 * cursor 不动，让夜间循环歇 5 分钟再从同一季重试；永久失败（404 等，上游确实没有
 * 该赛季）→ 记 meta `seedhs:err:{id}:{season}` 并跳过，不阻塞后面的赛季。
 *
 * 返回体除 cursor 进度外还带 rawBytes / slimBytes（本轮上游原始字节 / 实际入库字节），
 * 方便核对瘦身比例；失败列表在 failures。
 *
 * 安全：与 seed-all 相同——只允许本机 Host（127.0.0.1 / localhost / ::1），
 * 或带 `x-ingest-secret` 头（兼容 seed-all 的 `?secret=`）且等于 INGEST_SECRET。
 */

import { NextResponse } from "next/server";
import {
  getDb,
  getLeagueSeason,
  getMeta,
  setMeta,
  upsertLeagueSeason,
} from "@/lib/db";
import { FM_ORIGIN, UA } from "@/lib/fotmob";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const FIRST_SEASON = 2005;
const FETCH_TRIES = 3;
const REQUEST_GAP_MS = 1_000;
const BACKOFF_403_MS = 15_000;
const DEFAULT_LIMIT = 2;
const MAX_LIMIT = 10;
const DEFAULT_MAX_SEASONS = 20;
const MAX_MAX_SEASONS = 30;

interface LeagueDbRow {
  id: number;
  name: string;
  season: string | null;
  n: number;
}

interface SeasonPair {
  leagueId: number;
  leagueName: string;
  season: string;
}

interface SeasonTarget {
  /** true = 跨年赛季（`2025/2026`），false = 自然年赛季（`2025`）。 */
  slash: boolean;
  /** 最近一个「已完整结束」赛季的起始年。 */
  lastCompleteStart: number;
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

/**
 * 推最近一个已完整结束的赛季：
 *  - 跨年联赛（欧洲主流）：7 月起是 y/y+1，1–6 月是 y-1/y；上一个完整赛季是当前赛季 -1。
 *  - 自然年联赛（MLS / 巴西 / 北欧）：当年赛季还没结束，上一个完整赛季是去年。
 * 存储的 `leagues.season` 只用来判断格式（带 `/` 还是纯年份），年份一律按当天日期算，
 * 免得库里 season 字段陈旧导致少回填一个赛季。
 */
function lastCompleteSeason(storedSeason: string | null): SeasonTarget {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const season = (storedSeason ?? "").trim();
  const slash = season.includes("/");

  if (!season) {
    // 没有赛季字段时按最常见的跨年联赛推断。
    return { slash: true, lastCompleteStart: month >= 7 ? year - 1 : year - 2 };
  }
  if (slash) {
    const currentStart = month >= 7 ? year : year - 1;
    return { slash: true, lastCompleteStart: currentStart - 1 };
  }
  return { slash: false, lastCompleteStart: year - 1 };
}

/** 由「联赛」生成「(联赛, 赛季)」任务列表：有赛程的联赛优先，赛季从新到旧。 */
function buildPairs(leaguesLimit: number, maxSeasons: number): SeasonPair[] {
  const rows = getDb()
    .prepare(
      `SELECT l.id AS id, l.name AS name, l.season AS season, COUNT(m.id) AS n
         FROM leagues l
         LEFT JOIN matches m ON m.league_id = l.id
        GROUP BY l.id
        ORDER BY n DESC, l.id ASC`,
    )
    .all() as unknown as LeagueDbRow[];

  const leagues = leaguesLimit > 0 ? rows.slice(0, leaguesLimit) : rows;
  const pairs: SeasonPair[] = [];

  for (const league of leagues) {
    const target = lastCompleteSeason(league.season);
    for (
      let start = target.lastCompleteStart, count = 0;
      start >= FIRST_SEASON && count < maxSeasons;
      start -= 1, count += 1
    ) {
      pairs.push({
        leagueId: league.id,
        leagueName: league.name,
        season: target.slash ? `${start}/${start + 1}` : String(start),
      });
    }
  }
  return pairs;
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
   * 标记成「永久失败」跳过去。服务器出口 IP 抓久了会被 CloudFront 429/403，
   * 这时夜里循环应该先歇 5 分钟再从同一 cursor 继续。
   */
  retryable: boolean;
}

/** 抓一个赛季的原始 JSON 文本；403/429 退避 15s，其它错误小退避，共 3 次。 */
async function fetchSeason(leagueId: number, season: string): Promise<FetchResult> {
  const url = `${FM_ORIGIN}/api/data/leagues?id=${leagueId}&season=${encodeURIComponent(season)}`;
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
        // 只有 403/429 是「限流，稍后重试」。5xx 实测是 fotmob 对**不存在的赛季**
        // 直接返回 500/502（如 leagues?id=9138&season=2016/2017），重试无用；
        // 但真·上游全站故障也长这样，所以由调用方用「连续 5 个 5xx」判定熔断。
        retryable = response.status === 403 || response.status === 429;
        const wait =
          response.status === 403 || response.status === 429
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
      if (asRecord(asRecord(parsed)?.details) === null) {
        lastError = "unexpected payload (missing details)";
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

/**
 * 上游整份 payload → 瘦身 payload：只留积分榜 / 图例 / 赛季 id。
 * 去掉每个 table group 的 `teamForm`（只对当季有意义，历史赛季不需要）；
 * `data.table` 里的 all/home/away/form/xg 全部保留，否则联赛页的
 * 主客场 / 近况 / xG 过滤器会失效。
 */
function buildSlimPayload(season: string, payload: unknown): string {
  const root = asRecord(payload);
  const rawTable = root?.table;

  const trimGroup = (value: unknown): unknown => {
    const group = asRecord(value);
    if (!group) return value;
    const trimmed: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(group)) {
      if (key !== "teamForm") trimmed[key] = field;
    }
    return trimmed;
  };

  const table = Array.isArray(rawTable)
    ? rawTable.map(trimGroup)
    : rawTable === null || rawTable === undefined
      ? null
      : trimGroup(rawTable);

  const firstGroup = asRecord(Array.isArray(rawTable) ? rawTable[0] : rawTable);
  const groupData = asRecord(firstGroup?.data);
  const nestedTables = groupData?.tables;
  const firstNested = Array.isArray(nestedTables)
    ? asRecord(nestedTables[0])
    : null;
  const legend =
    groupData?.legend ?? firstNested?.legend ?? root?.legend ?? null;

  const details = asRecord(root?.details);
  const selectedSeason =
    typeof details?.selectedSeason === "string" ? details.selectedSeason : null;

  return JSON.stringify({ season, table, legend, selectedSeason });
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

  const pairs = buildPairs(leaguesLimit, maxSeasons);
  const total = pairs.length;
  let index = Math.min(cursor, total);
  let processed = 0;
  let saved = 0;
  let blocked = false;
  let rawBytes = 0;
  let slimBytes = 0;
  // 连续 5xx 计数：单赛季 5xx 是「上游没有这个赛季」，但连续多次说明上游整体故障。
  const OUTAGE_STREAK = 10;
  let errorStreak = 0;
  const failures: { leagueId: number; season: string; error: string }[] = [];

  while (index < total && processed < limit) {
    const pair = pairs[index];
    const metaKey = `seedhs:${pair.leagueId}:${pair.season}`;

    // 已入库的赛季直接跳过（断点续跑的关键；meta 只是给脚本/运维看的冗余标记）。
    // 注意：旧版整份 payload 没有顶层 season 字段，getLeagueSeason 会返回 null，
    // 于是这些行会被当成「未回填」重新抓取，逐条覆盖成瘦身格式。
    if (getLeagueSeason(pair.leagueId, pair.season) !== null) {
      if (getMeta(metaKey) === null) setMeta(metaKey, String(Date.now()));
      index += 1;
      continue;
    }

    const fetched = await fetchSeason(pair.leagueId, pair.season);
    if (!fetched.ok) {
      failures.push({
        leagueId: pair.leagueId,
        season: pair.season,
        error: fetched.error,
      });
      console.warn(
        `[db/seed-history] ${pair.leagueId} ${pair.season} failed: ${fetched.error}`,
      );

      if (fetched.retryable) {
        // 上游限流：cursor 停在这一季，让夜间 shell 歇一会儿再重试，
        // 不把后面几百个赛季一个个撞墙。
        blocked = true;
        processed += 1;
        break;
      }

      // 永久失败（如该赛季上游没有）：记 err 后跳过，下一轮夜里再整体重扫。
      setMeta(`seedhs:err:${pair.leagueId}:${pair.season}`, fetched.error);
      processed += 1;
      index += 1;

      // 连续 5 个「看似永久」的失败，更可能是上游整体挂了：熔断，别把整批赛季标成 err。
      if (/^HTTP 5\d\d$/.test(fetched.error)) {
        errorStreak += 1;
        if (errorStreak >= OUTAGE_STREAK) {
          blocked = true;
          break;
        }
      } else {
        errorStreak = 0;
      }
    } else {
      try {
        const slim = buildSlimPayload(pair.season, fetched.parsed);
        upsertLeagueSeason(pair.leagueId, pair.season, slim);
        setMeta(metaKey, String(Date.now()));
        saved += 1;
        rawBytes += fetched.text.length;
        slimBytes += slim.length;
        errorStreak = 0;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push({
          leagueId: pair.leagueId,
          season: pair.season,
          error: message,
        });
        setMeta(`seedhs:err:${pair.leagueId}:${pair.season}`, message);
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
    blocked,
    partial: processed >= limit && index < total,
    rawBytes,
    slimBytes,
    failures,
    elapsedMs: Date.now() - started,
  });
}
