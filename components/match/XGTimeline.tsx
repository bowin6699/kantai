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
  // 先取出两个数字再进 useMemo：依赖写 xg?.home 时 React Compiler 推断出的是整个 xg，会跳过优化
  const xgHome = xg?.home;
  const xgAway = xg?.away;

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
    const targetH = typeof xgHome === "number" && xgHome >= 0 ? xgHome : h;
    const targetA = typeof xgAway === "number" && xgAway >= 0 ? xgAway : a;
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
  }, [shots, homeId, xgHome, xgAway]);

  if (!geom) return null;

  const ticks = [15, 30, 45, 60, 75, 90].filter((m) => m <= geom.maxMin);
  const zh = lang === "zh";
  const title = zh ? "预期进球走势" : "xG timeline";
  // 图表整体是一张图（role="img"），读屏读这句摘要：双方 xG + 进球时间（HIG M5）
  const goalsText = geom.goals.map((g) => `${g.player ?? ""} ${g.m}'`.trim()).join(zh ? "、" : ", ");
  const summary = zh
    ? `${title}：${homeName} ${geom.homeXg.toFixed(2)}，${awayName} ${geom.awayXg.toFixed(2)}${goalsText ? `；进球：${goalsText}` : ""}`
    : `${title}: ${homeName} ${geom.homeXg.toFixed(2)}, ${awayName} ${geom.awayXg.toFixed(2)}${goalsText ? `; goals: ${goalsText}` : ""}`;

  return (
    <div className="mcb-chart">
      {/* B 图表头：标题 + 双方 xG（色条 + 队名 + 数字，不只靠颜色区分主客） */}
      <div className="mcb-chart-hd">
        <span>{title} · XG</span>
        <span className="val h">
          <i aria-hidden />
          <span className="truncate">{homeName}</span>
          <b>{geom.homeXg.toFixed(2)}</b>
        </span>
        <span className="val a">
          <b>{geom.awayXg.toFixed(2)}</b>
          <span className="truncate">{awayName}</span>
          <i aria-hidden />
        </span>
      </div>

      <div className="mcb-chart-bd">
        <div className="relative h-26" role="img" aria-label={summary}>
        <svg
          viewBox={`0 0 100 ${geom.H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          {/* 网格 / 零线改走 B 令牌（--b-line / --b-line-2），深浅主题一致 */}
          {ticks.map((m) => (
            <line
              key={m}
              x1={(m / geom.maxMin) * 100}
              y1="0"
              x2={(m / geom.maxMin) * 100}
              y2={geom.H}
              stroke="var(--b-line)"
              strokeWidth="0.6"
            />
          ))}
          {[0.25, 0.5, 0.75].map((r) => (
            <line
              key={r}
              x1="0"
              y1={geom.H * r}
              x2="100"
              y2={geom.H * r}
              stroke="var(--b-line)"
              strokeWidth="0.6"
            />
          ))}
          <line
            x1="0"
            y1={geom.py(0)}
            x2="100"
            y2={geom.py(0)}
            stroke="var(--b-line-2)"
            strokeWidth="0.8"
          />

          <path
            d={geom.homePath}
            fill="none"
            stroke="var(--b-accent-fill)"
            strokeWidth="1.6"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
          <path
            d={geom.awayPath}
            fill="none"
            stroke="var(--b-live)"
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
            className="mcb-goal-dot"
            style={{
              left: `${(g.m / geom.maxMin) * 100}%`,
              top: `${(geom.py(g.v) / geom.H) * 100}%`,
              background: g.side === "h" ? "var(--b-accent-fill)" : "var(--b-live)",
            }}
          />
        ))}
      </div>

        {/* 刻度文字：最右一个改右对齐，避免 90' 一半伸出卡片；队名已并入上方图例 */}
        <div aria-hidden className="mcb-chart-x">
          {ticks.map((m) => {
            const pct = (m / geom.maxMin) * 100;
            return (
              <span
                key={m}
                className={`mcb-chart-t${pct > 94 ? " end" : ""}`}
                style={{ left: `${pct}%` }}
              >
                {m}&apos;
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
