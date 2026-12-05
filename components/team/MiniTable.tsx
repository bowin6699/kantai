import Link from "next/link";
import type { TableBlock, TableRow, TeamPayloadData } from "./types";
import { zhLeague, zhTeam } from "@/lib/zhNames";

/** table 可能是数组（联赛 + 杯赛），也可能是单个对象 */
function toBlocks(table: TeamPayloadData["table"]): TableBlock[] {
  if (!table) return [];
  return Array.isArray(table) ? table : [table];
}

export function pickTableBlock(
  table: TeamPayloadData["table"],
  primaryLeagueId?: number,
): { block?: TableBlock; rows: TableRow[] } {
  const blocks = toBlocks(table).filter((b) => (b?.data?.table?.all?.length ?? 0) > 0);
  if (!blocks.length) return { rows: [] };
  const block =
    blocks.find((b) => b.data?.leagueId === primaryLeagueId) ??
    blocks[0];
  return { block, rows: block.data?.table?.all ?? [] };
}

/**
 * 概览里的迷你积分榜：本队前后各 2 名，共 5 行，高亮本队。
 */
export function MiniTable({
  table,
  teamId,
  primaryLeagueId,
}: {
  table: TeamPayloadData["table"];
  teamId: number;
  primaryLeagueId?: number;
}) {
  const { block, rows } = pickTableBlock(table, primaryLeagueId);
  if (rows.length === 0) return null;

  const idx = rows.findIndex((r) => r.id === teamId);
  if (idx < 0) return null;

  const start = Math.max(0, Math.min(idx - 2, rows.length - 5));
  const nearby = rows.slice(start, start + 5);
  const leagueId = block?.data?.leagueId;
  const leagueName = zhLeague(block?.data?.leagueName ?? "");

  return (
    <div className="px-3 pb-1 pt-1">
      <div className="overflow-hidden rounded-sm border border-line">
        {/* 标题条压在 hover 底上：次级文字用 ink-3（ink-4 在这层底上只有 4.39:1） */}
        <div className="flex items-baseline justify-between border-b border-line-soft bg-hover px-3 py-1">
          <span className="fs-14 font-semibold text-ink-3">
            {leagueName || "联赛积分榜"}
          </span>
          <span className="fs-14 tabular-nums text-ink-3">{rows.length} 队</span>
        </div>

        <div className="flex items-center gap-2 px-3 pb-1 pt-2 fs-14 text-ink-4">
          <span className="w-4 shrink-0">#</span>
          <span className="min-w-0 flex-1">球队</span>
          <span className="w-6 shrink-0 text-right">场</span>
          <span className="w-7 shrink-0 text-right">净</span>
          <span className="w-6 shrink-0 text-right">分</span>
        </div>

        {nearby.map((r) => {
          const me = r.id === teamId;
          const weak = me ? "text-ink-3" : "text-ink-4 group-hover:text-ink-3";
          return (
            <Link
              key={r.id}
              href={`/teams/${r.id}/overview`}
              data-me={me ? "" : undefined}
              aria-current={me ? "true" : undefined}
              className={`group hv-srow fm-focus-inset flex min-h-row-dense items-center gap-2 border-t border-l-2 border-t-line-soft px-3 ${
                me ? "border-l-brand bg-hover" : "border-l-transparent"
              }`}
            >
              <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
              <span
                className={`w-4 shrink-0 fs-14 font-semibold tabular-nums ${
                  me ? "text-brand-text" : "text-ink-4 group-hover:text-ink-3"
                }`}
              >
                {r.idx}
              </span>
              <span
                data-srow-pop=""
                className={`min-w-0 flex-1 truncate fs-14 ${me ? "font-bold" : "font-semibold"}`}
              >
                {zhTeam(r.name)}
              </span>
              {/* 本队行是悬停底（--fm-hover），ink-4 在上面只有 4.39:1 → 用 ink-3 */}
              <span className={`w-6 shrink-0 text-right fs-14 tabular-nums ${weak}`}>
                {r.played}
              </span>
              <span className={`w-7 shrink-0 text-right fs-14 tabular-nums ${weak}`}>
                {r.goalConDiff && r.goalConDiff > 0 ? `+${r.goalConDiff}` : r.goalConDiff ?? 0}
              </span>
              <span className="w-6 shrink-0 text-right fs-14 font-semibold tabular-nums">
                {r.pts}
              </span>
              </span>
            </Link>
          );
        })}

        {leagueId ? (
          <div className="flex justify-end border-t border-line-soft">
            {/* 整块文字区就是命中区（≥44 高），不用伪元素外扩，免得盖住上一行 */}
            <Link
              href={`/leagues/${leagueId}/table`}
              className="fm-focus-inset flex min-h-row-dense items-center px-3 fs-14 font-semibold text-brand-text hover:underline"
            >
              完整积分榜 →
            </Link>
          </div>
        ) : null}
      </div>
    </div>
  );
}
