"use client";

import Link from "next/link";
import type { H2HMatch } from "@/lib/matchTypes";
import { teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import type { FmTableRow } from "@/lib/fotmob";

export function H2HPanel({ matches }: { matches: H2HMatch[] }) {
  const { t, lang } = useI18n();
  if (!matches?.length)
    return (
      <div className="px-4 py-12 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
        {t("noData")}
      </div>
    );

  return (
    <div className="px-3 py-3">
      <div className="mb-1.5 px-1 fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
        {t("h2h")}
      </div>
      {matches.slice(0, 12).map((m, i) => {
        const d = new Date(m.time.utcTime);
        return (
          <div
            key={i}
            className="flex items-center gap-2 border-b py-2 last:border-0"
            style={{ borderColor: "var(--fm-line-soft)" }}
          >
            <span
              className="w-11 shrink-0 fs-14 font-semibold tabular-nums"
              style={{ color: "var(--fm-ink-4)" }}
            >
              {d.getFullYear()}
            </span>
            <span className="min-w-0 flex-1 truncate text-right fs-14 font-semibold">
              {zhTeam(m.home?.name, lang)}
            </span>
            <img
              src={teamLogo(m.home?.id ?? 0)}
              alt=""
              width={15}
              height={15}
              className="h-[15px] w-[15px] object-contain" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
            />
            <span
              className="min-w-[46px] rounded-[4px] px-1 py-0.5 text-center fs-14 font-semibold tabular-nums"
              style={{ background: "var(--fm-hover)" }}
            >
              {m.status?.scoreStr || "vs"}
            </span>
            <img
              src={teamLogo(m.away?.id ?? 0)}
              alt=""
              width={15}
              height={15}
              className="h-[15px] w-[15px] object-contain" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
            />
            <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
              {zhTeam(m.away?.name, lang)}
            </span>
            <span
              className="hidden w-24 shrink-0 truncate text-right fs-14 sm:block"
              style={{ color: "var(--fm-ink-4)" }}
            >
              {zhLeague(m.league?.name, lang)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* 与 LeagueTable 的 qualBar 保持同一套语义色：
   欧战/升级 = 主色蓝（资格赛浅一档）· 降级 = 酒红 · 其他 = 墨色阶梯 */
const QUAL_COLOR: Record<string, string> = {
  champions_league: "var(--blue)",
  champions_league_qualification: "color-mix(in srgb, var(--blue) 58%, var(--fm-ink))",
  europa_league: "var(--blue)",
  europa_league_qualification: "color-mix(in srgb, var(--blue) 58%, var(--fm-ink))",
  conference_league: "var(--fm-ink-3)",
  conference_league_qualification: "var(--fm-ink-4)",
  relegation: "var(--garnet)",
  relegation_playoff: "var(--fm-ink-4)",
  promotion: "var(--blue)",
  promotion_playoff: "var(--fm-ink-3)",
};

export function TablePanel({
  rows,
  highlight = [],
  leagueId,
}: {
  rows: FmTableRow[];
  highlight?: number[];
  leagueId: number;
}) {
  const { t, lang } = useI18n();
  if (!rows?.length)
    return (
      <div className="px-4 py-12 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
        {t("noData")}
      </div>
    );

  return (
    <div className="px-1 py-2">
      <div
        className="flex items-center gap-1 px-2 pb-1.5 fs-14 font-semibold uppercase"
        style={{ color: "var(--fm-ink-4)" }}
      >
        <span className="w-5 text-center">#</span>
        <span className="flex-1">{t("team")}</span>
        <span className="w-6 text-center">{t("played")}</span>
        <span className="hidden w-6 text-center sm:block">{t("wins")}</span>
        <span className="hidden w-6 text-center sm:block">{t("draws")}</span>
        <span className="hidden w-6 text-center sm:block">{t("losses")}</span>
        <span className="w-8 text-center">{t("goalDiff")}</span>
        <span className="w-7 text-center">{t("points")}</span>
      </div>

      {rows.map((r) => {
        const on = highlight.includes(r.id);
        return (
          <Link
            key={r.id}
            href={`/teams/${r.id}/overview`}
            data-srow=""
            className="flex items-center gap-1 rounded-[5px] px-2 py-[6px]"
            style={{ background: on ? "var(--fm-hover)" : "transparent" }}
          >
            <span className="flex w-5 items-center justify-center">
              <span
                className="h-3.5 w-[3px] rounded-full"
                style={{
                  background: QUAL_COLOR[r.qualified ?? ""] || "transparent",
                }}
              />
              <span className="ml-1 fs-14 font-semibold tabular-nums" style={{ color: "var(--fm-ink-3)" }}>
                {r.idx}
              </span>
            </span>
            <span data-srow-pop="" className="flex min-w-0 flex-1 items-center gap-1.5">
              <img
                src={teamLogo(r.id)}
                alt=""
                width={16}
                height={16}
                loading="lazy"
                className="h-4 w-4 object-contain" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
              />
              <span
                className="truncate fs-14"
                style={{ color: "var(--fm-ink)", fontWeight: on ? 800 : 600 }}
              >
                {zhTeam(r.name, lang)}
              </span>
            </span>
            <span className="w-6 text-center fs-14 tabular-nums" style={{ color: "var(--fm-ink-3)" }}>
              {r.played}
            </span>
            <span className="hidden w-6 text-center fs-14 tabular-nums sm:block" style={{ color: "var(--fm-ink-3)" }}>
              {r.wins}
            </span>
            <span className="hidden w-6 text-center fs-14 tabular-nums sm:block" style={{ color: "var(--fm-ink-3)" }}>
              {r.draws}
            </span>
            <span className="hidden w-6 text-center fs-14 tabular-nums sm:block" style={{ color: "var(--fm-ink-3)" }}>
              {r.losses}
            </span>
            <span className="w-8 text-center fs-14 tabular-nums" style={{ color: "var(--fm-ink-3)" }}>
              {r.goalConDiff > 0 ? `+${r.goalConDiff}` : r.goalConDiff}
            </span>
            <span className="w-7 text-center fs-14 font-semibold tabular-nums">
              {r.pts}
            </span>
          </Link>
        );
      })}

      <Link
        href={`/leagues/${leagueId}/table`}
        className="mt-1 block px-2 py-2 text-center fs-14 font-semibold"
        style={{ color: "var(--link)" }}
      >
        {t("table")} →
      </Link>
    </div>
  );
}
