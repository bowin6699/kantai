"use client";

import type { MatchEvent } from "@/lib/matchTypes";
import { hhmm } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { zhPlayer } from "@/lib/zhPlayers";
import { describeEvent, type EventIcon } from "./eventLabels";
// 手机端（<640px）的对称网格规则；桌面端完全不应用，见文件内注释
import "./EventTimeline.css";

/** 事件图标：黄/红牌小卡片、两黄变一红黄红对半、VAR 小徽标，其余用文字符号；最后一档是灰点 */
function EventGlyph({ icon }: { icon: EventIcon }) {
  if (icon.kind === "card" || icon.kind === "card2")
    return (
      <span
        aria-hidden
        className="inline-block h-[12px] w-[9px] shrink-0 rounded-[2px]"
        style={{
          background:
            icon.kind === "card2"
              ? "linear-gradient(90deg, #e8c020 0 50%, var(--color-live) 50% 100%)"
              : icon.color,
          boxShadow: "inset 0 0 0 1px rgba(0,0,0,.12)",
        }}
      />
    );
  if (icon.kind === "var")
    return (
      <span
        aria-hidden
        className="shrink-0 rounded-[3px] px-[3px] fs-12 font-bold leading-[14px] tracking-[0.02em]"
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
        className="inline-block h-[6px] w-[6px] shrink-0 rounded-full"
        style={{ background: icon.color }}
      />
    );
  return (
    <span aria-hidden className="shrink-0 leading-none fs-14" style={{ color: icon.color }}>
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

  // 先按分钟排序，再逐条判定「是什么事件」并做空白行硬过滤：
  // 既没有球员名、也没有类型文案/图标的行（上游 Comment 占位行）在这里被丢弃，
  // 组件不依赖 payload 恰好为空，未知类型未来也不会再渲染成孤立灰点。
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
        <div
          className="flex items-center justify-center gap-2 px-4 py-5 fs-14"
          style={{ color: "var(--fm-ink-3)" }}
        >
          <span aria-hidden className="fs-16 opacity-70">🕒</span>
          <span>{note}</span>
        </div>
      );
    return (
      <div className="px-4 py-10 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
        {t("noData")}
      </div>
    );
  }

  return (
    <div className="et-timeline mx-auto w-full max-w-[1040px]">
      <div
        className="flex items-center justify-between border-b px-4 py-2.5 fs-14 font-semibold"
        style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-3)" }}
      >
        <span>{homeName}</span>
        <span>{awayName}</span>
      </div>

      <div className="relative px-2 py-2">
        <span
          className="absolute inset-y-2 left-1/2 w-px -translate-x-1/2"
          style={{ background: "var(--fm-line)" }}
        />
        {rows.map((row) => {
          const { key, index, icon, isGoal, isHome, minute, main, assist, note: eventNote, centered, separator } = row;

          const nameNode = (
            <span className="et-name truncate fs-14 font-semibold">
              {main}
              {assist && (
                <span className="ml-1 fs-14 font-medium" style={{ color: "var(--fm-ink-4)" }}>
                  ({assist})
                </span>
              )}
              {eventNote && (
                <span className="ml-1 fs-12 font-medium" style={{ color: "var(--fm-ink-3)" }}>
                  · {eventNote}
                </span>
              )}
            </span>
          );

          if (centered) {
            return (
              <div
                key={key}
                className="fm-rise hv-line relative rounded-[4px] py-1.5"
                style={{ animationDelay: `${Math.min(index * 26, 400)}ms` }}
              >
                <div data-zoom-inner className="flex items-center justify-center gap-2">
                  <span
                    className="num grid h-[22px] min-w-[26px] place-items-center rounded-full px-1.5 fs-12 font-semibold"
                    style={{ background: "var(--fm-hover)", color: "var(--fm-ink-3)" }}
                  >
                    {minute}
                  </span>
                  {!separator && <EventGlyph icon={icon} />}
                  <span className="fs-12 font-semibold" style={{ color: "var(--fm-ink-4)" }}>
                    {main}
                    {eventNote && (
                      <span className="ml-1 fs-12 font-medium" style={{ color: "var(--fm-ink-3)" }}>
                        · {eventNote}
                      </span>
                    )}
                  </span>
                </div>
              </div>
            );
          }

          return (
            <div
              key={key}
              className="fm-rise hv-line relative rounded-[4px] py-1.5"
              style={{ animationDelay: `${Math.min(index * 26, 400)}ms` }}
            >
              {/* 桌面：flex 左主队 / 中轴分钟 / 右客队；手机（<640px）：CSS 改为
                  minmax(0,1fr) 36px minmax(0,1fr) 的三列对称网格，见 EventTimeline.css */}
              <div data-zoom-inner className="et-row-inner flex items-stretch gap-2">
                <div className="et-col-home flex flex-1 items-center justify-end gap-1.5 pr-1">
                  {isHome === true && (
                    <>
                      {nameNode}
                      <EventGlyph icon={icon} />
                    </>
                  )}
                </div>

                <span
                  className="et-minute num z-10 grid h-[22px] min-w-[26px] shrink-0 place-items-center rounded-full px-1.5 fs-12 font-semibold"
                  style={{
                    background: isGoal ? "var(--color-brand)" : "var(--fm-hover)",
                    color: isGoal ? "var(--fm-on-ink)" : "var(--fm-ink-3)",
                  }}
                >
                  {minute}
                </span>

                <div className="et-col-away flex flex-1 items-center gap-1.5 pl-1">
                  {isHome === false && (
                    <>
                      <EventGlyph icon={icon} />
                      {nameNode}
                    </>
                  )}
                </div>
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
    <div className="px-4 pb-3 fs-14" style={{ color: "var(--fm-ink-4)" }}>
      {hhmm(iso)}
    </div>
  );
}
