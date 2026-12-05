import type { CSSProperties } from "react";
import Link from "next/link";
import { zhPlayer } from "@/lib/zhPlayers";
import { PlayerAvatar } from "./PlayerAvatar";
import { ratingBg } from "./rating";
import { Tile } from "./b/Tile";
import type { TeamTopPlayer } from "./types";

/**
 * 球队页「评分最高」（fotmob 的 Top rated），B 控制台 RAT 面板。
 *
 * 数据来自 `teams?id=X` 的 `overview.topPlayers.byRating.players`（实测固定 3 人）。
 * 上游每条是 { id, name, value, stat.name === "rating", rank }，`rank` 是联赛内的
 * 总排名（曼联三人分别是 9 / 30 / 54），放在队内榜单里会让人误读，所以不展示，
 * 只展示队内排序后的评分。
 *
 * 版式照原型 .rank（p / nm / lv / v）：序号两位、头像、姓名、评分电平条、两位小数评分。
 * 评分色（ratingBg：≥8 / ≥7 / ≥6 / 其余）落在这条电平条的填充上，不再单占一个徽标位。
 *
 * 任一字段缺失则返回 null；调用方用 `pickTopRated()` 判断要不要渲染标题。
 */

/** 过滤掉缺 id/name/value 的条目，按评分降序，最多取 5 人。 */
export function pickTopRated(
  players?: TeamTopPlayer[] | null,
  limit = 5,
): TeamTopPlayer[] {
  return (players ?? [])
    .filter(
      (p): p is TeamTopPlayer =>
        typeof p?.id === "number" &&
        typeof p?.name === "string" &&
        p.name.length > 0 &&
        typeof p?.value === "number" &&
        Number.isFinite(p.value),
    )
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
    .slice(0, limit);
}

export function TopRated({ players }: { players: TeamTopPlayer[] }) {
  if (!players.length) return null;

  return (
    <Tile src="RAT" title="评分最高">
      <ol className="tmb-rank">
        {players.map((p, i) => {
          const rating = p.value ?? 0;
          return (
            <li key={p.id}>
              <span className="p">{String(i + 1).padStart(2, "0")}</span>
              <PlayerAvatar id={p.id ?? 0} name={zhPlayer(p.name ?? "")} size={24} />
              <span className="nm">
                <Link href={`/players/${p.id}`}>{zhPlayer(p.name ?? "")}</Link>
              </span>
              <span className="tmb-lv">
                <i
                  style={
                    {
                      "--w": `${Math.min(100, rating * 10)}%`,
                      background: ratingBg(rating),
                    } as CSSProperties
                  }
                />
              </span>
              <span className="v">{rating.toFixed(2)}</span>
            </li>
          );
        })}
      </ol>
    </Tile>
  );
}
