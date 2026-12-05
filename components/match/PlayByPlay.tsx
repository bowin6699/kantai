"use client";

import type { MatchEvent } from "@/lib/matchTypes";
import { useI18n } from "@/lib/i18n";
import { EmptyState } from "@/components/ui/States";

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

/* 符号是落在白卡上的文字，颜色取文字色令牌（≥4.5，深浅主题自动切换）；
 * 牌单独画成小卡片（黄 --gold / 红 --fm-red 填充），不再用黄色文字「▮」（白底 1.7:1）。 */
const DOT: Record<Kind, { color: string; glyph: string }> = {
  goal: { color: "var(--fm-ink)", glyph: "⚽" },
  card: { color: "var(--gold)", glyph: "" },
  sub: { color: "var(--fm-accent-text)", glyph: "⇄" },
  half: { color: "var(--fm-ink-3)", glyph: "⏱" },
  added: { color: "var(--fm-ink-4)", glyph: "+" },
  pen: { color: "var(--fm-signal-text)", glyph: "◎" },
  var: { color: "var(--fm-ink-3)", glyph: "VAR" },
  other: { color: "var(--fm-ink-4)", glyph: "•" },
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

  if (!usable.length) return <EmptyState title={t("noData")} />;

  return (
    <div className="pb-2">
      {live && (
        <div
          className="flex items-center gap-2 border-b px-4 py-2 fs-14 font-semibold"
          style={{ borderColor: "var(--fm-line)", color: "var(--fm-live)" }}
        >
          <span
            aria-hidden
            className="fm-pulse inline-block size-1.5 rounded-full"
            style={{ background: "var(--fm-live)" }}
          />
          {lang === "zh" ? "实时更新中 · 20 秒刷新" : "Updating live · every 20s"}
        </div>
      )}

      {usable.map((e, i) => {
        const kind = classify(e);
        const dot = DOT[kind];
        const min = e.timeStr ?? e.time;
        // 红牌只在本行改色（原写法直接改共享的 DOT.card，之后所有黄牌都会变红）
        let cardColor = dot.color;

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
          if (isRed) cardColor = "var(--fm-red)";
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
            className="fm-rise flex gap-3 border-b px-4 py-3 last:border-0"
            style={{
              borderColor: "var(--fm-line-soft)",
              animationDelay: `${Math.min(i * 20, 300)}ms`,
            }}
          >
            <span
              className="grid h-6 min-w-8 shrink-0 place-items-center rounded-sm px-1 fs-14 font-semibold tabular-nums"
              style={{
                // 进球分钟：蓝色实底 + --fm-on-accent（与事件时间轴一致）
                background: kind === "goal" ? "var(--blue)" : "var(--fm-hover)",
                color: kind === "goal" ? "var(--fm-on-accent)" : "var(--fm-ink-3)",
              }}
            >
              {kind === "added" ? "+" : `${min}'`}
            </span>

            <div className="min-w-0 flex-1">
              {/* 首行与左侧 24px 分钟块同高，三者垂直居中对齐 */}
              <div className="flex min-h-6 items-center gap-2">
                {kind === "card" ? (
                  <span
                    aria-hidden
                    title={kind}
                    className="inline-block h-3 w-2 shrink-0 rounded-xs"
                    style={{
                      background: cardColor,
                      boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--fm-ink) 14%, transparent)",
                    }}
                  />
                ) : (
                  <span
                    className="shrink-0 fs-14"
                    style={{ color: dot.color }}
                    title={kind}
                  >
                    {dot.glyph}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                  {main || "—"}
                </span>
                {score && (
                  <span
                    className="shrink-0 rounded-sm px-1 fs-14 font-semibold tabular-nums"
                    style={{ background: "var(--fm-hover)", color: "var(--fm-ink-2)" }}
                  >
                    {score}
                  </span>
                )}
              </div>
              {(sub || (kind !== "half" && kind !== "added")) && (
                <div className="mt-1 flex items-center gap-1 fs-14" style={{ color: "var(--fm-ink-4)" }}>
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
