import Link from "next/link";
import { matchDay } from "./labels";
import { ratingBg } from "@/components/team/rating";
import type { RecentMatch } from "@/components/team/types";
import { zhLeague, zhTeam } from "@/lib/zhNames";

function ratingOf(m: RecentMatch): number | null {
  const raw = m.ratingProps?.rating ?? (m as { rating?: number }).rating;
  const n = typeof raw === "string" ? Number(raw) : raw;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

/** 一场比赛的紧凑行（触屏 44 / 桌面 36），概览与比赛 tab 共用 */
export function RecentRow({ m, potm, p8 }: { m: RecentMatch; potm?: boolean; p8?: string }) {
  const rating = ratingOf(m);
  const date = matchDay(m.matchDate?.utcTime);
  const score =
    typeof m.homeScore === "number" && typeof m.awayScore === "number"
      ? `${m.homeScore}-${m.awayScore}`
      : null;
  const goals = m.goals ?? 0;
  const assists = m.assists ?? 0;

  // 次级文字默认 ink-4（白卡上 4.94）；整行悬停变 hover 底时切到 ink-3（ink-4 在 hover 底上只有 4.39）
  const sub = "text-ink-4 group-hover:text-ink-3";

  const body = (
    <>
      <span className={`w-11 shrink-0 fs-14 tabular-nums ${sub}`}>{date}</span>
      <span className={`w-4 shrink-0 text-center fs-14 font-semibold ${sub}`}>
        {m.isHomeTeam ? "主" : "客"}
      </span>
      <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
        {m.opponentTeamName ? zhTeam(m.opponentTeamName) : m.teamName ? zhTeam(m.teamName) : "—"}
      </span>
      <span className={`hidden max-w-24 shrink-0 truncate fs-14 sm:block ${sub}`}>
        {zhLeague(m.leagueName ?? "")}
      </span>
      {goals > 0 || assists > 0 ? (
        <span className="shrink-0 fs-14 font-semibold tabular-nums text-brand-text">
          {goals > 0 ? `${goals}球` : ""}
          {goals > 0 && assists > 0 ? " " : ""}
          {assists > 0 ? `${assists}助` : ""}
        </span>
      ) : null}
      {score ? (
        <span className="inline-flex h-6 min-w-10 shrink-0 items-center justify-center rounded-sm bg-hover px-1 fs-14 font-semibold tabular-nums group-hover:bg-[var(--fm-press)]">
          {score}
        </span>
      ) : null}
      {/* 评分块：分档底色 + --fm-rate-ink 字；无评分为 --fm-rate-none 底的「—」，保持列对齐 */}
      {rating ? (
        <span
          className="grid h-5 w-8 shrink-0 place-items-center rounded-sm fs-14 font-semibold tabular-nums"
          style={{ background: ratingBg(rating), color: "var(--fm-rate-ink)" }}
        >
          {rating.toFixed(1)}
        </span>
      ) : (
        <span
          aria-hidden
          className="grid h-5 w-8 shrink-0 place-items-center rounded-sm fs-14 font-semibold"
          style={{ background: "var(--fm-rate-none)", color: "var(--fm-rate-ink)" }}
        >
          —
        </span>
      )}
      {potm && m.playerOfTheMatch ? (
        <span
          role="img"
          aria-label="全场最佳"
          title="全场最佳"
          className="w-3 shrink-0 text-center fs-14 text-brand-text"
        >
          ★
        </span>
      ) : null}
    </>
  );

  // 数据行：触屏/窄屏 44 高（命中区），≥1024 精确指针 36 高（保持桌面密度）
  const cls =
    "group flex min-h-row-dense items-center gap-2 border-b border-line-soft px-4 py-1 transition-colors last:border-0 hover:bg-hover";

  return m.id ? (
    <Link href={`/match/${m.id}`} className={`${cls} fm-focus-inset`} data-p8={p8}>
      {body}
    </Link>
  ) : (
    <div className={cls} data-p8={p8}>
      {body}
    </div>
  );
}
