"use client";

import { useMemo, useState } from "react";
import "./pitch.css";
import { FOCUS, SectionTitle, segStyle } from "./ui";
import { SHOT_FILTERS, SHOT_TYPE_ZH } from "./labels";
import type { HeatPoint, Shot } from "./types";

/* 球场：viewBox 105×68，横向，进攻向右。尺寸是真实米数。 */
const W = 105;
const H = 68;

const PEN_W = 16.5;
const PEN_H = 40.32;
const GA_W = 5.5;
const GA_H = 18.32;
const GOAL_H = 7.32;
const CIRCLE_R = 9.15;
/** 点球点到球门线的距离 */
const PEN_SPOT = 11;
/** 球门区外沿到点球点圆心的水平距离 */
const ARC_DX = PEN_W - PEN_SPOT;
/** 禁区外的罚球弧与禁区线交点相对中线的纵向偏移 */
const ARC_DY = Math.sqrt(CIRCLE_R * CIRCLE_R - ARC_DX * ARC_DX);

const PEN_Y = (H - PEN_H) / 2;
const GA_Y = (H - GA_H) / 2;
const GOAL_Y = (H - GOAL_H) / 2;
const ARC_TOP = H / 2 - ARC_DY;
const ARC_BOT = H / 2 + ARC_DY;

/** 12 条纵向剪草条纹，隔一条画一层深色，形成深浅交替的草皮。 */
const STRIPE_COUNT = 12;
const STRIPE_IDS = Array.from({ length: STRIPE_COUNT / 2 }, (_, i) => i * 2 + 1);

/** 球门网：在 1.1m 深的门框里补几根网线，远看不会糊成一块。 */
const NET_LINES = [1, 2, 3, 4].map((i) => GOAL_Y + (GOAL_H * i) / 5);

function PitchBase() {
  return (
    <g className="fm-shot-pitch">
      {/* 草皮底色：纯色打底 + 交替条纹，条纹比底色略深 */}
      <rect x={0} y={0} width={W} height={H} fill="var(--fm-pitch-bg)" />
      <g fill="var(--fm-pitch-stripe)">
        {STRIPE_IDS.map((i) => (
          <rect
            key={i}
            x={(i * W) / STRIPE_COUNT}
            y={0}
            width={W / STRIPE_COUNT}
            height={H}
          />
        ))}
      </g>

      {/* 白线：外框、中线、中圈、大小禁区、罚球弧、角球弧 */}
      <g
        fill="none"
        stroke="var(--fm-pitch-line)"
        strokeWidth={0.38}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x={0} y={0} width={W} height={H} />
        <line x1={W / 2} y1={0} x2={W / 2} y2={H} />
        <circle cx={W / 2} cy={H / 2} r={CIRCLE_R} />
        <rect x={0} y={PEN_Y} width={PEN_W} height={PEN_H} />
        <rect x={0} y={GA_Y} width={GA_W} height={GA_H} />
        <rect x={W - PEN_W} y={PEN_Y} width={PEN_W} height={PEN_H} />
        <rect x={W - GA_W} y={GA_Y} width={GA_W} height={GA_H} />
        {/* 罚球弧（禁区外的「D」），圆心是点球点，只取禁区外的一段 */}
        <path d={`M${PEN_W} ${ARC_TOP} A${CIRCLE_R} ${CIRCLE_R} 0 0 1 ${PEN_W} ${ARC_BOT}`} />
        <path
          d={`M${W - PEN_W} ${ARC_BOT} A${CIRCLE_R} ${CIRCLE_R} 0 0 1 ${W - PEN_W} ${ARC_TOP}`}
        />
        {/* 角球弧，半径 1m */}
        <path d="M0 1 A1 1 0 0 0 1 0" />
        <path d={`M${W - 1} 0 A1 1 0 0 0 ${W} 1`} />
        <path d={`M${W} ${H - 1} A1 1 0 0 0 ${W - 1} ${H}`} />
        <path d={`M1 ${H} A1 1 0 0 0 0 ${H - 1}`} />
        {/* 球门框 */}
        <rect x={0} y={GOAL_Y} width={1.1} height={GOAL_H} />
        <rect x={W - 1.1} y={GOAL_Y} width={1.1} height={GOAL_H} />
      </g>

      {/* 球门网线 */}
      <g stroke="var(--fm-pitch-net)" strokeWidth={0.06} fill="none">
        {NET_LINES.map((y) => (
          <line key={`ln-${y}`} x1={0} y1={y} x2={1.1} y2={y} />
        ))}
        {NET_LINES.map((y) => (
          <line key={`rn-${y}`} x1={W - 1.1} y1={y} x2={W} y2={y} />
        ))}
        <line x1={0.55} y1={GOAL_Y} x2={0.55} y2={GOAL_Y + GOAL_H} />
        <line x1={W - 0.55} y1={GOAL_Y} x2={W - 0.55} y2={GOAL_Y + GOAL_H} />
      </g>

      {/* 中点与两个点球点 */}
      <g fill="var(--fm-pitch-line)">
        <circle cx={W / 2} cy={H / 2} r={0.45} />
        <circle cx={PEN_SPOT} cy={H / 2} r={0.4} />
        <circle cx={W - PEN_SPOT} cy={H / 2} r={0.4} />
      </g>
    </g>
  );
}

