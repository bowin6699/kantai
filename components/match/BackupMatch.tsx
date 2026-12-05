import Link from "next/link";
import { zhTeam } from "@/lib/zhNames";
import { espnMatchSummary } from "@/lib/sources/espn";

/**
 * 备用比赛页：fotmob 的 matchDetails 挂掉时，用 ESPN 的 summary 兜底。
 * 只保证「是谁打谁、几比几、在哪踢、什么时候」，其余 tab 一律不给假数据。
 */
export async function BackupMatch({ espnEventId }: { espnEventId: string }) {
  const s = await espnMatchSummary(espnEventId);

  return (
    <div className="mx-auto w-full max-w-[760px] px-gutter py-6">
      <div
        className="rounded-lg border p-5"
        style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
      >
        <div
          className="mb-4 inline-flex items-center gap-2 rounded-full px-3 py-1 fs-14"
          style={{ background: "var(--fm-surface-2)", color: "var(--fm-ink-3)" }}
        >
          备用数据源 · ESPN
        </div>

        {s ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <div className="flex-1 text-right fs-16 font-semibold">
                {zhTeam(s.home.name)}
              </div>
              <div className="shrink-0 fs-20 font-semibold tabular-nums">
                {s.scoreStr ?? "vs"}
              </div>
              <div className="flex-1 fs-16 font-semibold">{zhTeam(s.away.name)}</div>
            </div>
            {s.venue ? (
              <div
                className="mt-4 text-center fs-14"
                style={{ color: "var(--fm-ink-3)" }}
              >
                {s.venue}
              </div>
            ) : null}
          </>
        ) : (
          <p className="fs-14" style={{ color: "var(--fm-ink-3)" }}>
            这场比赛暂时取不到数据，稍后再试。
          </p>
        )}

        <p
          className="mt-5 text-center fs-14"
          style={{ color: "var(--fm-ink-4)" }}
        >
          主数据源暂时不可用，本页只显示比分与场地。阵容、数据、事件请在数据源恢复后查看。
        </p>

        <div className="mt-4 text-center">
          <Link
            href="/"
            className="inline-flex min-h-hit items-center rounded-sm px-2 fs-14 underline underline-offset-2"
            style={{ color: "var(--link)" }}
          >
            返回赛程
          </Link>
        </div>
      </div>
    </div>
  );
}
