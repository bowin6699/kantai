"use client";

import { useI18n } from "@/lib/i18n";
import { zhLeague } from "@/lib/zhNames";
import { zhCountry } from "@/lib/zhCountries";
import type { TrophyEntry } from "./types";

/**
 * 荣誉室：fotmob 球队 History 标签页的主体（`history.trophyList`）。
 * 客户端组件：需要 `useI18n` 跟随中英切换；数据仍由服务端页面传入。
 */
/** `2008 Japan` → `2008 日本`：赛季标签里偶尔带主办国。 */
function zhSeason(label: string): string {
  return label
    .split(/\s+/)
    .map((w) => (/^[A-Z][a-z]+$/.test(w) ? zhCountry(w) : w))
    .join(" ");
}

export function TrophyRoom({ trophies }: { trophies?: TrophyEntry[] | null }) {
  const { lang } = useI18n();
  if (!trophies || trophies.length === 0) return null;
  // 冠亚军都为 0 的赛事（只是参加过）没有展示价值
  const rows = trophies.filter((t) => (t.won ?? 0) + (t.runnerup ?? 0) > 0);
  if (rows.length === 0) return null;
  return (
    <section className="px-4 py-4" style={{ borderTop: "1px solid var(--fm-line)" }}>
      <h3 className="mb-2 fs-14 font-semibold">荣誉室</h3>
      <div className="flex flex-col">
        {rows.map((t) => {
          const seasons = (t.seasonsWon ?? "").split(",").filter(Boolean);
          return (
            <details
              key={t.name}
              className="group"
              style={{ borderTop: "1px solid var(--fm-line)" }}
            >
              <summary className="hv-line flex cursor-pointer list-none items-center rounded-[6px] px-1.5 py-[7px] [&::-webkit-details-marker]:hidden">
                <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                    {zhLeague(t.name, lang)}
                  </span>
                  <span
                    className="shrink-0 fs-14 tabular-nums"
                    style={{ color: "var(--fm-ink-3)" }}
                  >
                    {/* 0 冠只有亚军时不要留前导「· 」（世俱杯 · 1 亚 → 1 亚） */}
                    {[t.won ? `${t.won} 冠` : "", t.runnerup ? `${t.runnerup} 亚` : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {seasons.length > 0 && (
                    <span className="shrink-0 fs-14" style={{ color: "var(--fm-ink-4)" }}>
                      详情
                    </span>
                  )}
                </span>
              </summary>
              {seasons.length > 0 && (
                <p
                  className="mt-1.5 fs-14 leading-[1.7]"
                  style={{ color: "var(--fm-ink-3)" }}
                >
                  {seasons.map(zhSeason).join("、")}
                </p>
              )}
            </details>
          );
        })}
      </div>
    </section>
  );
}
