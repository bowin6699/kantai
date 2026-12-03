import type { FmMatchesResponse } from "@/lib/fotmob";
import { revalidateFor, upstreamUrl, UA, FM_ORIGIN } from "@/lib/fotmob";
import { restoreMissingVs } from "@/lib/article";
import { restoreLeadingTeam } from "@/lib/translateGuard";
import { localizeNews } from "@/lib/translate";
import { isReachableNewsItem } from "@/lib/newsFilter";
import { espnMatchesByDate, espnNews } from "@/lib/sources/espn";
import {
  espnLeagueFallback,
  espnPlayerFallback,
  espnTeamFallback,
} from "@/lib/sources/espnMap";
import { localMatchesByDate } from "@/lib/sources/local";
import { isTripped, recordFail, recordOk } from "@/lib/sources/health";
import {
  adaptiveRevalidate,
  isTodayDate,
  isHotScheduleDate,
  matchesDateCacheControl,
  matchesDateRevalidate,
} from "@/lib/matchTtl";
import { mergeTodayLiveIfNeeded } from "@/lib/todayLiveMerge";
import { peekSingleflight, singleFlightJson } from "@/lib/matchesSingleflight";
import { allowUpstream, noteCoalesced, noteError, noteSnapshot } from "@/lib/upstreamGuard";
import { readSnapshot, saveSnapshot, TODAY_SNAPSHOT_MAX_AGE_MS } from "@/lib/fmSnapshot";
import { fetchWithXmas } from "@/lib/fotmobXmas";
import { NextRequest } from "next/server";

/**
 * Transparent proxy to www.fotmob.com/api/*
 *   /api/fm/data/matches?date=20261111  ->  /api/data/matches?date=20261111
 *   /api/fm/worldnews?lang=en           ->  /api/worldnews?lang=en
 *
 * Keeps the upstream origin/UA/Referer server-side so the browser never talks
 * to fotmob.com directly (no CORS, no referer leak, no IP exposure per visitor).
 *
 * Fallback: `data/matches` 与 `worldnews`/`topnews` 在 fotmob 挂掉时会切到
 * ESPN（lib/sources/espn.ts），返回**同构 JSON**，组件层无感知。可用
 * `/api/health/sources` 查看每个源的健康状态与熔断情况。
 *
 * `worldnews` / `topnews` with `lang=zh` additionally localise `title` through
 * lib/translate.ts (SQLite-cached). Every other path, and any translation
 * failure, returns the upstream bytes untouched — localisation must never turn
 * a working proxy into a 502.
 */

// lib/translate.ts opens node:sqlite and reads server-side API keys.
export const runtime = "nodejs";

const NEWS_TARGETS = new Set(["worldnews", "topnews"]);

/** 只在本机（服务器上 curl）允许强制指定数据源，方便验证备用链路。 */
function forceSource(req: NextRequest): "espn" | "fotmob" | null {
  const v = req.nextUrl.searchParams.get("__src");
  if (v !== "espn" && v !== "fotmob") return null;
  const host = (req.headers.get("host") ?? "").split(":")[0];
  return host === "127.0.0.1" || host === "localhost" ? v : null;
}

async function upstream(key: string, revalidate: number): Promise<Response> {
  if (process.env.FM_FORCE_FAIL === "1") throw new Error("fotmob disabled by FM_FORCE_FAIL");
  // Round 40：x-mas 签名门禁 + 401 自愈（fetchWithXmas 内部重试一次）。
  return fetchWithXmas(upstreamUrl(key), {
    headers: {
      "User-Agent": UA,
      Accept: "application/json, text/plain, */*",
      Referer: `${FM_ORIGIN}/`,
      "Accept-Language": "en-US,en;q=0.9",
    },
    next: { revalidate },
  });
}

interface CoalescedResult {
  status: number;
  ok: boolean;
  body: string;
  /** 上游 401 时带的 `x-mas-rejected` 原因（missing / bad-signature / code-expired …）。 */
  xmasRejected?: string | null;
}

/**
 * 单飞合并：同一个 key 的并发请求只真正打一次上游。
 * 首页/日期条在高峰时会被很多人同时刷新同一个 `data/matches?date=`，合并后
 * 上游请求数从「并发数」降到「1 次/缓存周期」。
 */
const inFlight = new Map<string, Promise<CoalescedResult>>();

