"use client";

import Link from "next/link";
import {
  memo,
  useEffect,
  useRef,
  useState,
  type SyntheticEvent,
} from "react";
import type { FmMatch } from "@/lib/fotmob";
import { teamLogo } from "@/lib/fotmob";
import { isLive, phaseOf, siteMatchDate } from "@/lib/format";
import { liveClockLabel } from "@/lib/matchState";
import { useI18n } from "@/lib/i18n";
import { zhTeam } from "@/lib/zhNames";
import { zhTeamRow } from "@/lib/zhTeamShort";
import { ScorePill } from "./ScorePill";
import { TeamCrest } from "@/components/ui/TeamCrest";

function useScoreFlash(home?: number, away?: number) {
  const prev = useRef<{ h?: number; a?: number }>({});
  const [flash, setFlash] = useState<{ home: boolean; away: boolean }>({
    home: false,
    away: false,
  });

  useEffect(() => {
    const changedHome = prev.current.h !== undefined && prev.current.h !== home;
    const changedAway = prev.current.a !== undefined && prev.current.a !== away;
    if (changedHome || changedAway) {
      setFlash({ home: changedHome, away: changedAway });
      const t = setTimeout(() => setFlash({ home: false, away: false }), 1700);
      prev.current = { h: home, a: away };
      return () => clearTimeout(t);
    }
    prev.current = { h: home, a: away };
  }, [home, away]);

  return flash;
}

type CrossDayDate = { ymd: string; md: string; hhmm: string };

/** 左侧状态列：直播 / 完场 / 开赛时间。桌面与手机共用。 */
function StatusCell({
  match,
  crossDay,
}: {
  match: FmMatch;
  /** Round 38：跨日未开赛场的本地日期（非空时才渲染双行） */
  crossDay?: CrossDayDate | null;
}) {
  const { t } = useI18n();
  const live = isLive(match.status);
  const phase = phaseOf(match.status);

  if (live) {
    return (
      <span className="flex items-center gap-1.5">
        <span
          className="fm-pulse inline-block h-[6px] w-[6px] rounded-full"
          style={{ background: "var(--color-live)" }}
        />
        <span
          className="fs-14 font-semibold tabular-nums"
          style={{ color: "var(--color-live)" }}
        >
          {liveClockLabel(match.status)}
        </span>
      </span>
    );
  }
  if (phase.kind === "ft") {
    return (
      <span
        className="fs-14 font-semibold"
        style={{ color: "var(--fm-ink-3)" }}
      >
        {t("fullTime") === "完场" ? "完场" : "FT"}
      </span>
    );
  }
  if (crossDay) {
    // Round 38：UTC 桶里「次日凌晨」的未开赛场次，双行显示 `MM/DD` + `HH:mm`，
    // 避免单行 `04:00` 被误读成「昨晚已踢完」。两行都用同一 +8 口径（siteMatchDate），
    // leading-none + 1px 间距保证 44px 桌面行高与最大字号档也不顶破。
    return (
      <span
        className="flex flex-col items-start justify-center gap-px"
        style={{ lineHeight: 1 }}
      >
        <span
          className="fs-10 font-semibold tabular-nums"
          style={{ color: "var(--fm-ink-3)", lineHeight: 1 }}
        >
          {crossDay.md}
        </span>
        <span
          className="fs-14 font-semibold tabular-nums"
          style={{ color: "var(--fm-ink-3)", lineHeight: 1 }}
        >
          {crossDay.hhmm}
        </span>
      </span>
    );
  }
  return (
    <span
      className="fs-14 font-semibold tabular-nums"
      style={{ color: "var(--fm-ink-3)" }}
    >
      {phase.label}
    </span>
  );
}

function Crest({ team }: { team: FmMatch["home"] }) {
  return <TeamCrest teamId={team.id} name={team.name} size={20} src={team.imageUrl || undefined} />;
}

const TV_PILL_CLASS =
  "inline-flex max-w-full shrink-0 items-center gap-1 overflow-hidden rounded-full px-1.5 py-[2px] fs-14 font-semibold";

