"use client";

import Link from "next/link";
import type { H2HMatch } from "@/lib/matchTypes";
import { teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import type { FmTableRow } from "@/lib/fotmob";
import { EmptyState } from "@/components/ui/States";

export function H2HPanel({ matches }: { matches: H2HMatch[] }) {
  const { t, lang } = useI18n();
  if (!matches?.length) return <EmptyState title={t("noData")} />;

  return (
    <div className="mcb-h2h" data-p8="match-h2h">
      <div className="mcb-h2h-hd">
        <span>{t("h2h")} · H2H</span>
        <span className="meta">
          {matches.length} {lang === "en" ? "MEETINGS" : "场交锋"}
        </span>
      </div>
      {matches.slice(0, 12).map((m, i) => {
        const d = new Date(m.time.utcTime);
        return (
          <div key={i} className="mcb-h2h-li" title={zhLeague(m.league?.name, lang)}>
            <span>{d.getFullYear()}</span>
            <span className="t h">
              <img
                src={teamLogo(m.home?.id ?? 0)}
                alt=""
                width={14}
                height={14}
                className="crest-sm"
                onError={(e) => {
                  e.currentTarget.style.visibility = "hidden";
                }}
              />
              {zhTeam(m.home?.name, lang)}
            </span>
            <span className="mcb-sbox">{m.status?.scoreStr || "vs"}</span>
            <span className="t a">
              {zhTeam(m.away?.name, lang)}
              <img
                src={teamLogo(m.away?.id ?? 0)}
                alt=""
                width={14}
                height={14}
                className="crest-sm"
                onError={(e) => {
                  e.currentTarget.style.visibility = "hidden";
                }}
              />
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
  if (!rows?.length) return <EmptyState title={t("noData")} />;

  return (
    <div className="px-1 py-2">
      <div
        className="flex items-center gap-1 px-2 pb-2 fs-14 font-semibold uppercase"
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
            // 数据表行：min-h-row-dense = 触屏 44 / 精确指针桌面 36（原 32px）
            className="flex min-h-row-dense items-center gap-1 rounded-sm px-2 py-1"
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
            <span data-srow-pop="" className="flex min-w-0 flex-1 items-center gap-2">
              <img
                src={teamLogo(r.id)}
                alt=""
                width={16}
                height={16}
                loading="lazy"
                className="size-4 shrink-0 object-contain" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
              />
              <span
                className={`truncate fs-14 ${on ? "font-bold" : "font-semibold"}`}
                style={{ color: "var(--fm-ink)" }}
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
        className="mt-1 flex min-h-hit items-center justify-center rounded-sm px-2 fs-14 font-semibold hover:bg-hover active:bg-[var(--fm-press)]"
        style={{ color: "var(--link)" }}
      >
        {t("table")} →
      </Link>
    </div>
  );
}
