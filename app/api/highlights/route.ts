import { NO_HIGHLIGHT } from "@/lib/highlights";
import type { HighlightQuery, HighlightResult } from "@/lib/highlights";
import { getMatchHighlights } from "@/lib/sources/hoofoot";

/**
 * GET /api/highlights?matchId=…&home=…&away=…&date=YYYY-MM-DD&league=…&finished=1
 *
 * 比赛详情页的「高光集锦」入口数据（Hoofoot 外链）。返回 `HighlightResult` JSON：
 *  - `matched:false` 是正常结果（没有集锦 / 未匹配 / 未完赛），不是错误；
 *  - 只要参数不全、参数非法、内部异常，一律 HTTP 200 + `NO_HIGHLIGHT`，
 *    绝不让集锦接口把比赛详情页打成 500；
 *  - 结果在 route 上再缓存 5 分钟（+10 分钟 SWR），与模块内的 SQLite 缓存叠加，
 *    热门比赛页高并发打开时也不会连续打外网。
 */

const CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=600";

/** 统一的 200 + JSON 响应（含错误降级，永不 500）。 */
function jsonResponse(result: HighlightResult): Response {
  return new Response(JSON.stringify(result), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": CACHE_CONTROL,
    },
  });
}

/** `finished` 参数：`1/true/yes` → true，`0/false/no` → false，其它/缺失 → null。 */
function parseFinished(raw: string | null): boolean | null {
  if (raw == null) return null;
  const value = raw.trim().toLowerCase();
  if (value === "1" || value === "true" || value === "yes" || value === "y") {
    return true;
  }
  if (value === "0" || value === "false" || value === "no" || value === "n") {
    return false;
  }
  return null;
}

/** 校验 `YYYY-MM-DD`；非法（含 2026-02-31 这种溢出日期）返回 null。 */
function parseDateParam(raw: string | null): string | null {
  if (raw == null) return null;
  const text = raw.trim();
  const matched = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!matched) return null;
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  const day = Number(matched[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12) return null;
  const ms = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(ms)) return null;
  if (new Date(ms).toISOString().slice(0, 10) !== text) return null;
  return text;
}

function readParam(params: URLSearchParams, key: string): string {
  return (params.get(key) ?? "").trim();
}

export async function GET(request: Request): Promise<Response> {
  try {
    const { searchParams } = new URL(request.url);

    const matchId = readParam(searchParams, "matchId");
    const homeName = readParam(searchParams, "home");
    const awayName = readParam(searchParams, "away");
    const finished = parseFinished(searchParams.get("finished"));

    // 参数不足 / 缺 finished：直接负结果，不发外网请求。
    if (!matchId || !homeName || !awayName || finished == null) {
      return jsonResponse(NO_HIGHLIGHT);
    }

    const dateParam = searchParams.get("date");
    const datePart = parseDateParam(dateParam);
    // date 传了但格式非法 → 视为坏参数，直接负结果（绝不带着错日期去匹配）。
    if (dateParam != null && dateParam.trim() !== "" && datePart == null) {
      return jsonResponse(NO_HIGHLIGHT);
    }
    const leagueName = readParam(searchParams, "league") || null;

    const query: HighlightQuery = {
      matchId,
      homeName,
      awayName,
      // 匹配只需要日期（hoofoot 卡片只到天），用当天 12:00Z 当锚点，
      // 避免 UTC 日期被时区挤到相邻一天；TTL 也据此判断「是否刚结束」。
      utcTime: datePart ? `${datePart}T12:00:00.000Z` : null,
      finished,
      leagueName,
    };

    const result = await getMatchHighlights(query);
    return jsonResponse(result);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[api/highlights] failed: ${reason}`);
    return jsonResponse(NO_HIGHLIGHT);
  }
}
