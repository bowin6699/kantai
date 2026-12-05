"use client";

import Link from "next/link";
import { memo, useEffect, useRef, useState } from "react";
import type { FmMatch } from "@/lib/fotmob";
import { isLive, phaseOf, siteMatchDate } from "@/lib/format";
import { liveClockLabel } from "@/lib/matchState";
import { useI18n } from "@/lib/i18n";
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
      <span className="status-chip status-chip--live" data-status-chip="live">
        <span className="status-chip-dot fm-pulse" aria-hidden />
        {/* 首页 annotateLiveMinutes 读 .fm-pulse 的下一个元素拿分钟，这层 span 要保留。
            分钟每分钟都在变，不挂 aria-live（列表里十几场同时播报会刷屏）：
            行链接的读屏名称里有「第 N 分钟」，进球由 MatchRow 里的 sr-only 播报区单独通知。 */}
        <span>{liveClockLabel(match.status)}</span>
      </span>
    );
  }
  if (phase.kind === "ft") {
    return (
      <span className="status-chip status-chip--ft" data-status-chip="ft">
        {t("fullTime") === "完场" ? "完场" : "FT"}
      </span>
    );
  }
  if (crossDay) {
    // Round 38：UTC 桶里「次日凌晨」的未开赛场次，双行显示 `MM/DD` + `HH:mm`，
    // 避免单行 `04:00` 被误读成「昨晚已踢完」。两行都用同一 +8 口径（siteMatchDate），
    // 行高 1 + 1px 间距保证 44px 桌面行高与最大字号档也不顶破。
    // 日期是这一格唯一的日期信息，最小 12px（简报 §11.8，原 10px）。
    return (
      <span
        className="flex flex-col items-start justify-center gap-px"
        style={{ lineHeight: 1 }}
      >
        <span
          className="fs-12 font-semibold tabular-nums text-ink-3"
          style={{ lineHeight: 1 }}
        >
          {crossDay.md}
        </span>
        <span
          className="fs-14 font-semibold tabular-nums text-ink-3"
          style={{ lineHeight: 1 }}
        >
          {crossDay.hhmm}
        </span>
      </span>
    );
  }
  return (
    <span className="fs-14 font-semibold tabular-nums text-ink-3">
      {phase.label}
    </span>
  );
}

/** 行链接读屏用的状态：可见的是「71'」「FT」「CANC」这类缩写，读出来用完整说法。 */
function spokenStatus(
  match: FmMatch,
  zh: boolean,
  crossDay?: CrossDayDate | null,
): string {
  const status = match.status;
  const phase = phaseOf(status);
  const clock = liveClockLabel(status);
  if (isLive(status)) {
    const minute = /^(\d{1,3}(?:\+\d{1,2})?)'$/.exec(clock)?.[1];
    if (minute) return zh ? `进行中，第 ${minute} 分钟` : `live, ${minute} minutes`;
    if (clock === "HT") return zh ? "中场休息" : "half time";
    if (clock === "点球") return zh ? "点球大战" : "penalty shoot-out";
    return zh ? "进行中" : "live";
  }
  if (phase.kind === "ft") return zh ? "完场" : "full time";
  if (status?.cancelled) return zh ? "已取消" : "cancelled";
  if (phase.kind === "upcoming") {
    const time = crossDay ? `${crossDay.md} ${crossDay.hhmm}` : phase.label;
    if (!time) return "";
    return zh ? `${time} 开赛` : `kick-off ${time}`;
  }
  if (clock === "延期") return zh ? "延期" : "postponed";
  if (clock === "腰斩") return zh ? "腰斩" : "abandoned";
  return phase.label;
}

function Crest({ team }: { team: FmMatch["home"] }) {
  return <TeamCrest teamId={team.id} name={team.name} size={20} src={team.imageUrl || undefined} />;
}

/**
 * 行容器：悬停放大（.hv-row → [data-zoom-inner]）挂在这里；relative 给覆盖链接定位（不能只靠 .hv-row，
 * 它的 position 只在精确指针下生效）。按下态：覆盖链接是空的，全局「按下变淡」看不出来，
 * 所以在行上用浅底按下色（简报 §11：浅底列表行另写 active 底色），只认覆盖链接被按下，点转播按钮时整行不变色。
 */
const ROW_CLASS = "hv-row group relative has-[>a:active]:bg-[var(--fm-press)]";

const TV_PILL_CLASS =
  "inline-flex h-6 max-w-full shrink-0 items-center gap-1 rounded-full bg-surface-2 px-2 fs-14 font-semibold text-ink-3";

