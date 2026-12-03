"use client";

import { useMemo } from "react";
import { useI18n } from "@/lib/i18n";

/**
 * Momentum / 攻势图 — 正面为控球方占优。
 * Upstream `content.momentum.main.data` carries {minute, value} in -100..100,
 * positive = home side pushing, negative = away side.
 */
export function MomentumChart({
  data,
  homeName,
  awayName,
}: {
  data: { minute: number; value: number }[];
  homeName: string;
  awayName: string;
}) {
  const { t } = useI18n();

  const geom = useMemo(() => {
    if (!data?.length) return null;
    const maxMinute = Math.max(...data.map((d) => d.minute), 1);
    const W = 100;
    const H = 100;
    const step = W / Math.max(maxMinute, 1);
    const pts = data.map((d) => ({
      x: d.minute * step,
      y: H / 2 - (Math.max(-100, Math.min(100, d.value)) / 100) * (H / 2 - 4),
    }));

    // smooth-ish polyline (catmull-rom → bezier)
    let path = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] ?? pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] ?? p2;
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = p2.y - (p3.y - p1.y) / 6;
      path += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
    }

    return { path, H, maxMinute, pts };
  }, [data]);

  if (!geom) return null;

  const ticks = [15, 30, 45, 60, 75, 90].filter((m) => m <= geom.maxMinute);

  return (
    <div className="border-t px-3 py-3" style={{ borderColor: "var(--fm-line)" }}>
      <div className="mb-1.5 flex items-center justify-between px-1">
        <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
          {t("momentum")}
        </span>
        <span
          className="hidden fs-14 sm:block"
          style={{ color: "var(--fm-ink-4)" }}
        >
          {homeName} vs {awayName}
        </span>
      </div>

      {/* 队名放在图上方一行：直接压在渐变上会看不清，手机上还会和标题行挤在一起 */}
      <div
        className="mb-1 flex items-center justify-between gap-2 px-1 fs-14 font-semibold"
        style={{ color: "var(--fm-ink-3)" }}
      >
        <span className="truncate">{homeName}</span>
        <span className="truncate text-right">{awayName}</span>
      </div>

      <div className="relative" style={{ height: 92 }}>
        <svg
          viewBox={`0 0 100 ${geom.H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
        >
          <defs>
            <linearGradient id="mom-home" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--fm-ink)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--fm-ink)" stopOpacity="0.03" />
            </linearGradient>
            <linearGradient id="mom-away" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="var(--fm-signal)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--fm-signal)" stopOpacity="0.03" />
            </linearGradient>
          </defs>

          <rect x="0" y="0" width="100" height={geom.H / 2} fill="url(#mom-home)" />
          <rect x="0" y={geom.H / 2} width="100" height={geom.H / 2} fill="url(#mom-away)" />

          {ticks.map((m) => (
            <line
              key={m}
              x1={(m / geom.maxMinute) * 100}
              y1="0"
              x2={(m / geom.maxMinute) * 100}
              y2={geom.H}
              stroke="var(--fm-line-soft)"
              strokeWidth="0.4"
            />
          ))}
          <line
            x1="0"
            y1={geom.H / 2}
            x2="100"
            y2={geom.H / 2}
            stroke="var(--fm-line)"
            strokeWidth="0.5"
          />
          <path
            d={geom.path}
            fill="none"
            stroke="var(--fm-ink)"
            strokeOpacity="0.62"
            strokeWidth="1.1"
            vectorEffect="non-scaling-stroke"
          />
          {/* 每个采样点都可悬停：透明竖带做命中区，悬停时淡色高亮 + 原生 tooltip 显示分钟与攻势值。
              viewBox 是 preserveAspectRatio="none"（横向铺满、纵向 92px），
              所以命中区用 rect 而不是 circle —— circle 会被拉成扁椭圆。 */}
          {geom.pts.map((p, i) => (
            <rect
              key={i}
              className="mom-dot"
              data-side={data[i].value > 0 ? "home" : data[i].value < 0 ? "away" : "even"}
              x={Math.max(0, p.x - 0.45)}
              y="0"
              width="0.9"
              height={geom.H}
              fill="transparent"
            >
              <title>{`${data[i].minute}' · ${
                data[i].value > 0 ? homeName : data[i].value < 0 ? awayName : "均衡"
              } ${Math.abs(data[i].value)}`}</title>
            </rect>
          ))}
        </svg>

      </div>

      <div className="mt-1 flex justify-between px-1 fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
        {ticks.map((m) => (
          <span key={m}>{m}&apos;</span>
        ))}
      </div>
    </div>
  );
}
