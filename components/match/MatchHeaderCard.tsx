"use client";

import Link from "next/link";
import { useState } from "react";
import type { CSSProperties } from "react";
import type { MatchGeneral, MatchHeader } from "@/lib/matchTypes";
import { teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhLeague, zhRound, zhTeam } from "@/lib/zhNames";
import { TvChannels } from "./TvChannels";
import { liveClockLabel, matchPhaseLabel } from "@/lib/matchState";

/**
 * 比赛详情页顶部记分牌（方向 B「控制台」：PGM 式 .board）。
 *
 * 结构（B-SPEC 10.2）：
 *   PGM ─ 联赛 · 轮次 ───────────── 开球日 时:分 ─ chip(LIVE/FT/未赛)
 *   队徽 队码 简称+全名 | 大比分（完场加粗 / 未赛开球时间）| 队徽 队码 简称+全名
 *   ─────────────── 分钟 · 进度轨（直播时）
 *   字幕条：球场 · 城市 · 主裁判
 *
 * 数据、状态判定与读屏播报逻辑与旧头卡完全一致（只用现有 props）；
 * 颜色全部走 --b-* / --fm-* 令牌，本组件不写死任何色值。
 */

const TEXT = {
  zh: { home: "主队", away: "客队", kickoff: "开球", timeline: "赛况" },
  en: { home: "HOME", away: "AWAY", kickoff: "K/O", timeline: "MATCH" },
} as const;

export function MatchHeaderCard({
  general,
  header,
  pendingVAR,
  stadium,
  city,
  referee,
}: {
  general: MatchGeneral;
  header: MatchHeader;
  pendingVAR?: boolean;
  /** 以下三项来自 content.matchFacts.infoBox，缺省时不占位 */
  stadium?: string | null;
  city?: string | null;
  referee?: string | null;
}) {
  const { t, lang } = useI18n();
  const [home, away] = header.teams;
  const st = header.status;
  const live = st.started && !st.finished;
  const score = st.scoreStr?.replace(/\s+/g, "") ?? "";
  const zh = lang !== "en";
  const copy = TEXT[zh ? "zh" : "en"];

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
  const kickoffDate = `${String(kickoff.getMonth() + 1).padStart(2, "0")}-${String(
    kickoff.getDate(),
  ).padStart(2, "0")}`;
  const kickoffTime = `${String(kickoff.getHours()).padStart(2, "0")}:${String(
    kickoff.getMinutes(),
  ).padStart(2, "0")}`;

  // ── 读屏播报（HIG H2）：只有一个 sr-only 的 status 节点，读「比分 + 阶段/分钟」。
  // 只在比分、比赛阶段或 VAR 状态变化时更新文字；分钟每跳一次不播报，首屏也不播报。
  const homeName = zhTeam(home.name, lang);
  const awayName = zhTeam(away.name, lang);
  const phase = matchPhaseLabel(st, lang === "en" ? "en" : "zh");
  const [homeGoals, awayGoals] = score.split("-");
  const minute = live ? /^(\d{1,3}(?:\+\d{1,2})?)'$/.exec(liveClockLabel(st))?.[1] : undefined;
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

  const hasScore = score.includes("-") && awayGoals !== undefined;
  const scoreState = st.finished ? "ft" : live ? "live" : "pre";
  const minuteNum = minute ? Number(String(minute).split("+")[0]) : null;
  const progress =
    st.finished && hasScore ? 100 : minuteNum ? Math.min(99, (minuteNum / 90) * 100) : 0;

  return (
    <section className="mcb-board" data-p8="match-header" data-state={scoreState}>
      {/* ── 卡头：信源 + 联赛·轮次 + 开球 + 状态 chip ── */}
      <div className="mcb-board-hd">
        <span className="mcb-src">PGM</span>
        <span className="mcb-board-title">
          <Link href={`/leagues/${general.leagueId}/overview`} className="fm-hit">
            {zhLeague(general.leagueName, lang, general.countryCode)}
          </Link>
          {general.leagueRoundName && (
            <>
              <span aria-hidden> · </span>
              <span>{zhRound(general.leagueRoundName, lang)}</span>
            </>
          )}
        </span>
        <span className="mcb-board-meta">
          <span className="mcb-board-time">
            {kickoffDate} {kickoffTime}
          </span>
          {st.cancelled ? (
            <span className="mcb-chip canc">{t("cancelled")}</span>
          ) : live ? (
            <span className="mcb-chip live">
              <i aria-hidden className="mcb-lamp" />
              {t("live")}
            </span>
          ) : st.finished ? (
            <span className="mcb-chip ft">{t("fullTime")}</span>
          ) : (
            <span className="mcb-chip">{t("notStarted")}</span>
          )}
        </span>
      </div>

      {/* ── 主队 / 比分 / 客队 ── */}
      <div className="mcb-board-bd">
        <TeamSide
          side="h"
          id={home.id}
          name={homeName}
          code={teamCode(home.name)}
          label={copy.home}
          href={`/teams/${home.id}/overview`}
          redCards={st.numberOfHomeRedCards}
          lang={lang}
        />

        <div className="mcb-c">
          {/* 可见比分不带 aria-live（分钟每跳都会打断读屏）；播报交给下面的 sr-only 节点 */}
          {hasScore ? (
            <span
              className="mcb-score"
              data-state={scoreState}
              data-score={score}
              aria-label={`${homeName} ${score} ${awayName}`}
            >
              <b>{homeGoals}</b>
              <em aria-hidden>-</em>
              <b>{awayGoals}</b>
            </span>
          ) : (
            <span className="mcb-score ko" data-state="pre">
              <b>{kickoffTime}</b>
            </span>
          )}

          <span className="mcb-clock">
            {live && <i aria-hidden className="mcb-dot" />}
            <b>{statusLabel}</b>
            {!live && !st.finished && (
              <span aria-hidden>· {copy.kickoff} {kickoffDate}</span>
            )}
          </span>

          {live && (
            <span
              className="mcb-prog"
              aria-hidden
              style={{ "--p": `${progress}%` } as CSSProperties}
            >
              <i />
            </span>
          )}
        </div>

        <TeamSide
          side="a"
          id={away.id}
          name={awayName}
          code={teamCode(away.name)}
          label={copy.away}
          href={`/teams/${away.id}/overview`}
          redCards={st.numberOfAwayRedCards}
          lang={lang}
        />
      </div>

      {/* 「这场在哪看」：频道胶囊，数据为空时不占位（组件自身返回 null） */}
      <TvChannels matchId={general.matchId} />

      {/* ── 字幕条：球场 · 城市 · 主裁判 ── */}
      <div className="mcb-l3">
        <span>{copy.timeline}</span>
        <span aria-hidden className="sep">|</span>
        <span>
          {kickoffDate} {kickoffTime} {copy.kickoff}
        </span>
        {stadium && (
          <>
            <span aria-hidden className="sep">|</span>
            <span>
              <b>{stadium}</b>
              {city ? ` · ${city}` : ""}
            </span>
          </>
        )}
        {referee && (
          <>
            <span aria-hidden className="sep">|</span>
            <span>
              {t("referee")} <b>{referee}</b>
            </span>
          </>
        )}
      </div>

      {/* VAR 色 --fm-var（HIG M7）；横幅本身不再带 role="status"，
          「VAR 判罚中」已由上面的 sr-only 播报节点读出，避免重复播报 */}
      {pendingVAR && (
        <div className="mcb-var">
          <span aria-hidden />
          VAR · {zh ? "判罚中，等待裁决" : "check in progress"}
        </div>
      )}

      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announced.text}
      </span>
    </section>
  );
}

