"use client";

import type { MatchEvent } from "@/lib/matchTypes";
import { useI18n } from "@/lib/i18n";

type Kind = "goal" | "card" | "sub" | "half" | "added" | "pen" | "var" | "other";

function classify(e: MatchEvent): Kind {
  const t = String(e.type ?? "").toLowerCase();
  if (t.includes("goal")) return "goal";
  if (t.includes("card")) return "card";
  if (t.includes("substitution")) return "sub";
  if (t.includes("half")) return "half";
  if (t.includes("addedtime")) return "added";
  if (t.includes("penalt")) return "pen";
  if (t.includes("var")) return "var";
  return "other";
}

const DOT: Record<Kind, { bg: string; glyph: string }> = {
  goal: { bg: "var(--fm-ink)", glyph: "⚽" },
  card: { bg: "#f0c000", glyph: "▮" },
  sub: { bg: "var(--blue)", glyph: "⇄" },
  half: { bg: "#717171", glyph: "⏱" },
  added: { bg: "#9f9f9f", glyph: "+" },
  pen: { bg: "var(--fm-signal)", glyph: "◎" },
  var: { bg: "var(--fm-ink-3)", glyph: "VAR" },
  other: { bg: "#9f9f9f", glyph: "•" },
};

export function PlayByPlay({
  events,
  homeName,
  awayName,
  live,
}: {
  events: MatchEvent[];
  homeName: string;
  awayName: string;
  live?: boolean;
}) {
  const { lang, t } = useI18n();

  const usable = events
    .filter((e) => {
      const k = classify(e);
      if (k === "other") return false; // upstream "Comment" rows arrive without text
      return true;
    })
    .sort(
      (a, b) =>
        (b.time ?? 0) - (a.time ?? 0) ||
        (b.overloadTime ?? 0) - (a.overloadTime ?? 0),
    );

  if (!usable.length)
    return (
      <div className="px-4 py-14 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
        {t("noData")}
      </div>
    );

  return (
    <div className="pb-2">
      {live && (
        <div
          className="flex items-center gap-1.5 border-b px-4 py-2 fs-14 font-semibold"
          style={{ borderColor: "var(--fm-line)", color: "var(--color-live)" }}
        >
          <span
            className="fm-pulse inline-block h-[6px] w-[6px] rounded-full"
            style={{ background: "var(--color-live)" }}
          />
          {lang === "zh" ? "实时更新中 · 20 秒刷新" : "Updating live · every 20s"}
        </div>
      )}

      {usable.map((e, i) => {
        const kind = classify(e);
        const dot = DOT[kind];
        const min = e.timeStr ?? e.time;

        let main = "";
        let sub = "";
        let score = "";

        if (kind === "goal") {
          main = e.nameStr || e.player?.name || (lang === "zh" ? "进球" : "Goal");
          const assist = e.assistPlayer?.name;
          sub = [
            e.ownGoal ? (lang === "zh" ? "乌龙球" : "Own goal") : "",
            e.isPenaltyShootoutEvent ? (lang === "zh" ? "点球大战" : "Penalty shootout") : "",
            assist ? (lang === "zh" ? `助攻 ${assist}` : `Assist ${assist}`) : "",
          ]
            .filter(Boolean)
            .join(" · ");
          if (e.newScore) score = `${e.newScore[0]} - ${e.newScore[1]}`;
        } else if (kind === "card") {
          main = e.nameStr || e.player?.name || "";
          const isRed = String(e.card ?? "").toLowerCase().includes("red");
          sub = isRed
            ? lang === "zh"
              ? "红牌"
              : "Red card"
            : lang === "zh"
              ? "黄牌"
              : "Yellow card";
          if (isRed) dot.bg = "var(--fm-signal)";
        } else if (kind === "sub") {
          const names = (e.swap ?? []) as { name?: string }[];
          main = names.map((n) => n?.name).filter(Boolean).join(" / ") || (lang === "zh" ? "换人" : "Substitution");
          sub = lang === "zh" ? "换人调整" : "Substitution";
        } else if (kind === "half") {
          const isFt = e.time >= 90;
          main = isFt
            ? lang === "zh"
              ? "全场结束"
              : "Full-time"
            : lang === "zh"
              ? "半场结束"
              : "Half-time";
        } else if (kind === "added") {
          const n = (e as { minutesAddedInput?: number }).minutesAddedInput;
          main = lang === "zh" ? `补时 ${n ?? ""} 分钟` : `${n ?? ""} min added`;
        }

        const isHome = !!e.isHome;

        return (
          <div
            key={`${e.reactKey ?? i}-${i}`}
            className="fm-rise flex gap-2.5 border-b px-4 py-2.5 last:border-0"
            style={{
              borderColor: "var(--fm-line-soft)",
              animationDelay: `${Math.min(i * 20, 300)}ms`,
            }}
          >
            <span
              className="mt-0.5 grid h-[22px] min-w-[30px] shrink-0 place-items-center rounded-[5px] px-1 fs-14 font-semibold tabular-nums"
              style={{
                background:
                  kind === "goal" ? "var(--color-brand)" : "var(--fm-hover)",
                color: kind === "goal" ? "var(--fm-on-ink)" : "var(--fm-ink-3)",
              }}
            >
              {kind === "added" ? "+" : `${min}'`}
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  className="shrink-0 fs-14"
                  style={{ color: dot.bg }}
                  title={kind}
                >
                  {dot.glyph}
                </span>
                <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                  {main || "—"}
                </span>
                {score && (
                  <span
                    className="shrink-0 rounded-[4px] px-1 fs-14 font-semibold tabular-nums"
                    style={{ background: "var(--fm-hover)", color: "var(--fm-ink-2)" }}
                  >
                    {score}
                  </span>
                )}
              </div>
              {(sub || (kind !== "half" && kind !== "added")) && (
                <div className="mt-0.5 flex items-center gap-1.5 fs-14" style={{ color: "var(--fm-ink-4)" }}>
                  {sub && <span>{sub}</span>}
                  {sub && <span>·</span>}
                  <span className="truncate">{isHome ? homeName : awayName}</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