/**
 * 转播频道小胶囊：首页勾选「电视播出」后在行内展示在哪看。
 *
 * 整行包在 `<Link>` 里，不能嵌 `<button>`；有被折叠的频道时用 `role="button"` 的
 * span 拦截点击（`preventDefault` + `stopPropagation`，否则会跳去比赛页）来展开完整清单，
 * 清单本身由 `TvList` 渲染在 `<Link>` 之外。
 */
function TvPill({
  channels,
  open = false,
  onToggle,
  compact = false,
}: {
  channels: string[];
  open?: boolean;
  onToggle?: () => void;
  /** 桌面行内空间紧张时只显示第一个频道并允许截断 */
  compact?: boolean;
}) {
  const { lang } = useI18n();
  if (!channels.length) return null;
  const shown = channels.slice(0, compact ? 1 : 2);
  const more = channels.length - shown.length;
  // 展开后不再显示「+N」，否则会让人以为还有更多没收起。
  const label = `${shown.join(" · ")}${
    more > 0 && !open ? ` +${more}` : ""
  }`;
  const title = channels.join(" / ");

  const body = (
    <>
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <rect x="2" y="7" width="20" height="14" rx="2" />
        <path d="M8 3l4 4 4-4" />
      </svg>
      <span className="min-w-0 truncate">{label}</span>
    </>
  );
  const pillStyle = { background: "var(--fm-surface-2)", color: "var(--fm-ink-3)" };

  // 没有折叠的频道就没什么可展开的，保持普通胶囊（只有 title 提示）。
  if (!onToggle || more === 0) {
    return (
      <span className={TV_PILL_CLASS} style={pillStyle} title={title}>
        {body}
      </span>
    );
  }

  const toggle = (e: SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onToggle();
  };

  return (
    <span
      role="button"
      tabIndex={0}
      aria-expanded={open}
      aria-label={
        open
          ? lang === "zh"
            ? "收起转播频道"
            : "Hide broadcasters"
          : lang === "zh"
            ? `查看全部 ${channels.length} 个转播频道`
            : `Show all ${channels.length} broadcasters`
      }
      title={title}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") toggle(e);
      }}
      className={`${TV_PILL_CLASS} cursor-pointer select-none outline-none transition-opacity hover:opacity-80 focus-visible:opacity-80`}
      style={pillStyle}
    >
      {body}
      <svg
        width="8"
        height="8"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        style={{
          transform: open ? "rotate(180deg)" : "none",
          transition: "transform 0.15s",
        }}
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
    </span>
  );
}

/** 行内展开的全部转播频道。放在 `<Link>` 外面，整行仍然可以正常点进比赛页。 */
function TvList({
  channels,
  className,
}: {
  channels: string[];
  className?: string;
}) {
  const { lang } = useI18n();
  return (
    <div
      className={`flex-wrap items-center gap-1.5 px-3 py-2 ${className ?? ""}`}
      style={{ background: "var(--fm-surface-2)" }}
    >
      <span
        className="fs-14 font-semibold"
        style={{ color: "var(--fm-ink-3)" }}
      >
        {lang === "zh" ? "全部转播" : "All broadcasters"}
      </span>
      {channels.map((name, i) => (
        <span
          key={`${name}-${i}`}
          title={name}
          className="max-w-full rounded-full px-2 py-[2px] fs-14 font-semibold leading-[1.25]"
          style={{ background: "var(--fm-card)", color: "var(--fm-ink)" }}
        >
          {name}
        </span>
      ))}
    </div>
  );
}