function fetchCoalesced(key: string, revalidate: number): Promise<CoalescedResult> {
  const existing = inFlight.get(key);
  if (existing) {
    noteCoalesced();
    return existing;
  }
  const pending = (async (): Promise<CoalescedResult> => {
    const res = await upstream(key, revalidate);
    const body = await res.text();
    return {
      status: res.status,
      ok: res.ok,
      body,
      xmasRejected: res.headers.get("x-mas-rejected"),
    };
  })();
  inFlight.set(key, pending);
  const clear = () => {
    if (inFlight.get(key) === pending) inFlight.delete(key);
  };
  pending.then(clear, clear);
  return pending;
}

/* ------------------ 跨零点 LIVE 合并（Round 32） ------------------ */
/**
 * FotMob 的 `data/matches?date=` 是 UTC 日历日：北京时间 22:30–23:45 开球的
 * 欧洲比赛，其 UTC 日期还在「昨天」。过了北京 00:00 后它们仍在踢，却不在
 * 「今天」视图里 —— 首页 LIVE 统计为 0、点直播为空。
 *
 * 处理：只对「今天」视图额外取 date-1 的「昨天桶」，把其中 `started && !finished`
 * 的场次并入今天（lib/todayLiveMerge.ts）。昨天桶走**同一套** singleflight +
 * 25s 微缓存 + 令牌桶，因此稳态下每个 25s 窗口最多多一次上游取数，
 * 不会引入每请求的外部风暴。
 */

interface YesterdayLoad {
  data: FmMatchesResponse | null;
  /** 数据来源：upstream / micro / shared / snapshot / espn / local / none。 */
  via: string;
}

interface TodayMergeResult {
  body: string;
  /** 合并进来的场次数；0 = 未改写 body。 */
  merged: number;
  /** 昨天桶取自哪里（写进 X-Live-Merge-Source，便于排障）。 */
  via: string;
}

/** 从 fotmob 取昨天桶：复用今日的 singleflight/微缓存/令牌桶，避免额外出网风暴。 */
async function loadYesterdayFromFotmob(yesterdayDate: string): Promise<YesterdayLoad> {
  const key = `data/matches?date=${yesterdayDate}`;
  // 与 /api/fm 常规分级一致：北京凌晨的昨天桶仍可能有刚结束/加时场次（120s 档）。
  const revalidate = matchesDateRevalidate(yesterdayDate) ?? 120;
  try {
    const sf = await singleFlightJson<CoalescedResult>(
      key,
      async () => {
        if (!allowUpstream()) {
          return { status: 0, ok: false, body: "" };
        }
        return fetchCoalesced(key, revalidate);
      },
      (v) => Buffer.byteLength(v.body, "utf8"),
      { shouldCache: (v) => v.ok },
    );
    if (!sf.value.ok) return { data: null, via: "none" };
    // 注意：leader 的 microAgeMs 是 0（刚写入）而非 null，所以要先看 upstreamFetched。
    const via = sf.upstreamFetched ? "upstream" : sf.microAgeMs != null ? "micro" : "shared";
    // 昨天快照：降级路径（限流/上游抖动）下今天视图仍能靠它继续合并。
    if (sf.upstreamFetched) saveSnapshot(key, sf.value.body);
    return {
      data: JSON.parse(sf.value.body) as FmMatchesResponse,
      via,
    };
  } catch {
    return { data: null, via: "none" };
  }
}

/** 降级路径：昨天桶从磁盘快照读（纯本地 I/O，不出网）。 */
async function loadYesterdayFromSnapshot(yesterdayDate: string): Promise<YesterdayLoad> {
  try {
    const body = await readSnapshot(`data/matches?date=${yesterdayDate}`);
    if (!body) return { data: null, via: "none" };
    return { data: JSON.parse(body) as FmMatchesResponse, via: "snapshot" };
  } catch {
    return { data: null, via: "none" };
  }
}

/** 降级路径：昨天桶走 ESPN 备用源（ESPN 自身有 30s Next Data Cache）。 */
async function loadYesterdayFromEspn(yesterdayDate: string): Promise<YesterdayLoad> {
  try {
    return { data: await espnMatchesByDate(yesterdayDate), via: "espn" };
  } catch {
    return { data: null, via: "none" };
  }
}

/** 降级路径：昨天桶走本地镜像（同步 SQLite 读取，代价很低）。 */
async function loadYesterdayFromLocal(yesterdayDate: string): Promise<YesterdayLoad> {
  try {
    return { data: localMatchesByDate(yesterdayDate), via: "local" };
  } catch {
    return { data: null, via: "none" };
  }
}

