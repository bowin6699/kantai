"use client";

import Link from "next/link";
import type { MatchGeneral, MatchHeader } from "@/lib/matchTypes";
import { teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhLeague, zhRound, zhTeam } from "@/lib/zhNames";
import { TvChannels } from "./TvChannels";
import { liveClockLabel } from "@/lib/matchState";

export function MatchHeaderCard({
  general,
  header,
  pendingVAR,
}: {
  general: MatchGeneral;
  header: MatchHeader;
  pendingVAR?: boolean;
}) {
  const { t, lang } = useI18n();
  const [home, away] = header.teams;
  const st = header.status;
  const live = st.started && !st.finished;
  const score = st.scoreStr?.replace(/\s+/g, "") ?? "";

  const statusLabel = st.cancelled
    ? t("cancelled")
    : live
      ? liveClockLabel(st)
      : st.finished
        ? t("fullTime")
        : new Date(st.utcTime).toLocaleTimeString("zh-CN", {
            hour: "2-digit",
            minute: "2-digit",
          });

  const kickoff = new Date(general.matchTimeUTCDate);

  return (
    <div
      className="relative overflow-hidden"
      style={{ borderBottom: "1px solid var(--fm-line)", background: "var(--fm-card)" }}
    >
      {/* breadcrumb */}
      <div className="flex items-center gap-1.5 px-4 pt-3.5 fs-14 font-semibold lg:justify-center lg:pt-4">
        <Link
          href={`/leagues/${general.leagueId}/overview`}
          className="transition-opacity hover:opacity-70"
          style={{ color: "var(--fm-ink-3)" }}
        >
          {zhLeague(general.leagueName, lang, general.countryCode)}
        </Link>
        {general.leagueRoundName && (
          <>
            <span style={{ color: "var(--fm-ink-4)" }}>·</span>
            <span style={{ color: "var(--fm-ink-4)" }}>
              {zhRound(general.leagueRoundName, lang)}
            </span>
          </>
        )}
      </div>

      {/* teams + score */}
      <div className="flex items-start gap-2 px-4 pb-3 pt-2.5 lg:gap-8 lg:px-8 lg:pb-4 lg:pt-3">
        <TeamBlock
          id={home.id}
          name={zhTeam(home.name, lang)}
          href={`/teams/${home.id}/overview`}
          redCards={st.numberOfHomeRedCards}
        />

        <div className="flex w-[92px] shrink-0 flex-col items-center gap-1 pt-1 lg:w-[160px] lg:gap-2">
          <span
            className="num fs-20 font-semibold leading-none tracking-[-0.03em]"
            style={{ color: live ? "var(--color-live)" : "var(--fm-ink)" }}
          >
            {score || "vs"}
          </span>
          <span
            className="flex items-center gap-1 fs-12 font-semibold"
            style={{ color: live ? "var(--color-live)" : "var(--fm-ink-4)" }}
          >
            {live && (
              <span
                className="fm-pulse inline-block h-[5px] w-[5px] rounded-full"
                style={{ background: "var(--color-live)" }}
              />
            )}
            {statusLabel}
          </span>
          <span className="fs-12" style={{ color: "var(--fm-ink-4)" }}>
            {`${kickoff.getMonth() + 1}月${kickoff.getDate()}日`}
          </span>
        </div>

        <TeamBlock
          id={away.id}
          name={zhTeam(away.name, lang)}
          href={`/teams/${away.id}/overview`}
          redCards={st.numberOfAwayRedCards}
        />
      </div>

      {/* 「这场在哪看」：分数/开球时间下方一条频道胶囊，数据为空时不占位 */}
      <TvChannels matchId={general.matchId} />

      {pendingVAR && (
        <div
          className="fm-fade mb-2 flex items-center justify-center gap-1.5 rounded-[6px] py-1.5 fs-14 font-semibold"
          style={{ background: "#8e44ad1a", color: "#8e44ad" }}
        >
          <span
            className="fm-pulse inline-block h-[6px] w-[6px] rounded-full"
            style={{ background: "#8e44ad" }}
          />
          VAR 判罚中 · 等待裁决
        </div>
      )}
    </div>
  );
}

function TeamBlock({
  id,
  name,
  href,
  redCards,
}: {
  id: number;
  name: string;
  href: string;
  redCards?: number;
}) {
  return (
    <Link
      href={href}
      className="hv-card flex min-w-0 flex-1 flex-col items-center gap-2 rounded-[10px] py-1"
    >
      <div data-zoom-inner className="flex flex-col items-center gap-2">
      <div className="crest relative">
        <img
          src={teamLogo(id, "big")}
          alt=""
          width={54}
          height={54}
          className="h-[54px] w-[54px] object-contain lg:h-[68px] lg:w-[68px]"
        />
        {!!redCards && (
          <span
            className="absolute -right-1 top-0 grid h-[14px] w-[11px] place-items-center rounded-[2px] fs-10 font-semibold text-white"
            style={{ background: "var(--color-live)" }}
          >
            {redCards}
          </span>
        )}
      </div>
      <span
        className="line-clamp-2 text-center fs-16 font-semibold leading-tight lg:fs-16"
        style={{ color: "var(--fm-ink)" }}
      >
        {name}
      </span>
      </div>
    </Link>
  );
}