/**
 * 转播频道小胶囊：首页勾选「电视播出」后在行内展示在哪看。
 *
 * 行链接是盖住整行的兄弟元素（见 MatchRow 的 rowLink），胶囊不在 `<Link>` 里面：
 * 有被折叠的频道时渲染成真正的 `<button>`（pointer-events-auto + z-1 浮在覆盖层上），
 * 点它只切换展开、不会跳去比赛页；清单本身由 `TvList` 渲染在行下方。
 * 没有可展开的内容时是纯展示：aria-hidden（频道已写进行链接的读屏名称），点击穿透到行链接。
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
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
        <rect x="2" y="7" width="20" height="14" rx="2" />
        <path d="M8 3l4 4 4-4" />
      </svg>
      <span className="min-w-0 truncate">{label}</span>
    </>
  );

  // 没有折叠的频道就没什么可展开的，保持普通胶囊（只有 title 提示）。
  if (!onToggle || more === 0) {
    return (
      <span aria-hidden className={`${TV_PILL_CLASS} overflow-hidden`} title={title}>
        {body}
      </span>
    );
  }

  return (
    <button
      type="button"
      data-chip=""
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
      onClick={onToggle}
      // fm-hit：胶囊视觉 24px 高，透明扩展到 44（不加 overflow-hidden，否则会裁掉扩展区；
      // 文字截断由内层 truncate 负责）。按下反馈用全局的 [data-chip] 变淡。
      className={`${TV_PILL_CLASS} fm-hit pointer-events-auto z-1 cursor-pointer select-none`}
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
        aria-hidden
        className="motion-safe:transition-transform"
        style={{ transform: open ? "rotate(180deg)" : "none" }}
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
    </button>
  );
}

/** 行内展开的全部转播频道。放在行（覆盖链接的定位范围）外面，点清单不会跳转。 */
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
      className={`flex-wrap items-center gap-2 bg-surface-2 px-3 py-2 ${className ?? ""}`}
    >
      <span className="fs-14 font-semibold text-ink-3">
        {lang === "zh" ? "全部转播" : "All broadcasters"}
      </span>
      {channels.map((name, i) => (
        <span
          key={`${name}-${i}`}
          title={name}
          className="inline-flex min-h-6 max-w-full items-center rounded-full bg-card px-2 fs-14 font-semibold text-ink"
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
  const zh = lang === "zh";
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
  // 「+N」展开的全部转播频道；清单渲染在行外面，点胶囊只切换展开状态、不跳转。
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

  // ── 读屏 ──────────────────────────────────────────────────────────
  // 行链接名称：「切尔西 对 利物浦，进行中，第 67 分钟，2 比 1」；可见的行内容整体 aria-hidden，避免重复朗读。
  const h = match.home.score ?? 0;
  const a = match.away.score ?? 0;
  // 完整队名对阵：既是行链接名称的开头，也作覆盖层的 title（可见队名会截断，悬停可看全名）。
  const matchup = zh ? `${homeName} 对 ${awayName}` : `${homeName} vs ${awayName}`;
  const rowLabel = [
    matchup,
    spokenStatus(match, zh, crossDay),
    hasScore ? (zh ? `${h} 比 ${a}` : `${h}–${a}`) : "",
    tv?.length ? (zh ? `转播：${tv.join("、")}` : `TV: ${tv.join(", ")}`) : "",
  ]
    .filter(Boolean)
    .join(zh ? "，" : ", ");
  // 比分变化（进球）时播一句带队名的话；平时为空，不会和行链接重复朗读，也不随分钟刷屏。
  const goalSpoken =
    hasScore && (flash.home || flash.away)
      ? zh
        ? `${homeName} ${h} 比 ${a} ${awayName}`
        : `${homeName} ${h}–${a} ${awayName}`
      : "";
  const goalLive = (
    <span className="sr-only" aria-live="polite" aria-atomic="true">
      {goalSpoken}
    </span>
  );

  // 行链接是盖住整行的覆盖层：整行可点、焦点环画在整行内侧；
  // 可见内容 pointer-events-none（点击穿透到这里），转播「+N」按钮是兄弟元素浮在上面，DOM 不再「链接套按钮」。
  // data-no-hover：覆盖层自己不缩放，悬停放大由外层 .hv-row → [data-zoom-inner] 负责（保持原有效果）。
  const rowLink = (
    <Link
      href={`/match/${match.id}`}
      aria-label={rowLabel}
      title={matchup}
      data-no-hover=""
      className="fm-focus-inset absolute inset-0"
    />
  );
  const toggleTv = () => setTvOpen((v) => !v);

  if (variant === "compact") {
    // 手机：上下叠放（原有结构，收紧行高）
    return (
      <div className="border-b border-line-soft last:border-0">
        {goalLive}
        <div className={`${ROW_CLASS} flex min-h-row items-stretch px-3`}>
          {rowLink}
          <div
            className="pointer-events-none flex w-full items-stretch gap-2 text-ink"
            data-zoom-inner=""
          >
            <div
              className="flex w-13 shrink-0 items-center justify-start py-2"
              aria-hidden
            >
              <StatusCell match={match} crossDay={crossDay} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 py-2">
              {[match.home, match.away].map((team, i) => (
                <div key={team.id} className="flex items-center gap-2" aria-hidden>
                  <Crest team={team} />
                  <span
                    className={`truncate fs-16 font-semibold ${
                      (i === 0 ? homeLost : awayLost) ? "text-ink-3" : "text-ink"
                    }`}
                  >
                    {i === 0 ? homeName : awayName}
                  </span>
                </div>
              ))}
              {tv?.length ? (
                // pb-1：胶囊命中区向下扩 10px，留够行内空间，不伸进下一行
                <div className="pb-1 pl-7 leading-none">
                  <TvPill channels={tv} open={tvOpen} onToggle={toggleTv} />
                </div>
              ) : null}
            </div>
            <div
              className="flex w-13 shrink-0 items-center justify-end py-2"
              aria-hidden
            >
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
        </div>
        {tvOpen && tv?.length ? (
          <TvList channels={tv} className="flex" />
        ) : null}
      </div>
    );
  }

  // 桌面：时间 | 主队名（右对齐）| 队徽 | 比分 | 比分 | 队徽 | 客队名（左对齐）
  return (
    <div
      className="fm-row-in border-b border-line-soft last:border-0"
      style={{ ["--i" as string]: Math.min(rowIndex, 9) }}
    >
      {goalLive}
      <div className={`${ROW_CLASS} hidden lg:block`}>
        {rowLink}
        <div
          // 有转播角标时行内更紧：列间距 12→8，把省下的 20px 留给队名；行高 44（min-h-row）
          className={`pointer-events-none grid min-h-row items-center px-3 text-ink ${tv?.length ? "gap-x-2" : "gap-x-3"}`}
          data-zoom-inner=""
          style={{
            // 有转播角标时单独占一列：之前塞在客队名后面，把队名挤成「桑坦…」
            gridTemplateColumns: tv?.length
              ? "62px minmax(0,1fr) 62px minmax(0,1fr) 88px 14px"
              : "62px minmax(0,1fr) 62px minmax(0,1fr) 14px",
          }}
        >
          <span className="t-num fs-14 text-ink-3" aria-hidden>
            <StatusCell match={match} crossDay={crossDay} />
          </span>

          <span className="flex min-w-0 items-center justify-end gap-2" aria-hidden>
            <span
              className={`truncate fs-16 font-semibold ${homeLost ? "text-ink-3" : "text-ink"}`}
            >
              {homeName}
            </span>
            <Crest team={match.home} />
          </span>

          <span className="justify-self-center" aria-hidden>
            <ScorePill
              home={match.home.score}
              away={match.away.score}
              show={hasScore && match.home.score !== undefined}
              live={live}
              flash={flash.home || flash.away}
              className="score-pill--list"
            />
          </span>

          <span className="flex min-w-0 items-center gap-2" aria-hidden>
            <Crest team={match.away} />
            <span
              className={`truncate fs-16 font-semibold ${awayLost ? "text-ink-3" : "text-ink"}`}
            >
              {awayName}
            </span>
          </span>
          {tv?.length ? (
            <span className="min-w-0 justify-self-end">
              <TvPill channels={tv} open={tvOpen} onToggle={toggleTv} compact />
            </span>
          ) : null}

          {/* 行尾箭头常显（触屏也看得到「可点」），悬停加深 */}
          <span
            aria-hidden
            className="text-ink-4 transition-colors group-hover:text-ink-2"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </span>
        </div>
      </div>

      {/* 展开的全部转播：在桌面行下方，位于行覆盖链接的范围之外 */}
      {tvOpen && tv?.length ? (
        <TvList channels={tv} className="hidden lg:flex" />
      ) : null}

      <div className="lg:hidden">
        <div className={`${ROW_CLASS} flex min-h-row items-stretch px-3`}>
          {rowLink}
          <div
            className="pointer-events-none flex w-full items-stretch gap-2 text-ink"
            data-zoom-inner=""
          >
            <div
              className="flex w-13 shrink-0 items-center justify-start py-3"
              aria-hidden
            >
              <StatusCell match={match} crossDay={crossDay} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 py-2">
              {[match.home, match.away].map((team, i) => (
                <div key={team.id} className="flex items-center gap-2" aria-hidden>
                  <Crest team={team} />
                  <span
                    className={`truncate fs-16 font-semibold ${
                      (i === 0 ? homeLost : awayLost) ? "text-ink-3" : "text-ink"
                    }`}
                  >
                    {i === 0 ? homeName : awayName}
                  </span>
                </div>
              ))}
              {tv?.length ? (
                // pb-1：胶囊命中区向下扩 10px，留够行内空间，不伸进下一行
                <div className="pb-1 pl-7 leading-none">
                  <TvPill channels={tv} open={tvOpen} onToggle={toggleTv} />
                </div>
              ) : null}
            </div>
            <div
              className="flex w-13 shrink-0 items-center justify-end py-2"
              aria-hidden
            >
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
        </div>
        {/* 展开的全部转播：手机行下方，位于行覆盖链接的范围之外 */}
        {tvOpen && tv?.length ? (
          <TvList channels={tv} className="flex" />
        ) : null}
      </div>
    </div>
  );
});