/**
 * 今天视图的出口：把昨天桶里仍在踢的场次并进 body。
 *
 * - 非今天日期 / body 解析失败 / 昨天取不到 → 原样返回 body（行为与 Round 31 完全一致）；
 * - 0 场合并时也不重新序列化，避免无谓改写；
 * - 这是 BFF 与首页 SSR 共用的唯一合并入口。
 */
async function applyTodayLiveMerge(
  date: string,
  body: string,
  loadYesterday: (yesterdayDate: string) => Promise<YesterdayLoad>,
): Promise<TodayMergeResult> {
  if (!isTodayDate(date)) return { body, merged: 0, via: "none" };
  let today: FmMatchesResponse;
  try {
    today = JSON.parse(body) as FmMatchesResponse;
  } catch {
    return { body, merged: 0, via: "none" };
  }
  if (!today || !Array.isArray(today.leagues)) return { body, merged: 0, via: "none" };

  let via = "none";
  const outcome = await mergeTodayLiveIfNeeded(date, today, async (yesterdayDate) => {
    const loaded = await loadYesterday(yesterdayDate);
    via = loaded.via;
    return loaded.data;
  });
  if (outcome.merged.length === 0) return { body, merged: 0, via };
  return { body: JSON.stringify(outcome.data), merged: outcome.merged.length, via };
}

/**
 * 快照兜底响应：`no-store` 让浏览器不要缓存旧数据 —— 令牌一恢复，下一次请求
 * 立刻回到新鲜数据；限流期间每次请求都很便宜（本地磁盘 + 内存）。
 */
function snapshotResponse(body: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Data-Source": "snapshot",
      ...extra,
    },
  });
}

/**
 * 默认 JSON 响应头。
 * @param opts.cacheControl 覆盖默认的 `public, s-maxage=.., stale-while-revalidate=..`
 *   （赛程接口按「今天/历史/未来」分级给出，见 lib/matchTtl.ts）。
 * @param opts.extra        额外响应头（X-Upstream-Fetch / X-Micro-Age 等可观测性字段）。
 */
function jsonHeaders(
  revalidate: number,
  source: string,
  opts: { cacheControl?: string; extra?: Record<string, string> } = {},
) {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control":
      opts.cacheControl ??
      `public, s-maxage=${revalidate}, stale-while-revalidate=${revalidate * 4}`,
    "X-Data-Source": source,
    ...(opts.extra ?? {}),
  };
}

