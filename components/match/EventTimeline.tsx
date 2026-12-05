"use client";

import type { MatchEvent } from "@/lib/matchTypes";
import { hhmm } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { zhPlayer } from "@/lib/zhPlayers";
import { EmptyState } from "@/components/ui/States";
import { describeEvent, type EventIcon } from "./eventLabels";
// B 控制台时间轴样式（方角、等宽分钟、极简分隔条）
import "./EventTimeline.css";

/**
 * 事件图标（B 控制台版）：黄/红牌方块、两黄变一红黄红对半、VAR 方角徽标，
 * 其余用既有文字符号；最后一档是中性灰方块。颜色仍全部来自 eventLabels 的令牌。
 */
function EventGlyph({ icon }: { icon: EventIcon }) {
  if (icon.kind === "card" || icon.kind === "card2")
    return (
      <span
        aria-hidden
        className="mcb-card"
        style={{
          background:
            icon.kind === "card2"
              ? "linear-gradient(90deg, var(--b-amber) 0 50%, var(--b-live) 50% 100%)"
              : icon.color,
          boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--b-text) 18%, transparent)",
        }}
      />
    );
  if (icon.kind === "var")
    return (
      <span
        aria-hidden
        className="mcb-varbadge"
        style={{ color: icon.color, boxShadow: `inset 0 0 0 1px ${icon.color}` }}
      >
        VAR
      </span>
    );
  const glyph =
    icon.kind === "ball" || icon.kind === "ownGoal"
      ? "⚽"
      : icon.kind === "penalty"
        ? "◎"
        : icon.kind === "sub"
          ? "⇄"
          : icon.kind === "miss"
            ? "✕"
            : icon.kind === "offside"
              ? "⚑"
              : icon.kind === "injury"
                ? "✚"
                : "";
  if (!glyph)
    return (
      <span
        aria-hidden
        className="mcb-dotk"
        style={{ background: icon.color }}
      />
    );
  return (
    <span aria-hidden className="mcb-glyph" style={{ color: icon.color }}>
      {glyph}
    </span>
  );
}

interface TimelineRow {
  key: string;
  index: number;
  icon: EventIcon;
  isGoal: boolean;
  isHome: boolean | null;
  minute: string;
  /** 主文案：球员名，没有名字时退回事件类型文案（如「红牌」「VAR 回看：黄牌取消」） */
  main: string;
  /** 进球助攻，显示在名字后的括号里 */
  assist: string;
  /** VAR 判罚、点球、乌龙、两黄变一红等说明，接在名字后 */
  note: string;
  /** 半场/全场/补时等没有主客之分的事件，居中显示成一条分隔行 */
  centered: boolean;
  /** 纯文字分隔条（半场/补时）：不画图标 */
  separator: boolean;
}

/**
 * 赛况时间轴（方向 B「控制台」）。
 *
 * 数据源、排序、空白行过滤、主客判定、秒/补时分钟拼接与旧版逐条一致，
 * 只把版式换成 B：等宽分钟居中、主客对称两翼、半场/全场压成一条信标分隔条。
 */
