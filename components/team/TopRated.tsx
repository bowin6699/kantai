import Link from "next/link";
import { zhPlayer } from "@/lib/zhPlayers";
import { PlayerAvatar } from "./PlayerAvatar";
import type { TeamTopPlayer } from "./types";

/**
 * 球队页「评分最高」（fotmob 的 Top rated）。
 *
 * 数据来自 `teams?id=X` 的 `overview.topPlayers.byRating.players`（实测固定 3 人）。
 * 上游每条是 { id, name, value, stat.name === "rating", rank }，`rank` 是联赛内的
 * 总排名（曼联三人分别是 9 / 30 / 54），放在队内榜单里会让人误读，所以不展示，
 * 只展示队内排序后的评分。
 *
 * 任一字段缺失则返回 null；调用方用 `pickTopRated()` 判断要不要渲染标题。
 */

const RATING_COLOR = (r: number) =>
  r >= 8
    ? "var(--fm-rate-8)"
    : r >= 7
      ? "var(--fm-rate-7)"
      : r >= 6
        ? "var(--fm-rate-6)"
        : "var(--fm-rate-5)";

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
    <div className="px-3 pb-1 pt-0.5">
      <div
        className="overflow-hidden rounded-[8px] border"
        style={{ borderColor: "var(--fm-line)" }}
      >
        {players.map((p) => (
          <Link
            key={p.id}
            href={`/players/${p.id}`}
            className="hv-line flex h-[34px] items-center border-b px-2.5 last:border-0"
            style={{ borderColor: "var(--fm-line-soft)" }}
          >
            <span data-zoom-inner className="flex h-full min-w-0 flex-1 items-center gap-2">
            <PlayerAvatar id={p.id ?? 0} name={zhPlayer(p.name ?? "")} size={22} />
            <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
              {zhPlayer(p.name ?? "")}
            </span>
            <span
              className="grid h-[18px] min-w-[34px] shrink-0 place-items-center rounded-[4px] px-1 fs-14 font-semibold tabular-nums text-[var(--fm-rate-ink)]"
              style={{ background: RATING_COLOR(p.value ?? 0) }}
            >
              {(p.value ?? 0).toFixed(2)}
            </span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}