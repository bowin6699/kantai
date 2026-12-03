"use client";

import { useMemo } from "react";
import type { Shot } from "@/lib/matchTypes";
import { useI18n } from "@/lib/i18n";

/**
 * Cumulative xG timeline — two lines, home and away, plus goal markers.
 * Built from the same shotmap payload the pitch uses, so it never disagrees
 * with the shot map above it.
 */
export function XGTimeline({
  shots,
  homeId,
  homeName,
  awayName,
  xg,
}: {
  shots: Shot[];
  homeId: number;
  homeName: string;
  awayName: string;
  /**
   * 权威 xG（取自本场「数据」页同一个 stats 字段）。
   * 射门图逐脚求和会和官方值有 0.03 左右的误差（上游按不同口径聚合），
   * 这里把累计曲线等比例缩放到权威值，标题数字直接显示权威值，两页不再打架。
   */
  xg?: { home?: number; away?: number } | null;
}) {
  const { lang } = useI18n();

  const geom = useMemo(() => {
    const withXg = shots
      .filter((s) => typeof s.expectedGoals === "number")
      .sort((a, b) => (a.min ?? 0) - (b.min ?? 0));
    if (withXg.length < 3) return null;

    const maxMin = Math.max(...withXg.map((s) => s.min || 1), 90);
    let h = 0;
    let a = 0;
    const home: { m: number; v: number }[] = [{ m: 0, v: 0 }];
    const away: { m: number; v: number }[] = [{ m: 0, v: 0 }];
    const goals: { m: number; side: "h" | "a"; player: string; xg: number; v: number }[] = [];

    for (const s of withXg) {
      const isHome = s.teamId === homeId;
      if (isHome) h += s.expectedGoals ?? 0;
      else a += s.expectedGoals ?? 0;
      (isHome ? home : away).push({ m: s.min ?? 0, v: Number((isHome ? h : a).toFixed(3)) });
      if (s.eventType === "Goal")
        goals.push({
          m: s.min ?? 0,
          side: isHome ? "h" : "a",
          player: s.playerName,
          xg: s.expectedGoals ?? 0,
          // 进球时刻的累计 xG（用于把标记点画在曲线上，而不是都堆在终点）
          v: isHome ? h : a,
        });
    }

    // 缩放到权威 xG（若有），保持曲线形状不变
    const targetH = typeof xg?.home === "number" && xg.home >= 0 ? xg.home : h;
    const targetA = typeof xg?.away === "number" && xg.away >= 0 ? xg.away : a;
    const scaleH = h > 0 ? targetH / h : 1;
    const scaleA = a > 0 ? targetA / a : 1;
    for (const p of home) p.v = Number((p.v * scaleH).toFixed(3));
    for (const p of away) p.v = Number((p.v * scaleA).toFixed(3));
    for (const g of goals) g.v = Number((g.v * (g.side === "h" ? scaleH : scaleA)).toFixed(3));

    const maxV = Math.max(targetH, targetA, 0.5) * 1.12;
    const W = 100;
    const H = 100;
    const px = (m: number) => (m / maxMin) * W;
    const py = (v: number) => H - (v / maxV) * (H - 6) - 2;

    const toPath = (pts: { m: number; v: number }[]) =>
      pts
        .map((p, i) => `${i === 0 ? "M" : "L"} ${px(p.m).toFixed(2)} ${py(p.v).toFixed(2)}`)
        .join(" ");

    return {
      homePath: toPath(home),
      awayPath: toPath(away),
      goals,
      maxMin,
      maxV,
      homeXg: targetH,
      awayXg: targetA,
      px,
      py,
      H,
    };
  }, [shots, homeId, xg?.home, xg?.away]);

  if (!geom) return null;

  const ticks = [15, 30, 45, 60, 75, 90].filter((m) => m <= geom.maxMin);

  return (
    <div className="border-t px-3 py-3" style={{ borderColor: "var(--fm-line)" }}>
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
          {lang === "zh" ? "预期进球走势" : "xG timeline"}
        </span>
        <span className="flex items-center gap-2.5 fs-14 font-semibold">
          <span className="flex items-center gap-1" style={{ color: "var(--blue)" }}>
            <i className="inline-block h-[2px] w-3.5 rounded-full" style={{ background: "var(--blue)" }} />
            {geom.homeXg.toFixed(2)}
          </span>
          <span className="flex items-center gap-1" style={{ color: "var(--garnet)" }}>
            <i className="inline-block h-[2px] w-3.5 rounded-full" style={{ background: "var(--garnet)" }} />
            {geom.awayXg.toFixed(2)}
          </span>
        </span>
      </div>

      <div className="relative" style={{ height: 104 }}>
        <svg
          viewBox={`0 0 100 ${geom.H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
        >
          {ticks.map((m) => (
            <line
              key={m}
              x1={(m / geom.maxMin) * 100}
              y1="0"
              x2={(m / geom.maxMin) * 100}
              y2={geom.H}
              stroke="rgba(0,0,0,.07)"
              strokeWidth="0.4"
            />
          ))}
          {[0.25, 0.5, 0.75].map((r) => (
            <line
              key={r}
              x1="0"
              y1={geom.H * r}
              x2="100"
              y2={geom.H * r}
              stroke="rgba(0,0,0,.06)"
              strokeWidth="0.4"
            />
          ))}

          <path
            d={geom.homePath}
            fill="none"
            stroke="var(--blue)"
            strokeWidth="1.6"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
          <path
            d={geom.awayPath}
            fill="none"
            stroke="var(--garnet)"
            strokeWidth="1.6"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        </svg>

        {/* goal markers */}
        {geom.goals.map((g, i) => (
          <span
            key={i}
            title={`${g.player} ${g.m}' · xG ${g.xg.toFixed(2)}`}
            className="absolute h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              left: `${(g.m / geom.maxMin) * 100}%`,
              top: `${(geom.py(g.v) / geom.H) * 100}%`,
              background: g.side === "h" ? "var(--blue)" : "var(--garnet)",
              boxShadow: "0 0 0 1.5px var(--fm-card)",
            }}
          />
        ))}
      </div>

      <div className="relative mt-1 h-4 fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
        {ticks.map((m) => (
          <span
            key={m}
            className="absolute top-0 -translate-x-1/2 whitespace-nowrap"
            style={{ left: `${(m / geom.maxMin) * 100}%` }}
          >
            {m}&apos;
          </span>
        ))}
      </div>
      <div className="mt-1 flex justify-between px-1 fs-14" style={{ color: "var(--fm-ink-4)" }}>
        <span>{homeName}</span>
        <span>{awayName}</span>
      </div>
    </div>
  );
}
