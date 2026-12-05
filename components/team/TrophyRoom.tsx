"use client";

import { useI18n } from "@/lib/i18n";
import { zhLeague } from "@/lib/zhNames";
import { zhCountry } from "@/lib/zhCountries";
import { Tile } from "./b/Tile";
import type { TrophyEntry } from "./types";

/**
 * 荣誉室（B 控制台 TRO 面板）：fotmob 球队 History 标签页的主体（`history.trophyList`）。
 * 客户端组件：需要 `useI18n` 跟随中英切换；数据仍由服务端页面传入。
 * 版式照原型：行内「赛事名 · 冠亚数 · 详情」，展开为夺冠赛季列表。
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
    <Tile src="TRO" title="荣誉室" meta={`${rows.length} 项`}>
      <div className="tmb-trophy">
        {rows.map((t) => {
          const seasons = (t.seasonsWon ?? "").split(",").filter(Boolean);
          return (
            <details key={t.name}>
              <summary data-zoom-inner>
                <span className="nm">{zhLeague(t.name, lang)}</span>
                <span className="cnt">
                  {/* 0 冠只有亚军时不要留前导「· 」（世俱杯 · 1 亚 → 1 亚） */}
                  {[t.won ? `${t.won} 冠` : "", t.runnerup ? `${t.runnerup} 亚` : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {seasons.length > 0 && <span className="tog">详情</span>}
              </summary>
              {seasons.length > 0 && <p>{seasons.map(zhSeason).join("、")}</p>}
            </details>
          );
        })}
      </div>
    </Tile>
  );
}
