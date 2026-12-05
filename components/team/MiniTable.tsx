import Link from "next/link";
import type { TableBlock, TableRow, TeamPayloadData } from "./types";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { Tile } from "./b/Tile";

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
 * 概览里的迷你积分榜（B 控制台：TBL 面板）：本队前后各 2 名，共 5 行，高亮本队。
 * 结构照原型 .tile-h + .mini（表头 5 列 / 行 5 格网格）：# · 球队 · 场 · 净 · 分。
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
    <Tile src="TBL" title={leagueName || "联赛积分榜"} meta={`${rows.length} 队`}>
      <div className="tmb-mini-head" aria-hidden>
        <span>#</span>
        <span>球队</span>
        <span className="n">场</span>
        <span className="n">净</span>
        <span className="n">分</span>
      </div>

      <ul className="tmb-mini">
        {nearby.map((r) => {
          const me = r.id === teamId;
          return (
            <li key={r.id}>
              <Link
                href={`/teams/${r.id}/overview`}
                className={"tmb-mini-row" + (me ? " is-me" : "")}
                data-me={me ? "" : undefined}
                aria-current={me ? "true" : undefined}
                data-zoom-inner
              >
                <span className="rk">{r.idx}</span>
                <span className="tm" data-srow-pop="">
                  {zhTeam(r.name)}
                </span>
                <span className="n">{r.played}</span>
                <span className="n">
                  {r.goalConDiff && r.goalConDiff > 0 ? `+${r.goalConDiff}` : r.goalConDiff ?? 0}
                </span>
                <span className="n">{r.pts}</span>
              </Link>
            </li>
          );
        })}
      </ul>

      {leagueId ? (
        <Link className="tmb-more" href={`/leagues/${leagueId}/table`}>
          完整积分榜 →
        </Link>
      ) : null}
    </Tile>
  );
}
