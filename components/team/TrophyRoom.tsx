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
    <section className="border-t border-line px-4 py-4">
      <h3 className="mb-2 fs-14 font-semibold">荣誉室</h3>
      <div className="flex flex-col">
        {rows.map((t) => {
          const seasons = (t.seasonsWon ?? "").split(",").filter(Boolean);
          return (
            <details key={t.name} className="group border-t border-line">
              <summary className="hv-line flex min-h-row-dense cursor-pointer list-none items-center rounded-sm px-2 [&::-webkit-details-marker]:hidden">
                <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                    {zhLeague(t.name, lang)}
                  </span>
                  <span className="shrink-0 fs-14 tabular-nums text-ink-3">
                    {/* 0 冠只有亚军时不要留前导「· 」（世俱杯 · 1 亚 → 1 亚） */}
                    {[t.won ? `${t.won} 冠` : "", t.runnerup ? `${t.runnerup} 亚` : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {seasons.length > 0 && (
                    <span className="shrink-0 fs-14 text-ink-4">详情</span>
                  )}
                </span>
              </summary>
              {seasons.length > 0 && (
                <p className="px-2 pb-3 pt-1 fs-14 leading-relaxed text-ink-3">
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
