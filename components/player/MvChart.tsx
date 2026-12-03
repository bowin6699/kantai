"use client";

import { useState } from "react";
import { FOCUS } from "./ui";
import { money, yearMonth, yearOf } from "./labels";
import type { MarketValue } from "./types";

const W = 320;
const H = 120;
const PAD = { l: 34, r: 6, t: 10, b: 18 };

type Pt = { date: string; value: number; t: number };

/** ISO date → epoch ms. Returns NaN when unparseable (defensive branch). */
function toTime(date: string): number {
  const d = new Date(date);
  const t = d.getTime();
  return Number.isFinite(t) ? t : NaN;
}

export function MvChart({ values }: { values: MarketValue[] }) {
  const pts: Pt[] = values
    .filter(
      (v): v is { date: string; value: number } =>
        typeof v.value === "number" && typeof v.date === "string",
    )
    .map((v) => ({ date: v.date, value: v.value, t: toTime(v.date) }));

  const [idx, setIdx] = useState(Math.max(0, pts.length - 1));
  const [hover, setHover] = useState(false);

  if (pts.length < 2) return null;

  const maxV = Math.max(...pts.map((p) => p.value));
  const peakIdx = pts.reduce((a, p, i) => (p.value > pts[a].value ? i : a), 0);

  /**
   * Horizontal axis is time-proportional: a 6-month gap and a 2-year gap must
   * not occupy the same width, otherwise early records get squashed (the peak
   * used to sit at 6.15% of the plot instead of its true 26.8%).
   * Falls back to index spacing only if the dates are unusable.
   */
  const inner = W - PAD.l - PAD.r;
  const t0 = pts[0].t;
  const tN = pts[pts.length - 1].t;
  const timeSpan = tN - t0;
  const useTime = Number.isFinite(timeSpan) && timeSpan > 0;
  const ratio = (i: number) =>
    useTime ? (pts[i].t - t0) / timeSpan : i / (pts.length - 1);
  const xs = (i: number) => PAD.l + ratio(i) * inner;
  const ys = (v: number) => H - PAD.b - (v / (maxV || 1)) * (H - PAD.t - PAD.b);

  const line = pts.map((p, i) => `${xs(i).toFixed(2)},${ys(p.value).toFixed(2)}`).join(" ");
  const base = H - PAD.b;
  const area = `M ${xs(0).toFixed(2)},${base} L ${pts
    .map((p, i) => `${xs(i).toFixed(2)},${ys(p.value).toFixed(2)}`)
    .join(" L ")} L ${xs(pts.length - 1).toFixed(2)},${base} Z`;

  const cur = pts[idx] ?? pts[pts.length - 1];
  const gridYs = [PAD.t, (PAD.t + base) / 2, base];

  return (
    <div data-p8="mv-chart" className="px-4 pb-3">
      <p className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-2)" }}>
        当前 {money(pts[pts.length - 1].value)} · 峰值 {money(maxV)}（{yearMonth(pts[peakIdx].date)}）·{" "}
        {pts.length} 次记录
      </p>

      {/* 键盘 / 屏幕阅读器拿不到悬停 tooltip，这里给一段常驻文本摘要 */}
      <p className="sr-only">
        身价共 {pts.length} 次记录，最新 {yearMonth(pts[pts.length - 1].date)}{" "}
        {money(pts[pts.length - 1].value)}，峰值 {yearMonth(pts[peakIdx].date)} {money(maxV)}。
        聚焦后可用左右方向键逐条查看。
      </p>

      <div className="relative mt-1.5">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className={`${FOCUS} block h-auto w-full`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={`身价变化曲线，${pts.length} 次记录，当前 ${money(pts[pts.length - 1].value)}`}
          tabIndex={0}
          onMouseLeave={() => {
            setHover(false);
            setIdx(pts.length - 1);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              const next = e.key === "ArrowLeft" ? idx - 1 : idx + 1;
              setIdx(Math.max(0, Math.min(pts.length - 1, next)));
              setHover(true);
            } else if (e.key === "Escape") {
              setHover(false);
              setIdx(pts.length - 1);
            }
          }}
        >
          {gridYs.map((y) => (
            <line
              key={y}
              x1={PAD.l}
              y1={y}
              x2={W - PAD.r}
              y2={y}
              stroke="var(--fm-line-soft)"
              strokeWidth={0.7}
            />
          ))}

          <path d={area} fill="var(--color-brand)" opacity={0.08} />

          <polyline
            points={line}
            fill="none"
            stroke="var(--color-brand)"
            strokeWidth={1.8}
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {hover ? (
            <line
              x1={xs(idx)}
              y1={PAD.t}
              x2={xs(idx)}
              y2={base}
              stroke="var(--fm-line)"
              strokeWidth={0.8}
            />
          ) : null}

          <circle
            data-p8-dot
            cx={xs(idx)}
            cy={ys(cur.value)}
            r={2.6}
            fill="var(--color-brand)"
          />

          <text x={2} y={PAD.t + 3} fontSize={10} fill="var(--fm-ink-4)">
            {money(maxV)}
          </text>
          <text x={2} y={base + 3} fontSize={10} fill="var(--fm-ink-4)">
            €0
          </text>
          <text x={PAD.l} y={H - 4} fontSize={10} fill="var(--fm-ink-4)">
            {yearOf(pts[0].date)}
          </text>
          <text
            x={W - PAD.r}
            y={H - 4}
            fontSize={10}
            fill="var(--fm-ink-4)"
            textAnchor="end"
          >
            {yearOf(pts[pts.length - 1].date)}
          </text>

          <rect
            x={PAD.l}
            y={PAD.t}
            width={W - PAD.l - PAD.r}
            height={base - PAD.t}
            fill="transparent"
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const rel = r.width > 0 ? (e.clientX - r.left) / r.width : 1;
              // pick the point whose *date* ratio is closest, not the one whose
              // index is closest — otherwise hovering a peak reports a wrong month
              let best = 0;
              let bestGap = Infinity;
              for (let i = 0; i < pts.length; i++) {
                const gap = Math.abs(ratio(i) - rel);
                if (gap < bestGap) {
                  bestGap = gap;
                  best = i;
                }
              }
              setIdx(best);
              setHover(true);
            }}
            onPointerLeave={() => setHover(false)}
          />
        </svg>

        {hover ? (
          <div
            className="pointer-events-none absolute -translate-x-1/2 rounded-[5px] border px-1.5 py-0.5 fs-14 tabular-nums"
            style={{
              left: `${Math.min(86, Math.max(14, (xs(idx) / W) * 100))}%`,
              top: 0,
              background: "var(--fm-card)",
              borderColor: "var(--fm-line)",
              color: "var(--fm-ink)",
            }}
          >
            {yearMonth(cur.date)} · {money(cur.value)}
          </div>
        ) : null}
      </div>
    </div>
  );
}
