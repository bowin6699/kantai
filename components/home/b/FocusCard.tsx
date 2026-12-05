"use client";

import { hhmm, phaseOf } from "@/lib/format";
import type { FmMatch } from "@/lib/fotmob";
import { zhTeam } from "@/lib/zhNames";
import { ScoreBox, StatusTag, Tile } from "./ui";

/** 中文名取前 2 字、英文名取前 3 字母：给队伍一个等宽的「简称」标签（原型 .code） */
function teamCode(name: string, lang: string): string {
  const n = zhTeam(name, lang).trim();
  if (!n) return "";
  return lang === "zh" ? n.slice(0, 2) : n.slice(0, 3).toUpperCase();
}

function TeamSide({
  name,
  lang,
  align,
  code,
}: {
  name: string;
  lang: string;
  align: "left" | "right";
  code?: string;
}) {
  return (
    <div className={`min-w-0 ${align === "right" ? "text-right" : "text-left"}`}>
      <div
        className={`truncate fs-10 font-extrabold tracking-[0.14em] text-[var(--b-accent)] uppercase ${
          align === "right" ? "" : "order-2"
        }`}
      >
        {(() => {
          // 中文两字队名会让「简称」和全名完全相同；此时简称行只留主/客标记，避免重复。
          const short = code ?? teamCode(name, lang);
          const full = zhTeam(name, lang);
          return short && short !== full ? <span>{short}</span> : null;
        })()}
        <span className="ml-1 text-[var(--b-text-3)]">
          {align === "right" ? (lang === "zh" ? "主" : "H") : lang === "zh" ? "客" : "A"}
        </span>
      </div>
      <div className="truncate fs-16 font-black text-[var(--b-text)]">{zhTeam(name, lang)}</div>
    </div>
  );
}

/**
 * PGM · 今日焦点 —— 首屏视觉中心。
 * 数据全部来自已经拿到的今日赛程（allGroups）：挑「正在直播」的第一场，没有直播则挑最近一场未赛。
 * 不新增任何请求。
 */