/** 新闻列表：先剔除国内打不开的源，lang=zh 时翻译标题。 */
async function shapeNews(
  body: string,
  req: NextRequest,
  revalidate: number,
  source: string,
): Promise<Response | null> {
  const headers = jsonHeaders(revalidate, source);
  try {
    const data: unknown = JSON.parse(body);
    if (!Array.isArray(data)) return null;
    const reachable = (data as { page?: { url?: string } }[]).filter(isReachableNewsItem);
    if (req.nextUrl.searchParams.get("lang") === "zh") {
      const localized = await localizeNews(
        reachable as { id: string; title: string; [key: string]: unknown }[],
        "zh",
      );
      // 智谱逐标题翻译会吞掉 “vs.”，再被 squeezeCjkSpaces 粘成「布鲁日利物浦」；
      // 在列表出口统一补回（title-fix 只在 /news 用，首页新闻栏也要一致）。
      const repaired = (localized as unknown as {
        title?: string;
        page?: { url?: string };
      }[]).map((item, idx) => {
        const title = typeof item.title === "string" ? item.title : "";
        const url = item.page?.url ?? null;
        const enTitle =
          (reachable[idx] as { title?: string } | undefined)?.title ?? "";
        const fixed = restoreLeadingTeam(enTitle, restoreMissingVs(title, url));
        return fixed === title ? item : { ...item, title: fixed };
      });
      return new Response(JSON.stringify(repaired), { headers });
    }
    return new Response(JSON.stringify(reachable), { headers });
  } catch {
    return null;
  }
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  const { path } = await ctx.params;
  const target = path.join("/");
  const search = req.nextUrl.search.replace(/[?&]__src=(espn|fotmob)/, "");
  const key = `${target}${search}`;
  // 静态策略给出兜底节奏，自适应策略（按比赛时钟/日期远近）优先。
  const revalidate = adaptiveRevalidate(key) ?? revalidateFor(key);
  const envForced = process.env.FM_FORCE_SOURCE === "espn" ? "espn" : null;
  const force = envForced ?? forceSource(req);

  // 赛程列表（data/matches?date=）的日期分级：今天 / 历史 / 未来。
  // 今天额外走进程内 singleflight + 25s 微缓存，历史/未来继续靠 Next Data Cache。
  const scheduleDate =
    target === "data/matches" ? (req.nextUrl.searchParams.get("date") ?? "") : "";
  const isSchedule = /^\d{8}$/.test(scheduleDate);
  const isTodaySchedule = isSchedule && isTodayDate(scheduleDate);
  // Round 34：UTC「昨天」桶同样是跨零点热区 —— 北京凌晨刚结束/仍在踢的场次都在里面。
  // 它必须和今天桶一样走 singleflight + 25s 微缓存 + no-store，否则列表会比详情页
  // 慢 120s 以上，出现「详情已 FT、首页仍未结束」。
  const isHotSchedule = isSchedule && isHotScheduleDate(scheduleDate);
  const scheduleCacheControl = isSchedule ? matchesDateCacheControl(scheduleDate) : null;
  const singleflightKey = isHotSchedule ? `data/matches?date=${scheduleDate}` : "";

  /**
   * 赛程接口响应头：
   *   今天 —— `Cache-Control: no-store`（C 层防滞后：浏览器/中间代理绝不能缓存）
   *   + `X-Upstream-Fetch: 0|1`（本次请求是否真正出网，供并发验证与排障）
   *   + `X-Micro-Age`（命中 25s 微缓存时距写入的毫秒数）
   *   + `X-Live-Merged`（今天视图恒带：从昨天桶并入的仍在踢的场次数）
   *   + `X-Live-Merge-Source`（昨天桶取自 upstream/micro/snapshot/espn/local）
   * 历史/未来 —— 分级 `s-maxage`（6h / 15min），不带任何合并头（行为与之前完全一致）。
   */
  const scheduleJsonHeaders = (
    source: string,
    opts: {
      upstreamFetched?: boolean;
      microAgeMs?: number | null;
      liveMerged?: number;
      liveMergeSource?: string;
    } = {},
  ) => {
    const extra: Record<string, string> = {};
    if (isHotSchedule) {
      extra["X-Upstream-Fetch"] = opts.upstreamFetched ? "1" : "0";
      if (opts.microAgeMs != null) extra["X-Micro-Age"] = String(opts.microAgeMs);
    }
    if (isTodaySchedule) {
      extra["X-Live-Merged"] = String(opts.liveMerged ?? 0);
      if (opts.liveMergeSource) extra["X-Live-Merge-Source"] = opts.liveMergeSource;
    }
    return jsonHeaders(revalidate, source, {
      cacheControl: scheduleCacheControl ?? undefined,
      extra,
    });
  };

  const fotmobAllowed = force !== "espn" && !isTripped("fotmob");

  if (fotmobAllowed) {
    // 今日赛程：先看 25s 微缓存。即使令牌桶已经打满，也能把「几十秒内刚取过
    // 的新鲜数据」直接返回，而不是退到可能很旧的磁盘快照。
    if (isHotSchedule) {
      const peeked = peekSingleflight<CoalescedResult>(singleflightKey);
      if (peeked?.value.ok) {
        recordOk("fotmob");
        if (isTodaySchedule) {
          const merged = await applyTodayLiveMerge(
            scheduleDate,
            peeked.value.body,
            loadYesterdayFromFotmob,
          );
          return new Response(merged.body, {
            headers: scheduleJsonHeaders("fotmob", {
              upstreamFetched: false,
              microAgeMs: peeked.ageMs,
              liveMerged: merged.merged,
              liveMergeSource: merged.via,
            }),
          });
        }
        return new Response(peeked.value.body, {
          headers: scheduleJsonHeaders("fotmob", {
            upstreamFetched: false,
            microAgeMs: peeked.ageMs,
          }),
        });
      }
    }

    // 第一层闸门：令牌桶。今日赛程把闸门**放进 singleflight 的 loader**：
    // N 个并发只消耗 1 个令牌。若在 loader 外判断，10 个并发用户会一口气打光 burst，
    // 紧接着连历史/未来请求也会被误伤退到快照（实测踩过）。没抢到令牌的请求直接落
    // 到磁盘快照；用户看到的是几十秒前的数据，而不是错误页或「本地存档」横幅。
    try {
      // 今日赛程走 singleflight：N 个并发只发 1 次上游 + 25s 微缓存。
      let out: CoalescedResult;
      let upstreamFetched = true;
      let microAgeMs: number | null = null;
      if (isHotSchedule) {
        const sf = await singleFlightJson<CoalescedResult>(
          singleflightKey,
          async () => {
            if (!allowUpstream()) {
              // status 0 = 令牌桶拒绝：不写微缓存、也不计上游错误（下方跳过）。
              return { status: 0, ok: false, body: "" };
            }
            return fetchCoalesced(key, revalidate);
          },
          (v) => Buffer.byteLength(v.body, "utf8"),
          { shouldCache: (v) => v.ok },
        );
        out = sf.value;
        upstreamFetched = sf.upstreamFetched;
        microAgeMs = sf.microAgeMs;
      } else if (allowUpstream()) {
        out = await fetchCoalesced(key, revalidate);
      } else {
        // 令牌桶拒绝：和原来一样直接落到下面的快照层。
        out = { status: 0, ok: false, body: "" };
      }

      if (out.ok) {
        recordOk("fotmob");
        if (NEWS_TARGETS.has(target)) {
          const shaped = await shapeNews(out.body, req, revalidate, "fotmob");
          if (shaped) return shaped;
        }
        // 新闻要按 lang 整形，存原文快照没有意义；其余接口存原文即可。
        // 命中 25s 微缓存时 body 只是「刚取过的同一份上游数据」，不要刷新快照 mtime——
        // 否则 isTodaySchedule 的 120s 新鲜度门槛会把「最后一次请求时间」误当「数据时间」。
        if (!NEWS_TARGETS.has(target) && (upstreamFetched || !isHotSchedule)) {
          saveSnapshot(key, out.body);
        }
        // 今天视图：把昨天桶里仍在踢的场次并进来（跨零点 LIVE 修复）。
        if (isTodaySchedule) {
          const merged = await applyTodayLiveMerge(
            scheduleDate,
            out.body,
            loadYesterdayFromFotmob,
          );
          return new Response(merged.body, {
            headers: scheduleJsonHeaders("fotmob", {
              upstreamFetched,
              microAgeMs,
              liveMerged: merged.merged,
              liveMergeSource: merged.via,
            }),
          });
        }
        return new Response(out.body, {
          headers: scheduleJsonHeaders("fotmob", { upstreamFetched, microAgeMs }),
        });
      }

      if (out.status !== 0) {
        // 只有「限流」(403/429) 才算上游故障。404/5xx 多半是上游对某个不存在的
        // 赛季/资源的正常回应（例如 data/leagues?id=9138&season=2016 一直 502，
        // 或 data/coach 直接 404），把它们计进熔断会让整站被误判为故障并全局降级
        // 到 ESPN —— 曾因此导致首页/比赛页整片英文。
        // 真故障（网络层失败）走下面的 catch；上游全站 5xx 时每个请求也会自然回落到备用源。
        //
        // Round 40：401（x-mas 签名门禁）必须计失败。此前 401 落进 else 记成
        // recordOk，健康检查显示 fails:0，故障被静默掩盖，熔断永不触发。
        noteError();
        if (out.status === 403 || out.status === 429) {
          recordFail("fotmob", `HTTP ${out.status}`);
        } else if (out.status === 401) {
          recordFail(
            "fotmob",
            `HTTP 401${out.xmasRejected ? ` (x-mas-rejected: ${out.xmasRejected})` : ""}`,
          );
        } else {
          recordOk("fotmob");
        }
        if (out.status === 404) {
          return Response.json({ error: "upstream 404", path: key }, { status: 404 });
        }
      }
    } catch (err) {
      noteError();
      recordFail("fotmob", err instanceof Error ? err.message : "network");
    }

    // 限流或上游报错：先看有没有同一 key 的历史快照，有就先顶上。
    // Round 40：「今天」的赛程视图加 ≤120s 新鲜度门槛 —— 上游 401 时若命中几个小时前
    // 的陈旧快照（开球前 0-0），会把首页实时比分锁死在静态状态；过期就跳过，
    // 继续走下面的 ESPN 实时备用源。历史日期/非今日仍用 7 天默认快照。
    const snap = await readSnapshot(
      key,
      isTodaySchedule || isHotSchedule
        ? { maxAgeMs: TODAY_SNAPSHOT_MAX_AGE_MS }
        : undefined,
    );
    if (snap) {
      noteSnapshot();
      if (isTodaySchedule) {
        // 降级时也别丢跨零点 LIVE：从昨天桶的磁盘快照继续合并（纯本地 I/O）。
        const merged = await applyTodayLiveMerge(
          scheduleDate,
          snap,
          loadYesterdayFromSnapshot,
        );
        return snapshotResponse(merged.body, {
          "X-Upstream-Fetch": "0",
          "X-Live-Merged": String(merged.merged),
          "X-Live-Merge-Source": merged.via,
        });
      }
      if (isHotSchedule) {
        return snapshotResponse(snap, { "X-Upstream-Fetch": "0" });
      }
      return snapshotResponse(snap);
    }
  }

  /* ------------------------ 备用源：ESPN ------------------------ */
  try {
    if (target === "data/matches") {
      const date = req.nextUrl.searchParams.get("date") ?? "";
      if (/^\d{8}$/.test(date)) {
        const payload = await espnMatchesByDate(date);
        recordOk("espn");
        const body = JSON.stringify(payload);
        if (isTodaySchedule) {
          const merged = await applyTodayLiveMerge(scheduleDate, body, loadYesterdayFromEspn);
          return new Response(merged.body, {
            headers: scheduleJsonHeaders("espn", {
              upstreamFetched: false,
              liveMerged: merged.merged,
              liveMergeSource: merged.via,
            }),
          });
        }
        return new Response(body, {
          headers: scheduleJsonHeaders("espn", { upstreamFetched: false }),
        });
      }
    }

    if (NEWS_TARGETS.has(target)) {
      const items = await espnNews("all", 24);
      const reachable = items.filter((i) => isReachableNewsItem(i as { page?: { url?: string } }));
      const out =
        req.nextUrl.searchParams.get("lang") === "zh"
          ? await localizeNews(reachable as unknown as { id: string; title: string; [key: string]: unknown }[], "zh")
          : reachable;
      recordOk("espn");
      return new Response(JSON.stringify(out), { headers: jsonHeaders(revalidate, "espn") });
    }

    // 联赛积分榜 / 球队页 / 球员页：fotmob 挂了就用 ESPN 拼同构 payload。
    // 映射不出来时抛错 → 落到 502，让页面走已有的降级逻辑，不返回空表。
    const id = req.nextUrl.searchParams.get("id") ?? "";
    if (target === "data/leagues") {
      const payload = await espnLeagueFallback(id, req.nextUrl.searchParams.get("season"));
      recordOk("espn");
      return new Response(JSON.stringify(payload), {
        headers: jsonHeaders(revalidate, "espn"),
      });
    }
    if (target === "data/teams") {
      const payload = await espnTeamFallback(id);
      recordOk("espn");
      return new Response(JSON.stringify(payload), {
        headers: jsonHeaders(revalidate, "espn"),
      });
    }
    if (target === "data/playerData") {
      const payload = await espnPlayerFallback(id);
      recordOk("espn");
      return new Response(JSON.stringify(payload), {
        headers: jsonHeaders(revalidate, "espn"),
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "fallback failed";
    // 映射失败（"没有可用的 ESPN 映射"/"NOT_A_TABLE" 等）是我们自己的覆盖度问题，
    // ESPN 本身是健康的 —— 不能因此把 ESPN 熔断掉。只有网络/HTTP 故障才计入。
    if (/fetch|network|timeout|abort|socket|ECONN|ENOTFOUND|HTTP (4\d\d|5\d\d)/i.test(msg)) {
      recordFail("espn", msg);
    } else {
      recordOk("espn");
    }
  }

  /* --------------------- 最后一层：本地镜像 --------------------- */
  if (target === "data/matches") {
    const date = req.nextUrl.searchParams.get("date") ?? "";
    if (/^\d{8}$/.test(date)) {
      try {
        const payload = localMatchesByDate(date);
        if (payload.leagues.length > 0) {
          const body = JSON.stringify(payload);
          if (isTodaySchedule) {
            const merged = await applyTodayLiveMerge(
              scheduleDate,
              body,
              loadYesterdayFromLocal,
            );
            return new Response(merged.body, {
              headers: scheduleJsonHeaders("local", {
                upstreamFetched: false,
                liveMerged: merged.merged,
                liveMergeSource: merged.via,
              }),
            });
          }
          return new Response(body, {
            headers: scheduleJsonHeaders("local", { upstreamFetched: false }),
          });
        }
      } catch {
        /* 本地也挂了就返回 502 */
      }
    }
  }

  return Response.json(
    { error: "all sources failed", path: key, sources: ["fotmob", "espn"] },
    { status: 502 },
  );
}
