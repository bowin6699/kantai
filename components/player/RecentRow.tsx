import Link from "next/link";
import { matchDay } from "./labels";
import type { RecentMatch } from "@/components/team/types";
import { zhLeague, zhTeam } from "@/lib/zhNames";

function ratingOf(m: RecentMatch): number | null {
  const raw = m.ratingProps?.rating ?? (m as { rating?: number }).rating;
  const n = typeof raw === "string" ? Number(raw) : raw;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

/** 一场比赛的紧凑行（32px），概览与比赛 tab 共用 */
export function RecentRow({ m, potm, p8 }: { m: RecentMatch; potm?: boolean; p8?: string }) {
  const rating = ratingOf(m);
  const date = matchDay(m.matchDate?.utcTime);
  const score =
    typeof m.homeScore === "number" && typeof m.awayScore === "number"
      ? `${m.homeScore}-${m.awayScore}`
      : null;
  const goals = m.goals ?? 0;
  const assists = m.assists ?? 0;

  const body = (
    <>
      <span
        className="w-[42px] shrink-0 fs-14 tabular-nums"
        style={{ color: "var(--fm-ink-4)" }}
      >
        {date}
      </span>
      <span
        className="w-[16px] shrink-0 text-center fs-14 font-semibold"
        style={{ color: "var(--fm-ink-4)" }}
      >
        {m.isHomeTeam ? "主" : "客"}
      </span>
      <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
        {m.opponentTeamName ? zhTeam(m.opponentTeamName) : m.teamName ? zhTeam(m.teamName) : "—"}
      </span>
      <span
        className="hidden max-w-[96px] shrink-0 truncate fs-14 sm:block"
        style={{ color: "var(--fm-ink-4)" }}
      >
        {zhLeague(m.leagueName ?? "")}
      </span>
      {goals > 0 || assists > 0 ? (
        <span
          className="shrink-0 fs-14 font-semibold tabular-nums"
          style={{ color: "var(--color-brand)" }}
        >
          {goals > 0 ? `${goals}球` : ""}
          {goals > 0 && assists > 0 ? " " : ""}
          {assists > 0 ? `${assists}助` : ""}
        </span>
      ) : null}
      {score ? (
        <span
          className="min-w-[38px] shrink-0 rounded-[4px] px-1 py-0.5 text-center fs-14 font-semibold tabular-nums"
          style={{ background: "var(--fm-hover)" }}
        >
          {score}
        </span>
      ) : null}
      {rating ? (
        <span
          className="grid h-[16px] w-[28px] shrink-0 place-items-center rounded-[3px] fs-14 font-semibold tabular-nums"
          style={{
            background: rating >= 7 ? "var(--color-brand)" : "var(--fm-ink-4)",
            color: "var(--fm-card)",
          }}
        >
          {rating.toFixed(1)}
        </span>
      ) : (
        <span className="h-[16px] w-[28px] shrink-0" aria-hidden />
      )}
      {potm && m.playerOfTheMatch ? (
        <span
          className="w-[11px] shrink-0 text-center fs-14 leading-none"
          style={{ color: "var(--color-brand)" }}
          title="全场最佳"
        >
          ★
        </span>
      ) : null}
    </>
  );

  const cls =
    "flex h-[32px] items-center gap-2 border-b px-4 transition-colors last:border-0 hover:bg-[var(--fm-hover)]";
  const style = { borderColor: "var(--fm-line-soft)" };

  return m.id ? (
    <Link href={`/match/${m.id}`} className={cls} style={style} data-p8={p8}>
      {body}
    </Link>
  ) : (
    <div className={cls} style={style} data-p8={p8}>
      {body}
    </div>
  );
}
