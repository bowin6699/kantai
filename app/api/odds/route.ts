import { getLeague, getMatch, getTeam } from "@/lib/db";
import { americanToDecimal, normalizeImplied, roundDecimal } from "@/lib/odds";
import { espnOddsForMatch } from "@/lib/sources/espnOdds";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 比赛赔率（FotMob 上游已不下发赔率，这里转用 ESPN）。
 *
 * GET /api/odds?matchId=5795522
 *
 * 成功：
 *   { ok: true, odds: {
 *       home, draw, away,          // 小数赔率（2 位小数），无值 null
 *       overUnder, over, under,    // 大小球盘口与两侧小数赔率
 *       provider,                  // 数据源 bookmaker，如 "DraftKings"
 *       implied: { home, draw, away }  // 隐含概率（%），已去水位归一到 100
 *   } }
 * 失败（无赔率 / 比赛不在本地镜像 / 参数非法 / 上游失败）：
 *   { ok: false, reason: string }   // 前端整块不渲染
 *
 * 说明：比赛行按 matchId 读本地 SQLite 镜像（`lib/db.ts`），拿到联赛名与主客队名
 * 后再去 ESPN scoreboard 找同一场；匹配逻辑与缓存都在 `lib/sources/espnOdds.ts`。
 */
export async function GET(req: Request): Promise<Response> {
  let matchId = Number.NaN;
  try {
    matchId = Number(new URL(req.url).searchParams.get("matchId") ?? "");
  } catch {
    /* URL 解析失败按参数非法处理 */
  }
  if (!Number.isInteger(matchId) || matchId <= 0) {
    return Response.json({ ok: false, reason: "invalid_match_id" });
  }

  try {
    const match = getMatch(matchId);
    if (!match) return Response.json({ ok: false, reason: "match_not_found" });

    const league = match.league_id !== null ? getLeague(match.league_id) : null;
    const home = match.home_id !== null ? getTeam(match.home_id) : null;
    const away = match.away_id !== null ? getTeam(match.away_id) : null;
    if (!home || !away || !match.utc_time) {
      return Response.json({ ok: false, reason: "incomplete_match" });
    }

    const quote = await espnOddsForMatch({
      leagueId: match.league_id,
      leagueName: league?.name ?? null,
      ccode: league?.ccode ?? null,
      homeName: home.name,
      awayName: away.name,
      utcTime: match.utc_time,
    });
    if (!quote) return Response.json({ ok: false, reason: "no_odds" });

    const homeDecimal = roundDecimal(americanToDecimal(quote.home));
    const drawDecimal = roundDecimal(americanToDecimal(quote.draw));
    const awayDecimal = roundDecimal(americanToDecimal(quote.away));
    // 隐含概率用未舍入的小数赔率算，避免展示值与概率对不上。
    const implied = normalizeImplied({
      home: americanToDecimal(quote.home),
      draw: americanToDecimal(quote.draw),
      away: americanToDecimal(quote.away),
    });

    return Response.json({
      ok: true,
      odds: {
        home: homeDecimal,
        draw: drawDecimal,
        away: awayDecimal,
        overUnder: quote.overUnder,
        over: roundDecimal(americanToDecimal(quote.over)),
        under: roundDecimal(americanToDecimal(quote.under)),
        provider: quote.provider,
        implied,
      },
    });
  } catch {
    // 本地库不可用 / 上游异常：一律静默降级，页面不显示赔率块。
    return Response.json({ ok: false, reason: "unavailable" });
  }
}