export const MatchRow = memo(function MatchRow({
  match,
  variant = "auto",
  tv,
  rowIndex = 0,
  listDate,
}: {
  match: FmMatch;
  /** `auto`：≥lg 用「两列对阵」桌面布局，手机用上下叠放 */
  variant?: "auto" | "compact";
  /** 该场的转播频道中文名（来自 `data/tvguide`，仅首页勾选「电视播出」时传入） */
  tv?: string[];
  /** 行序号：用于列表进场 stagger（>10 行不再延迟） */
  rowIndex?: number;
  /** 首页正在浏览的日期（yyyyMMdd）：用于判断未开赛场次是否跨日（Round 38） */
  listDate?: string;
}) {
  const { lang } = useI18n();
  const live = isLive(match.status);
  const phase = phaseOf(match.status);
  // Round 38：未开赛 + 北京日期与当前列表日期不同 → 双行（MM/DD + HH:mm）。
  // 只用 `status.utcTime`（ISO，权威且必填）；`timeTS` 是 epoch 秒、语义不同，不参与。
  // 其它状态（进行中/完赛/推迟/取消）以及同日未开赛保持原样。
  const sd = siteMatchDate(match.status?.utcTime);
  const crossDay =
    phase.kind === "upcoming" && listDate && sd && sd.ymd !== listDate
      ? sd
      : null;
  const flash = useScoreFlash(match.home.score, match.away.score);
  // 「+N」展开的全部转播频道；清单渲染在 <Link> 外面，点胶囊只切换展开状态、不跳转。
  const [tvOpen, setTvOpen] = useState(false);

  const started = match.status?.started;
  const finished = match.status?.finished;
  // Upstream sends score 0 for fixtures that have not kicked off yet — only
  // trust the score once the match is under way or over.
  const hasScore =
    (started || finished) &&
    match.home.score !== undefined &&
    match.home.score !== null &&
    match.home.score >= 0;

  const homeLost =
    started &&
    finished &&
    hasScore &&
    (match.home.score ?? 0) < (match.away.score ?? 0);
  const awayLost =
    started &&
    finished &&
    hasScore &&
    (match.away.score ?? 0) < (match.home.score ?? 0);

  const homeName = zhTeamRow(match.home.name, lang);
  const awayName = zhTeamRow(match.away.name, lang);

  if (variant === "compact") {
    // 手机：上下叠放（原有结构，收紧行高）
    return (
      <div
        className="border-b last:border-0"
        style={{ borderColor: "var(--fm-line-soft)" }}
      >
        <Link
          href={`/match/${match.id}`}
          className="hv-row group flex items-stretch gap-2 px-3"
          style={{ color: "var(--fm-ink)" }}
        >
          <div className="flex w-full items-stretch gap-2" data-zoom-inner="">
          <div className="flex w-[52px] shrink-0 items-center justify-start py-2.5">
            <StatusCell match={match} crossDay={crossDay} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-[3px] py-2">
            {[match.home, match.away].map((team, i) => (
              <div key={team.id} className="flex items-center gap-2">
                <Crest team={team} />
                <span
                  className="truncate fs-16 font-semibold leading-[1.35]"
                  style={{
                    color: (i === 0 ? homeLost : awayLost)
                      ? "var(--fm-ink-3)"
                      : "var(--fm-ink)",
                  }}
                >
                  {i === 0 ? homeName : awayName}
                </span>
              </div>
            ))}
            {tv?.length ? (
              <div className="pl-[28px] leading-none">
                <TvPill
                  channels={tv}
                  open={tvOpen}
                  onToggle={() => setTvOpen((v) => !v)}
                />
              </div>
            ) : null}
          </div>
          <div className="flex w-[52px] shrink-0 items-center justify-end py-2">
            <ScorePill
              home={match.home.score}
              away={match.away.score}
              show={hasScore && match.home.score !== undefined}
              live={live}
              flash={flash.home || flash.away}
              className="score-pill--compact"
            />
          </div>
          </div>
        </Link>
        {tvOpen && tv?.length ? (
          <TvList channels={tv} className="flex" />
        ) : null}
      </div>
    );
  }

  // 桌面：时间 | 主队名（右对齐）| 队徽 | 比分 | 比分 | 队徽 | 客队名（左对齐）
  return (
    <div
      className="fm-row-in border-b last:border-0"
      style={{
        borderColor: "var(--fm-line-soft)",
        ["--i" as string]: Math.min(rowIndex, 9),
      }}
    >
      <Link
        href={`/match/${match.id}`}
        className="hv-row group hidden lg:block"
        style={{ color: "var(--fm-ink)" }}
      >
        <div
          className="grid items-center gap-3 px-3"
          data-zoom-inner=""
          style={{
            // 有转播角标时单独占一列：之前塞在客队名后面，把队名挤成「桑坦…」
            gridTemplateColumns: tv?.length
              ? "62px minmax(0,1fr) 62px minmax(0,1fr) 88px 14px"
              : "62px minmax(0,1fr) 62px minmax(0,1fr) 14px",
            // 有转播角标时行内更紧：列间距 12→8，把省下的 20px 留给队名
            columnGap: tv?.length ? 8 : 12,
            height: 44,
          }}
        >
        <span className="t-num fs-14" style={{ color: "var(--fm-ink-3)" }}>
          <StatusCell match={match} crossDay={crossDay} />
        </span>

        <span
          className="flex min-w-0 items-center justify-end gap-2"
          title={homeName}
        >
          <span
            className="truncate fs-16 font-semibold"
            style={{ color: homeLost ? "var(--fm-ink-3)" : "var(--fm-ink)" }}
          >
            {homeName}
          </span>
          <Crest team={match.home} />
        </span>

        <span className="justify-self-center">
          <ScorePill
            home={match.home.score}
            away={match.away.score}
            show={hasScore && match.home.score !== undefined}
            live={live}
            flash={flash.home || flash.away}
          />
        </span>

        <span className="flex min-w-0 items-center gap-2" title={awayName}>
          <Crest team={match.away} />
          <span
            className="truncate fs-16 font-semibold"
            style={{ color: awayLost ? "var(--fm-ink-3)" : "var(--fm-ink)" }}
          >
            {awayName}
          </span>
        </span>
        {tv?.length ? (
          <span className="min-w-0 justify-self-end">
            <TvPill
              channels={tv}
              open={tvOpen}
              onToggle={() => setTvOpen((v) => !v)}
              compact
            />
          </span>
        ) : null}

        <span
          className="opacity-0 transition-opacity group-hover:opacity-100"
          style={{ color: "var(--fm-ink-4)" }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M9 6l6 6-6 6" />
          </svg>
        </span>
        </div>
      </Link>

      {/* 展开的全部转播：在桌面行下方，位于 <Link> 之外 */}
      {tvOpen && tv?.length ? (
        <TvList channels={tv} className="hidden lg:flex" />
      ) : null}

      <div className="lg:hidden">
        <Link
          href={`/match/${match.id}`}
          className="hv-row group flex items-stretch gap-2 px-3"
          style={{ color: "var(--fm-ink)" }}
        >
          <div className="flex w-full items-stretch gap-2" data-zoom-inner="">
          <div className="flex w-[52px] shrink-0 items-center justify-start py-3">
            <StatusCell match={match} crossDay={crossDay} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-[3px] py-2">
            {[match.home, match.away].map((team, i) => (
              <div key={team.id} className="flex items-center gap-2">
                <Crest team={team} />
                <span
                  className="truncate fs-16 font-semibold leading-5"
                  style={{
                    color: (i === 0 ? homeLost : awayLost)
                      ? "var(--fm-ink-3)"
                      : "var(--fm-ink)",
                  }}
                >
                  {i === 0 ? homeName : awayName}
                </span>
              </div>
            ))}
            {tv?.length ? (
              <div className="pl-[28px] leading-none">
                <TvPill
                  channels={tv}
                  open={tvOpen}
                  onToggle={() => setTvOpen((v) => !v)}
                />
              </div>
            ) : null}
          </div>
          <div className="flex w-[52px] shrink-0 items-center justify-end py-2">
            <ScorePill
              home={match.home.score}
              away={match.away.score}
              show={hasScore && match.home.score !== undefined}
              live={live}
              flash={flash.home || flash.away}
              className="score-pill--compact"
            />
          </div>
          </div>
        </Link>
        {/* 展开的全部转播：手机行下方，位于 <Link> 之外 */}
        {tvOpen && tv?.length ? (
          <TvList channels={tv} className="flex" />
        ) : null}
      </div>
    </div>
  );
});
