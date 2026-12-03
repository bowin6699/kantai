import { PREDICTION_DISCLAIMER, getMatchPrediction } from "@/lib/predict";

/**
 * 赛前预测接口。GET /api/predict?matchId=5881226
 *
 * - 只对「未开赛」的比赛给出预测，已开赛/已取消/找不到/历史数据不足时返回 ok:false；
 * - 计算全部在本地 SQLite 上完成（Elo + 泊松），模型进程内缓存 10 分钟；
 * - 返回结果带免责声明「模型预测，仅供参考」，不是官方预测。
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const raw = url.searchParams.get("matchId");
  const matchId = raw == null ? Number.NaN : Number(raw);

  if (!Number.isInteger(matchId) || matchId <= 0) {
    return json({ ok: false, reason: "invalid_match_id", disclaimer: PREDICTION_DISCLAIMER }, 400);
  }

  try {
    const outcome = getMatchPrediction(matchId);
    if (!outcome.ok) {
      // 「没得预测」是正常业务结果，用 200 返回，前端只看 ok 字段。
      return json({ ok: false, reason: outcome.reason, disclaimer: PREDICTION_DISCLAIMER });
    }
    return json({ ok: true, predict: outcome.prediction, disclaimer: PREDICTION_DISCLAIMER });
  } catch (error) {
    console.error("[api/predict] failed for match", matchId, error);
    return json({ ok: false, reason: "internal_error", disclaimer: PREDICTION_DISCLAIMER }, 500);
  }
}
