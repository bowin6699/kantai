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
    <div className="px-3 pb-1 pt-0.5">
      <div
        className="overflow-hidden rounded-[8px] border"
        style={{ borderColor: "var(--fm-line)" }}
      >
        <div
          className="flex items-baseline justify-between border-b px-2.5 py-[5px]"
          style={{ borderColor: "var(--fm-line-soft)", background: "var(--fm-hover)" }}
        >
          <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink-3)" }}>
            {leagueName || "联赛积分榜"}
          </span>
          <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
            {rows.length} 队
          </span>
        </div>

        <div className="flex items-center gap-2 px-2.5 pb-1 pt-1.5">
          <span className="w-[14px] shrink-0 fs-14" style={{ color: "var(--fm-ink-4)" }}>
            #
          </span>
          <span className="min-w-0 flex-1 fs-14" style={{ color: "var(--fm-ink-4)" }}>
            球队
          </span>
          <span className="w-[22px] shrink-0 text-right fs-14" style={{ color: "var(--fm-ink-4)" }}>
            场
          </span>
          <span className="w-[26px] shrink-0 text-right fs-14" style={{ color: "var(--fm-ink-4)" }}>
            净
          </span>
          <span className="w-[22px] shrink-0 text-right fs-14" style={{ color: "var(--fm-ink-4)" }}>
            分
          </span>
        </div>

        {nearby.map((r) => {
          const me = r.id === teamId;
          return (
            <Link
              key={r.id}
              href={`/teams/${r.id}/overview`}
              data-me={me ? "" : undefined}
              className="hv-srow flex h-[30px] items-center gap-2 border-t px-2.5"
              style={{
                borderColor: "var(--fm-line-soft)",
                background: me ? "var(--fm-hover)" : undefined,
                borderLeft: me ? "2px solid var(--color-brand)" : "2px solid transparent",
              }}
            >
              <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
              <span
                className="w-[14px] shrink-0 fs-14 font-semibold tabular-nums"
                style={{ color: me ? "var(--color-brand)" : "var(--fm-ink-4)" }}
              >
                {r.idx}
              </span>
              <span
                data-srow-pop=""
                className="min-w-0 flex-1 truncate fs-14"
                style={{ fontWeight: me ? 800 : 600 }}
              >
                {zhTeam(r.name)}
              </span>
              <span className="w-[22px] shrink-0 text-right fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
                {r.played}
              </span>
              <span className="w-[26px] shrink-0 text-right fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
                {r.goalConDiff && r.goalConDiff > 0 ? `+${r.goalConDiff}` : r.goalConDiff ?? 0}
              </span>
              <span className="w-[22px] shrink-0 text-right fs-14 font-semibold tabular-nums">
                {r.pts}
              </span>
              </span>
            </Link>
          );
        })}

        {leagueId ? (
          <div
            className="border-t px-2.5 py-1.5 text-right"
            style={{ borderColor: "var(--fm-line-soft)" }}
          >
            <Link
              href={`/leagues/${leagueId}/table`}
              className="fs-14 font-semibold"
              style={{ color: "var(--color-brand)" }}
            >
              完整积分榜 →
            </Link>
          </div>
        ) : null}
      </div>
    </div>
  );
}
