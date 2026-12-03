import Link from "next/link";
import { getLeague, getMatch, getTeam, listMatchEvents } from "@/lib/db";
import { zhLeague, zhRound, zhTeam } from "@/lib/zhNames";

/**
 * 本地镜像比赛页：fotmob 与 ESPN 都取不到时，用 SQLite 里的赛程/比分/事件兜底。
 * 只展示确定存在的数据，绝不编造阵容与统计。
 */
export function LocalMatch({ matchId }: { matchId: number }) {
  const m = getMatch(matchId);
  if (!m) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 py-8 text-center">
        <p className="fs-16" style={{ color: "var(--fm-ink-3)" }}>
          这场比赛暂时取不到数据，请稍后再试。
        </p>
        <Link
          href="/"
          className="mt-4 inline-block fs-14 underline underline-offset-2"
          style={{ color: "var(--link)" }}
        >
          返回赛程
        </Link>
      </div>
    );
  }

  const home = m.home_id ? getTeam(m.home_id) : null;
  const away = m.away_id ? getTeam(m.away_id) : null;
  const league = m.league_id ? getLeague(m.league_id) : null;
  let events: ReturnType<typeof listMatchEvents> = [];
  try {
    events = listMatchEvents(matchId);
  } catch {
    events = [];
  }

  const started = m.status === "FT" || m.status === "live";
  const score =
    m.home_score !== null && m.away_score !== null && started
      ? `${m.home_score} - ${m.away_score}`
      : "vs";
  const when = m.utc_time
    ? new Date(m.utc_time).toLocaleString("zh-CN", {
        timeZone: "Asia/Shanghai",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  return (
    <div className="mx-auto w-full max-w-[760px] px-4 py-6">
      <div
        className="rounded-[12px] border p-5"
        style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
      >
        <div
          className="mb-4 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 fs-14"
          style={{ background: "var(--fm-surface-2)", color: "var(--fm-ink-3)" }}
        >
          本地镜像 · 数据截至 {new Date(Number(m.updated_at) * 1000).toLocaleString("zh-CN", {
            timeZone: "Asia/Shanghai",
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </div>

        <div className="mb-3 text-center fs-14" style={{ color: "var(--fm-ink-3)" }}>
          {league ? zhLeague(league.name) : ""}
          {m.round ? ` · ${zhRound(m.round)}` : ""}
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex-1 text-right">
            {home ? (
              <Link href={`/teams/${home.id}/overview`} className="fs-16 font-semibold hover:underline">
                {zhTeam(home.name)}
              </Link>
            ) : (
              <span className="fs-16 font-semibold">主队</span>
            )}
          </div>
          <div className="shrink-0 fs-20 font-semibold tabular-nums">{score}</div>
          <div className="flex-1">
            {away ? (
              <Link href={`/teams/${away.id}/overview`} className="fs-16 font-semibold hover:underline">
                {zhTeam(away.name)}
              </Link>
            ) : (
              <span className="fs-16 font-semibold">客队</span>
            )}
          </div>
        </div>

        {when ? (
          <div className="mt-3 text-center fs-14" style={{ color: "var(--fm-ink-3)" }}>
            {when} · {m.status === "FT" ? "完场" : m.status === "live" ? "进行中" : "未开始"}
          </div>
        ) : null}

        {events.length > 0 ? (
          <ul className="mt-5 space-y-1.5 border-t pt-4" style={{ borderColor: "var(--fm-line-soft)" }}>
            {events.map((e, i) => (
              <li
                key={`${i}-${e.minute}-${e.type}`}
                className="flex items-baseline gap-2 fs-14"
                style={{ color: "var(--fm-ink-2)" }}
              >
                <span className="w-8 shrink-0 text-right tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
                  {e.minute ?? ""}'
                </span>
                <span>{e.player_zh ?? e.player_name ?? ""}</span>
                <span style={{ color: "var(--fm-ink-4)" }}>{e.type === "Goal" ? "进球" : e.type}</span>
                {e.detail ? <span style={{ color: "var(--fm-ink-4)" }}>{e.detail}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}

        <p className="mt-5 text-center fs-14 leading-relaxed" style={{ color: "var(--fm-ink-4)" }}>
          主数据源暂时不可用，本页展示本地镜像的比分与事件。阵容、实时数据稍后恢复。
        </p>
      </div>
    </div>
  );
}