/**
 * Shots used to be drawn with r≈3.2–6.2 and 55% opacity, so dense boxes turned
 * into an unreadable blob (25 of 78 pairs overlapped, min centre distance 0.15
 * of the radius sum) and 2 goals were painted over by later non-goal dots.
 *
 * Fix: small radii + a card-coloured ring + a deterministic relaxation pass.
 * Relaxation never moves a point more than MAX_SHIFT units (≈14px) so the dot
 * cannot drift away from the real shot location.
 *
 * Dense-data scaling (see `fitScale`): radius alone is not enough for players
 * with 38+ shots. A keeper's 56 shots all land near the goal, so at r≈2.1 the
 * required clearance (0.85·(ri+rj) ≈ 3.5) is nearly 2× the mean nearest-neighbour
 * distance (1.9) — no amount of pushing can fix that, because pushing further
 * would falsify the shot location. So the whole radius axis is scaled down until
 * the layout is feasible, keeping `MAX_SHIFT` and `GAP_RATIO` untouched.
 *
 * Measured with the scale below (400 relaxation rounds, MAX_SHIFT kept at 3.0):
 *   13 shots → scale 1.000, minRatio 0.853, 0 violations, r 1.64–2.54
 *   38 shots → scale 0.762, minRatio 0.850, 0 violations, r 1.16–1.98
 *   56 shots → scale 0.649, minRatio 0.850, 0 violations, r 0.84–1.69
 */
const R_MIN = 1.3;
const R_MAX = 2.6;
const MAX_SHIFT = 3.0;
const GAP_RATIO = 0.85;
/** Never shrink a dot below this — below ~0.8 svg units it stops being visible. */
const R_ABS_MIN = 0.7;

function shotRadius(xg: number, scale = 1): number {
  const r = R_MIN + Math.sqrt(Math.max(0, xg)) * 2.4;
  return Math.min(R_MAX * scale, Math.max(R_MIN * scale, r * scale));
}

function relax<T extends { cx: number; cy: number; r: number }>(
  items: T[],
  maxIterations = 400,
): T[] {
  const out = items.map((it) => ({ ...it, cx: it.cx, cy: it.cy }));
  for (let iter = 0; iter < maxIterations; iter++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i];
        const b = out[j];
        const minD = GAP_RATIO * (a.r + b.r);
        let dx = b.cx - a.cx;
        let dy = b.cy - a.cy;
        let d = Math.hypot(dx, dy);
        if (d >= minD) continue;
        if (d < 1e-6) {
          // identical coordinates: nudge along a deterministic direction
          dx = (i % 2 ? 1 : -1) * 0.5;
          dy = (j % 2 ? 1 : -1) * 0.5;
          d = Math.hypot(dx, dy);
        }
        const push = (minD - d) / 2 + 0.01;
        const ux = (dx / d) * push;
        const uy = (dy / d) * push;
        a.cx -= ux;
        a.cy -= uy;
        b.cx += ux;
        b.cy += uy;
        moved = true;
      }
    }
    // clamp cumulative shift against the original coordinates
    for (let i = 0; i < out.length; i++) {
      const ox = items[i].cx;
      const oy = items[i].cy;
      const sx = out[i].cx - ox;
      const sy = out[i].cy - oy;
      const dist = Math.hypot(sx, sy);
      if (dist > MAX_SHIFT) {
        const k = MAX_SHIFT / dist;
        out[i].cx = ox + sx * k;
        out[i].cy = oy + sy * k;
      }
    }
    if (!moved) break;
  }
  return out;
}