export function FocusCard({
  match,
  leagueName,
  stage,
  lang,
  pvw,
}: {
  match: FmMatch | null;
  leagueName: string;
  stage?: string;
  lang: string;
  /** PVW 预览：其他直播/收藏场次，最多 2 场 */
  pvw: FmMatch[];
}) {
  if (!match) {
    return (
      <Tile src="PGM" title={lang === "zh" ? "今日焦点" : "Today's pick"}>
        <div className="grid place-items-center px-4 py-8 text-center fs-13 text-[var(--b-text-3)]">
          {lang === "zh" ? "今天暂无比赛" : "No matches today"}
        </div>
      </Tile>
    );
  }

  const phase = phaseOf(match.status);
  const live = phase.kind === "live" || phase.kind === "ht";
  const ft = phase.kind === "ft";
  const minute =
    phase.kind === "live"
      ? Number.parseInt(phase.label, 10)
      : phase.kind === "ht"
        ? 45
        : null;
  const pct = Number.isFinite(minute as number)
    ? Math.max(2, Math.min(100, ((minute as number) / 90) * 100))
    : ft
      ? 100
      : 0;
  const pre = !live && !ft;
  const minuteText = live ? phase.label : ft ? "FT" : hhmm(match.status.utcTime);

  const title = stage
    ? `${leagueName} · ${stage}`
    : leagueName || (lang === "zh" ? "今日焦点" : "Today's pick");

  return (
    <Tile
      src="PGM"
      title={<span className="truncate">{lang === "zh" ? `今日焦点 · ${title}` : title}</span>}
      meta={
        live ? (
          <StatusTag kind="live" lamp>
            {lang === "zh" ? "直播" : "Live"}
          </StatusTag>
        ) : ft ? (
          <StatusTag kind="ft">{lang === "zh" ? "完场" : "FT"}</StatusTag>
        ) : (
          <StatusTag kind="pre">{lang === "zh" ? "未赛" : "Pre"}</StatusTag>
        )
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-4 pb-3 pt-5">
        <TeamSide name={match.home.name} lang={lang} align="right" />
        <ScoreBox
          home={match.home.score}
          away={match.away.score}
          pre={pre}
          size="lg"
          label={`${zhTeam(match.home.name, lang)} ${match.home.score ?? 0} : ${match.away.score ?? 0} ${zhTeam(match.away.name, lang)}`}
        />
        <TeamSide name={match.away.name} lang={lang} align="left" />
      </div>

      {/* 比赛分钟 + 进度轨（原型 .pgm-clock + .trk） */}
      <div className="px-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="fs-10 font-bold tracking-[0.14em] text-[var(--b-text-3)] uppercase">
            {lang === "zh" ? "比赛分钟" : "Match clock"}
          </span>
          <b
            className={`fs-16 font-extrabold tabular-nums ${
              live ? "text-[var(--b-live)]" : "text-[var(--b-text-2)]"
            }`}
          >
            {minuteText}
          </b>
        </div>
        <div className="relative mt-1 h-1 w-full rounded-full bg-[var(--b-line-2)]" dir="ltr">
          <i
            className={`absolute inset-y-0 left-0 rounded-full ${
              live ? "bg-[var(--b-live)]" : ft ? "bg-[var(--b-data)]" : "bg-[var(--b-line-2)]"
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        {/* 刻度：0′ 15′ 30′ HT 60′ 75′ 90′（移动端隐藏，避免 390 挤压） */}
        <div className="hidden justify-between pt-1 fs-10 font-bold text-[var(--b-text-4)] tabular-nums sm:flex">
          {["0′", "15′", "30′", "HT", "60′", "75′", "90′"].map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
      </div>

      {/* L3：最新事件一行（用真实数据：分钟 + 当前比分 / 开赛时间） */}
      <div className="mt-2 flex items-center gap-2 border-t border-line-soft px-4 py-2">
        <StatusTag kind={live ? "live" : ft ? "ft" : "pre"}>{live ? minuteText : ft ? "FT" : minuteText}</StatusTag>
        <span className="min-w-0 flex-1 truncate fs-13 font-medium text-[var(--b-text-2)]">
          {live
            ? lang === "zh"
              ? `进行中 · ${zhTeam(match.home.name, lang)} ${match.home.score ?? 0}–${match.away.score ?? 0} ${zhTeam(match.away.name, lang)}`
              : `Live · ${match.home.score ?? 0}–${match.away.score ?? 0}`
            : ft
              ? lang === "zh"
                ? `完场 · ${zhTeam(match.home.name, lang)} ${match.home.score ?? 0}–${match.away.score ?? 0} ${zhTeam(match.away.name, lang)}`
                : `FT · ${match.home.score ?? 0}–${match.away.score ?? 0}`
              : lang === "zh"
                ? `今日开赛 · ${minuteText}`
                : `Kick-off ${minuteText}`}
        </span>
        <a
          href={`/match/${match.id}`}
          className="fm-hit shrink-0 fs-12 font-bold text-[var(--b-accent)] hover:underline"
        >
          {lang === "zh" ? "详情 →" : "Open →"}
        </a>
      </div>

      {/* PVW：另外两场（其他直播 / 收藏 / 最近未赛） */}
      {pvw.length > 0 ? (
        <div className="grid grid-cols-1 border-t border-line sm:grid-cols-2">
          {pvw.slice(0, 2).map((m, i) => {
            const p = phaseOf(m.status);
            const pl = p.kind === "live" || p.kind === "ht";
            return (
              <a
                key={m.id}
                href={`/match/${m.id}`}
                className={`flex min-w-0 items-center gap-2 px-3 py-2 transition-colors hover:bg-hover ${
                  i > 0 ? "sm:border-l sm:border-line-soft" : "border-t border-line-soft sm:border-t-0"
                }`}
              >
                <span className="fs-10 font-extrabold tracking-[0.1em] text-[var(--b-text-4)] uppercase">
                  PVW {i + 1}
                </span>
                <span
                  className={`shrink-0 fs-12 font-extrabold tabular-nums ${
                    pl ? "text-[var(--b-live)]" : "text-[var(--b-text-3)]"
                  }`}
                >
                  {p.label}
                </span>
                <span className="min-w-0 flex-1 truncate fs-13 font-semibold text-[var(--b-text-2)]">
                  {zhTeam(m.home.name, lang)} <span className="text-[var(--b-text-4)]">v</span>{" "}
                  {zhTeam(m.away.name, lang)}
                </span>
                <ScoreBox home={m.home.score} away={m.away.score} pre={!pl && p.kind !== "ft"} size="sm" />
              </a>
            );
          })}
        </div>
      ) : null}
    </Tile>
  );
}
