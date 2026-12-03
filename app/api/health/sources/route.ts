import { resetHealth, snapshot } from "@/lib/sources/health";
import { espnMatchesByDate } from "@/lib/sources/espn";
import { ymd } from "@/lib/fotmob";
import { mirrorSummary } from "@/lib/db";
import { mailStatus } from "@/lib/mail";

/**
 * 数据源健康状态。/api/health/sources
 *   - 默认返回两源的熔断状态、最后一次成功/失败时间；
 *   - `?probe=1` 会真的去探一次 ESPN（拉当天赛程），把结果一并返回。
 *
 * 只读接口，不做鉴权（内容是运维信息，不含密钥）。
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function catalogSafe() {
  try {
    return mirrorSummary();
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const host = (req.headers.get("host") ?? "").split(":")[0];
  if (url.searchParams.get("reset") === "1" && (host === "127.0.0.1" || host === "localhost")) {
    resetHealth();
  }

  const out: Record<string, unknown> = {
    sources: snapshot(),
    // 本地镜像的家底：行数 + 最近写入时间，用来看夜间回填是否真的在运行。
    mirror: catalogSafe(),
    // 发信通道：优先级链 + 阿里云今日已发/上限（用于提前发现额度耗尽）
    mail: (() => {
      try {
        return mailStatus();
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    })(),
    at: new Date().toISOString(),
  };

  if (url.searchParams.get("probe") === "1") {
    const date = ymd(new Date());
    const t0 = Date.now();
    try {
      const data = await espnMatchesByDate(date);
      out.probe = {
        source: "espn",
        ok: true,
        ms: Date.now() - t0,
        leagues: data.leagues.length,
        matches: data.leagues.reduce((n, l) => n + l.matches.length, 0),
      };
    } catch (err) {
      out.probe = {
        source: "espn",
        ok: false,
        ms: Date.now() - t0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return Response.json(out);
}