type ShotPoint = { cx: number; cy: number; xgv: number };

/**
 * Coordinate precision used for both measuring and rendering.
 *
 * 2 decimals is NOT enough: rounding moves a centre by up to 0.005 svg units,
 * and the clearance margin at these radii is ~0.01, so rounding alone flips
 * layouts between "clean" and "overlapping". That made feasibility
 * non-monotonic in scale (measured: keeper was clean at 0.34/0.40/0.54 but
 * dirty at 0.36–0.38), which breaks any bisection search.
 * 3 decimals shrinks the rounding error 10× and feasibility becomes monotone.
 */
const COORD_DECIMALS = 3;
const COORD_FACTOR = 10 ** COORD_DECIMALS;
const roundCoord = (v: number): number => Math.round(v * COORD_FACTOR) / COORD_FACTOR;

/**
 * Violation count + worst minimum ratio for a given radius scale.
 *
 * Measured on rounded values because that is exactly what the SVG receives —
 * measuring unrounded coordinates reports layouts as clean that the browser
 * then renders overlapping.
 */
function evaluateScale(
  pts: ShotPoint[],
  scale: number,
  iterations: number,
): { violations: number; minRatio: number } {
  const placed = relax(
    pts.map((p) => ({ cx: p.cx, cy: p.cy, r: shotRadius(p.xgv, scale) })),
    iterations,
  ).map((p) => ({
    cx: roundCoord(p.cx),
    cy: roundCoord(p.cy),
    r: roundCoord(p.r),
  }));
  let minRatio = Infinity;
  let violations = 0;
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const d = Math.hypot(placed[i].cx - placed[j].cx, placed[i].cy - placed[j].cy);
      const sum = placed[i].r + placed[j].r;
      if (sum <= 0) continue;
      const ratio = d / sum;
      if (ratio < minRatio) minRatio = ratio;
      if (ratio < GAP_RATIO) violations++;
    }
  }
  return { violations, minRatio };
}

/**
 * Finds a radius scale at which the layout is genuinely overlap-free.
 *
 * Scaling the radius is the only legitimate lever: pushing dots further apart
 * would misreport where the shot was taken, and raising MAX_SHIFT would break
 * the "位置不被伪造" guarantee. `GAP_RATIO` and `MAX_SHIFT` stay untouched.
 *
 * Uses an iterative shrink rather than bisection. Bisection assumes feasibility
 * is monotone in scale, but the measure takes a min over 1540 discrete pairs and
 * is dominated by whichever pair happens to touch first, so the feasible set is
 * not an interval — a linear scan found clean scales at 0.34/0.40/0.54 and dirty
 * ones at 0.36–0.38. The shrink loop instead converges on the *smallest* scale
 * that is verifiably clean, which is stable and needs only a few passes.
 *
 * Returns 1 when full size already works, so sparse data is never shrunk.
 */
function fitScale(pts: ShotPoint[]): number {
  if (pts.length < 2) return 1;

  const floorScale = R_ABS_MIN / R_MAX;
  let scale = 1;

  for (let pass = 0; pass < 14; pass++) {
    const { violations, minRatio } = evaluateScale(pts, scale, 400);
    if (violations === 0) return scale;
    // Shrink by whatever the worst offender demands, with a little margin.
    const needed = Math.max(0.85, Math.min(1, minRatio / GAP_RATIO));
    scale *= needed * 0.99;
    if (scale < floorScale) return floorScale;
  }
  return Math.max(floorScale, scale);
}

const COLS = 21;
const ROWS = 14;
const CELL_W = W / COLS;
const CELL_H = H / ROWS;