/** 队码：中文取前两个字（纽卡斯尔联 → 纽卡），拉丁名取前三字母大写（Newcastle → NEW） */
function teamCode(name: string): string {
  const cjk = name.replace(/[^\u4e00-\u9fa5]/g, "");
  if (cjk.length >= 2) return cjk.slice(0, 2);
  const ascii = name.replace(/[^A-Za-z]/g, "");
  return (ascii || name).slice(0, 3).toUpperCase();
}

function TeamSide({
  side,
  id,
  name,
  code,
  label,
  href,
  redCards,
  lang,
}: {
  side: "h" | "a";
  id: number;
  name: string;
  code: string;
  label: string;
  href: string;
  redCards?: number;
  lang: string;
}) {
  return (
    <div className={`mcb-team ${side}`}>
      <Link href={href} className="mcb-team-link hv-card">
        <span className="mcb-crest">
          <img src={teamLogo(id, "big")} alt="" width={52} height={52} />
          {/* 红牌角标是图形冗余（11px 只用于冗余角标），读屏改读队名后面的 sr-only 文字 */}
          {!!redCards && (
            <span aria-hidden className="mcb-red">
              {redCards}
            </span>
          )}
        </span>
        <span className="mcb-code">{code}</span>
        <span className="mcb-name">
          {name}
          {!!redCards && (
            <span className="sr-only">
              {lang === "en"
                ? `, ${redCards} red card${redCards > 1 ? "s" : ""}`
                : `，红牌 ${redCards} 张`}
            </span>
          )}
        </span>
        <span className="mcb-sub">{label}</span>
      </Link>
    </div>
  );
}