export function EventTimeline({
  events,
  homeName,
  awayName,
  note,
}: {
  events: MatchEvent[];
  homeName: string;
  awayName: string;
  /** 未开赛时给一句紧凑提示（如「11月21日 20:30 开球」），替代大块空态 */
  note?: string;
}) {
  const { t, lang } = useI18n();
  const zh = lang !== "en";

  // 先按分钟排序，再逐条判定「是什么事件」并做空白行硬过滤：
  // 既没有球员名、也没有类型文案/图标的行（上游 Comment 占位行）在这里被丢弃。
  const rows: TimelineRow[] = [...events]
    .sort((a, b) => (a.time ?? 0) - (b.time ?? 0) || (a.overloadTime ?? 0) - (b.overloadTime ?? 0))
    .flatMap((e, index): TimelineRow[] => {
      const description = describeEvent(e, lang);
      const type = (e.type || "").toLowerCase();
      const isSub = type.includes("substitution");
      const swapNames = Array.isArray(e.swap)
        ? (e.swap as { name?: string }[])
            .map((x) => (typeof x?.name === "string" ? zhPlayer(x.name.trim(), lang) : ""))
            .filter(Boolean)
            .join(" / ")
        : "";
      const rawName =
        (typeof e.nameStr === "string" ? e.nameStr.trim() : "") ||
        e.player?.name?.trim() ||
        (isSub ? swapNames : "");
      const playerName = rawName ? zhPlayer(rawName, lang) : "";
      const main = playerName || description.text;
      if (!main) return [];
      const assist =
        (description.kind === "goal" || description.kind === "ownGoal") && e.assistPlayer?.name
          ? zhPlayer(e.assistPlayer.name, lang)
          : "";
      const isHome = e.isHome === true ? true : e.isHome === false ? false : null;
      const rawTime =
        e.timeStr !== undefined && e.timeStr !== null ? String(e.timeStr) : String(e.time);
      const minute = rawTime.includes("+")
        ? `${rawTime.replace(/\s+/g, "")}'`
        : e.overloadTime
          ? `${rawTime}+${e.overloadTime}'`
          : `${rawTime}'`;
      return [
        {
          key: e.reactKey || `event-${index}`,
          index,
          icon: description.icon,
          isGoal: description.kind === "goal" || description.kind === "ownGoal",
          isHome,
          minute,
          main,
          assist,
          // 有球员名时把类型说明接在名字后；没有名字时说明已经在 main 里了
          note: playerName ? description.note : "",
          centered: description.separator || isHome === null,
          separator: description.separator,
        },
      ];
    });

  if (!rows.length) {
    if (note)
      return (
        <div className="mcb-tl-empty">
          <span aria-hidden>◷</span>
          <span>{note}</span>
        </div>
      );
    return <EmptyState compact title={t("noData")} />;
  }

  return (
    <div className="mcb-tl" data-p8="match-events">
      <div className="mcb-tl-hd">
        <span className="mcb-tl-team h">
          <i aria-hidden className="mcb-side-dot h" />
          <span className="t">{homeName}</span>
        </span>
        <span className="mcb-tl-key">
          {zh ? "时间轴" : "TIMELINE"} · {zh ? "分钟" : "MIN"}
        </span>
        <span className="mcb-tl-team a">
          <span className="t">{awayName}</span>
          <i aria-hidden className="mcb-side-dot a" />
        </span>
      </div>

      <div className="mcb-tl-list">
        {rows.map((row) => {
          const { key, icon, isGoal, isHome, minute, main, assist, note: eventNote, centered, separator } =
            row;

          const nameNode = (
            <span className="mcb-tl-name">
              <b>{main}</b>
              {assist && <small className="asst">({assist})</small>}
              {eventNote && <small className="note">· {eventNote}</small>}
            </span>
          );

          if (centered) {
            return (
              <div key={key} className="mcb-tl-sep" data-minute={minute} data-zoom-inner>
                <b className="t">{minute}</b>
                {!separator && <EventGlyph icon={icon} />}
                <span className="txt">
                  {main}
                  {eventNote && <small className="note">· {eventNote}</small>}
                </span>
              </div>
            );
          }

          return (
            <div
              key={key}
              className="mcb-tl-row"
              data-goal={isGoal ? "true" : undefined}
              data-side={isHome ? "h" : "a"}
              data-minute={minute}
              data-zoom-inner
            >
              <div className="mcb-tl-side h">
                {isHome === true && (
                  <>
                    {nameNode}
                    <EventGlyph icon={icon} />
                  </>
                )}
              </div>
              <span className={`mcb-tl-m${isGoal ? " goal" : ""}`}>{minute}</span>
              <div className="mcb-tl-side a">
                {isHome === false && (
                  <>
                    <EventGlyph icon={icon} />
                    {nameNode}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function KickoffNote({ iso }: { iso: string }) {
  return (
    <div className="mcb-tl-empty" style={{ justifyContent: "flex-start" }}>
      {hhmm(iso)}
    </div>
  );
}