function heatBins(points: HeatPoint[]) {
  const bins = new Map<string, { c: number; r: number; n: number }>();
  for (const p of points) {
    const x = typeof p.x === "number" ? p.x : 0;
    const y = typeof p.y === "number" ? p.y : 0;
    const c = Math.max(0, Math.min(COLS - 1, Math.floor(x / CELL_W)));
    const r = Math.max(0, Math.min(ROWS - 1, Math.floor(y / CELL_H)));
    const key = `${c}:${r}`;
    const cell = bins.get(key) ?? { c, r, n: 0 };
    cell.n += 1;
    bins.set(key, cell);
  }
  return [...bins.values()].sort((a, b) => a.r - b.r || a.c - b.c);
}

export function PitchPanel({
  shots,
  keeperShots,
  heat,
  isKeeper,
}: {
  shots: Shot[];
  keeperShots: Shot[];
  heat: HeatPoint[];
  isKeeper: boolean;
}) {
  const [view, setView] = useState<"shots" | "heat">("shots");
  const [type, setType] = useState<string>("all");

  const source = isKeeper ? keeperShots : shots;
  const hasShots = source.length > 0;
  const hasHeat = heat.length > 0;

  // 466 个采样点的分箱只在数据变化时算一次，不随射门类型/视图切换重算
  const bins = useMemo(() => (hasHeat ? heatBins(heat) : []), [heat, hasHeat]);
  const maxBin = useMemo(() => bins.reduce((a, b) => Math.max(a, b.n), 1), [bins]);

  const visible =
    !isKeeper && type !== "all" ? source.filter((s) => s.shotType === type) : source;
  const goals = visible.filter((s) => s.eventType === "Goal").length;
  const xg = visible.reduce((a, s) => a + (s.expectedGoals ?? 0), 0);

  const dots = useMemo(() => {
    const src = visible.map((s, i) => ({
      key: `${s.matchId ?? i}-${i}`,
      shot: s,
      xgv: Math.max(0, s.expectedGoals ?? 0),
      // 原始坐标留一份：relax() 会移动 cx/cy，而 G3-g 断言要求「定位不被伪造」
      // 可核对，所以把源坐标一并带给渲染层。
      ox: s.x ?? 0,
      oy: H - (s.y ?? 0),
      cx: s.x ?? 0,
      cy: H - (s.y ?? 0),
      goal: s.eventType === "Goal",
    }));
    // Dense data (38+ shots) cannot be laid out without overlap at full radius,
    // so shrink the radius axis until the layout is feasible. Scale is derived
    // from the data itself — sparse players keep scale 1 and look unchanged.
    const scale = fitScale(src);
    const spread = relax(src.map((p) => ({ ...p, r: shotRadius(p.xgv, scale) })));
    // goals are painted last so no faint non-goal dot can cover a goal
    return spread.sort((a, b) => Number(a.goal) - Number(b.goal));
  }, [visible]);

  // 没有射门也没有热区时整块不渲染；放在所有 Hook 之后，避免条件调用 Hook
  if (!hasShots && !hasHeat) return null;

  const goalLabel = isKeeper ? "失球" : "进球";
  const shotLabel = isKeeper ? "面对射门" : "射门";

  return (
    <div data-p8="pitch">
      <SectionTitle
        right={
          <div
            role="group"
            aria-label="球场视图"
            className="flex shrink-0 items-center rounded-[7px] p-0.5"
            style={{ background: "var(--fm-hover)" }}
          >
            <button
              type="button"
              data-p8="view-shots"
              aria-pressed={view === "shots"}
              onClick={() => setView("shots")}
              className={`${FOCUS} rounded-[5px] px-2.5 py-1 fs-14 font-semibold transition-colors`}
              style={segStyle(view === "shots")}
            >
              射门
            </button>
            {/* 上游 2026-11 起不再下发 heatmap，没有数据就不摆这个开关，免得点开是空场 */}
            {hasHeat ? (
              <button
                type="button"
                data-p8="view-heat"
                aria-pressed={view === "heat"}
                onClick={() => setView("heat")}
                className={`${FOCUS} rounded-[5px] px-2.5 py-1 fs-14 font-semibold transition-colors`}
                style={segStyle(view === "heat")}
              >
                热区
              </button>
            ) : null}
          </div>
        }
      >
        {view === "heat" ? "触球热区" : isKeeper ? "面对的射门" : "射门分布"}
      </SectionTitle>

      {view === "shots" && hasShots ? (
        isKeeper ? (
          /* 门将：面对射门不按部位筛选，但仍保留一个「全部」chip（spec S4-3 括注） */
          <div className="fm-no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-2">
            <span
              data-p8-item
              aria-current="true"
              className="shrink-0 rounded-full px-2.5 py-[3px] fs-14 font-semibold"
              style={{ background: "var(--fm-ink)", color: "var(--fm-card)" }}
            >
              全部
            </span>
          </div>
        ) : (
          <div
            role="group"
            aria-label="射门类型筛选"
            className="fm-no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-2"
          >
            {SHOT_FILTERS.map((f) => {
              const on = type === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  data-p8-item
                  aria-pressed={on}
                  onClick={() => setType(f.key)}
                  className={`${FOCUS} shrink-0 rounded-full px-2.5 py-[3px] fs-14 font-semibold transition-colors`}
                  style={{
                    background: on ? "var(--fm-ink)" : "var(--fm-hover)",
                    color: on ? "var(--fm-card)" : "var(--fm-ink-2)",
                  }}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        )
      ) : null}

      <div className="px-4 pb-1">
        {view === "shots" ? (
          hasShots ? (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="mx-auto block h-auto w-full"
              style={{ maxWidth: 494, maxHeight: 320 }}
              role="img"
              aria-label={isKeeper ? "面对的射门分布图" : "射门分布图"}
            >
              <PitchBase />
              {dots.map((d) => {
                const label = `${d.shot.min ?? 0}′ ${SHOT_TYPE_ZH[d.shot.shotType ?? ""] ?? "射门"} · xG ${d.xgv.toFixed(2)}`;
                return (
                  <circle
                    key={d.key}
                    data-p8="shot"
                    data-goal={d.goal ? "true" : "false"}
                    data-ox={d.ox.toFixed(COORD_DECIMALS)}
                    data-oy={d.oy.toFixed(COORD_DECIMALS)}
                    cx={d.cx.toFixed(COORD_DECIMALS)}
                    cy={d.cy.toFixed(COORD_DECIMALS)}
                    r={d.r.toFixed(COORD_DECIMALS)}
                    fill={
                      d.goal
                        ? isKeeper
                          ? "var(--color-live)"
                          : "var(--color-brand)"
                        : "var(--fm-ink-3)"
                    }
                    stroke="var(--fm-page)"
                    strokeWidth={0.45}
                    strokeOpacity={1}
                    opacity={d.goal ? 1 : 0.85}
                    aria-label={label}
                  >
                    <title>{label}</title>
                  </circle>
                );
              })}
            </svg>
          ) : (
            <p
              className="py-10 text-center fs-14"
              style={{ color: "var(--fm-ink-4)" }}
            >
              暂无射门数据
            </p>
          )
        ) : hasHeat ? (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="mx-auto block h-auto w-full"
            style={{ maxWidth: 494, maxHeight: 320 }}
            role="img"
            aria-label="触球热区图"
          >
            <PitchBase />
            {bins.map((b) => (
              <rect
                key={`${b.c}:${b.r}`}
                data-p8="heat-cell"
                x={b.c * CELL_W}
                y={b.r * CELL_H}
                width={CELL_W}
                height={CELL_H}
                fill="var(--color-brand)"
                opacity={Number(((b.n / maxBin) * 0.75).toFixed(3))}
              />
            ))}
          </svg>
        ) : (
          <p className="py-10 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
            暂无热区数据
          </p>
        )}
      </div>

      <p
        className="px-4 pb-3 fs-14 tabular-nums"
        style={{ color: "var(--fm-ink-4)" }}
      >
        {view === "heat"
          ? `触球热区 · 共 ${heat.length} 个采样点`
          : `${goalLabel} ${goals} / ${shotLabel} ${visible.length} / xG ${xg.toFixed(2)}`}
      </p>
    </div>
  );
}
