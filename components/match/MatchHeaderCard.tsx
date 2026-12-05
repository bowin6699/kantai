"use client";

import Link from "next/link";
import { useState } from "react";
import type { MatchGeneral, MatchHeader } from "@/lib/matchTypes";
import { teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhLeague, zhRound, zhTeam } from "@/lib/zhNames";
import { TvChannels } from "./TvChannels";
import { liveClockLabel, matchPhaseLabel } from "@/lib/matchState";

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

  // ── 读屏播报（HIG H2）：只有一个 sr-only 的 status 节点，读「比分 + 阶段/分钟」。
  // 只在比分、比赛阶段或 VAR 状态变化时更新文字；分钟每跳一次不播报，首屏也不播报。
  const homeName = zhTeam(home.name, lang);
  const awayName = zhTeam(away.name, lang);
  const phase = matchPhaseLabel(st, lang === "en" ? "en" : "zh");
  const [homeGoals, awayGoals] = score.split("-");
  const minute = live ? /^(\d{1,3}(?:\+\d{1,2})?)'$/.exec(liveClockLabel(st))?.[1] : undefined;
  const zh = lang !== "en";
  const liveSentence = [
    score && awayGoals !== undefined
      ? zh
        ? `${homeName} ${homeGoals} 比 ${awayGoals} ${awayName}`
        : `${homeName} ${homeGoals}–${awayGoals} ${awayName}`
      : zh
        ? `${homeName} 对 ${awayName}`
        : `${homeName} vs ${awayName}`,
    phase,
    minute ? (zh ? `第 ${minute} 分钟` : `${minute} min`) : null,
    pendingVAR ? (zh ? "VAR 判罚中" : "VAR check in progress") : null,
  ]
    .filter(Boolean)
    .join(zh ? "，" : ", ");
  const liveKey = `${score}|${phase}|${pendingVAR ? 1 : 0}`;
  const [announced, setAnnounced] = useState({ key: liveKey, text: "" });
  if (announced.key !== liveKey) {
    // React 推荐的「根据上一次渲染调整 state」写法，不需要 effect
    setAnnounced({ key: liveKey, text: liveSentence });
  }

  return (
    <div
      className="relative overflow-hidden"
      style={{ borderBottom: "1px solid var(--fm-line)", background: "var(--fm-card)" }}
    >
      {/* breadcrumb */}
      <div className="flex items-center gap-2 px-4 pt-3 fs-14 font-semibold lg:justify-center lg:pt-4">
        <Link
          href={`/leagues/${general.leagueId}/overview`}
          className="fm-hit rounded-sm text-ink-3 transition-colors hover:text-brand-text"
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
      <div className="flex items-start gap-2 px-4 pb-3 pt-3 lg:gap-8 lg:px-8 lg:pb-4">
        <TeamBlock
          id={home.id}
          name={zhTeam(home.name, lang)}
          href={`/teams/${home.id}/overview`}
          redCards={st.numberOfHomeRedCards}
        />

        <div className="flex w-[92px] shrink-0 flex-col items-center gap-1 pt-1 lg:w-[160px] lg:gap-2">
          {/* 可见的比分/时间不带 aria-live（分钟每跳都会打断读屏）；播报交给下面的 sr-only 节点 */}
          <span
            className="num fs-20 font-semibold tracking-[-0.03em]"
            style={{ color: live ? "var(--fm-live)" : "var(--fm-ink)" }}
          >
            {score || "vs"}
          </span>
          <span
            className="flex items-center gap-1 fs-12 font-semibold"
            style={{ color: live ? "var(--fm-live)" : "var(--fm-ink-4)" }}
          >
            {live && (
              <span
                aria-hidden
                className="fm-pulse inline-block size-1.5 rounded-full"
                style={{ background: "var(--fm-live)" }}
              />
            )}
            {statusLabel}
          </span>
          <span className="fs-12" style={{ color: "var(--fm-ink-4)" }}>
            {`${kickoff.getMonth() + 1}月${kickoff.getDate()}日`}
          </span>
          <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {announced.text}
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

      {/* VAR 色 --fm-var（HIG M7）；横幅本身不再带 role="status"，
          「VAR 判罚中」已由上面的 sr-only 播报节点读出，避免重复播报 */}
      {pendingVAR && (
        <div
          className="fm-fade mx-4 mb-3 flex items-center justify-center gap-2 rounded-sm py-2 fs-14 font-semibold lg:mx-8"
          style={{
            background: "color-mix(in srgb, var(--fm-var) 10%, transparent)",
            color: "var(--fm-var)",
          }}
        >
          <span
            aria-hidden
            className="fm-pulse inline-block size-1.5 rounded-full"
            style={{ background: "var(--fm-var)" }}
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
  const { lang } = useI18n();
  return (
    <Link
      href={href}
      className="hv-card flex min-w-0 flex-1 flex-col items-center gap-2 rounded-md py-1"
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
        {/* 红牌角标是图形冗余（10px 只用于冗余角标），读屏改读队名后面的 sr-only 文字 */}
        {!!redCards && (
          <span
            aria-hidden
            className="absolute -right-1 top-0 grid h-[14px] w-[11px] place-items-center rounded-xs fs-10 font-semibold"
            style={{ background: "var(--fm-red)", color: "var(--fm-on-solid)" }}
          >
            {redCards}
          </span>
        )}
      </div>
      <span
        className="line-clamp-2 text-center fs-16 font-semibold"
        style={{ color: "var(--fm-ink)" }}
      >
        {name}
        {!!redCards && (
          <span className="sr-only">
            {lang === "en"
              ? `, ${redCards} red card${redCards > 1 ? "s" : ""}`
              : `，红牌 ${redCards} 张`}
          </span>
        )}
      </span>
      </div>
    </Link>
  );
}
