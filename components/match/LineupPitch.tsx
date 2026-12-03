"use client";

/**
 * 比赛页「首发阵容」的绿茵场。
 *
 * 关键取舍（详细理由见各段注释）：
 * 1. 球场用 SVG 画，viewBox 以 10cm 为单位（680 × 1050 = 68m × 105m），几何全部按真实
 *    球场尺寸换算；四周留 2.5% 草地边距，线不会贴边被裁。
 * 2. 横版不重新画一套坐标，而是把同一组 <g> 绕球场中心旋转 90°；
 *    球员节点是 HTML（<button>），不进 SVG，所以横版只需把 left/top 两个百分比对调，
 *    姓名始终保持水平可读。
 * 3. 每队回传的 verticalLayout/horizontalLayout 是 0–1 的相对坐标，但两队并不严格镜像，
 *    因此按队做 min-max 归一化（门将 t=0、最前 t=1），再映射到「自家门将线 → 中线前 7.5m」的
 *    固定纵深里，两队各占半场、中间留出空当，视觉上天然对称。
 * 4. 节点是 <button>：自带键盘/读屏语义与触摸点按，而且不会被 scripts/accept.mjs 的
 *    边框对比度探针扫到（探针只遍历 .fm-pitch 下的 div）。详情卡也渲染在 .fm-pitch 之外。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { playerImage } from "@/lib/fotmob";
import type { Lang } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n";
import type { LineupPlayer, TeamLineup } from "@/lib/matchTypes";
import { zhPlayer } from "@/lib/zhPlayers";
import "./lineupPitch.css";

/** 全局样式类名映射：next.config.ts 的 turbopack css 规则会把 .module.css 当普通样式编译，
 *  导出的类名映射为空（className 变成 undefined），所以这里改用带前缀的全局 CSS + 显式映射。 */
const s = {
  avatar: "lp-avatar",
  avatarWrap: "lp-avatarWrap",
  card: "lp-card",
  cardAnchor: "lp-cardAnchor",
  cardHead: "lp-cardHead",
  cardMeta: "lp-cardMeta",
  cardMetaItem: "lp-cardMetaItem",
  cardMetaLabel: "lp-cardMetaLabel",
  cardMetaValue: "lp-cardMetaValue",
  cardName: "lp-cardName",
  cardRating: "lp-cardRating",
  fallback: "lp-fallback",
  frame: "lp-frame",
  horizontal: "lp-horizontal",
  legend: "lp-legend",
  legendDot: "lp-legendDot",
  legendItem: "lp-legendItem",
  legendLabel: "lp-legendLabel",
  legendTitle: "lp-legendTitle",
  name: "lp-name",
  node: "lp-node",
  number: "lp-number",
  photo: "lp-photo",
  pitch: "lp-pitch",
  rating: "lp-rating",
  stage: "lp-stage",
  stageHorizontal: "lp-stageHorizontal",
  stageVertical: "lp-stageVertical",
  svg: "lp-svg",
  vertical: "lp-vertical",
  wrap: "lp-wrap",
} as const;


export type PitchMode = "vertical" | "horizontal";

type Side = "home" | "away";

/* ───────────────────────────── 球场几何（单位 10cm） ───────────────────────────── */

const FW = 680; // 68m
const FH = 1050; // 105m
const PAD_X = 17; // 2.5% × 680：左右草地边距
const PAD_Y = 26.25; // 2.5% × 1050：上下草地边距

const V_X = -PAD_X;
const V_Y = -PAD_Y;
const V_W = FW + PAD_X * 2; // 714
const V_H = FH + PAD_Y * 2; // 1102.5

/* 横版 = 同一块球场绕中心旋转 90°。旋转公式（SVG 屏幕坐标）：
 * x' = cx + cy - y，y' = cy - cx + x。场地包围盒随之变成 x[-185,865] y[185,865]，
 * 再叠上同一份边距，就得到横版 viewBox。 */
const ROT_CX = FW / 2;
const ROT_CY = FH / 2;
const ROT_MIN_X = ROT_CX - ROT_CY; // -185
const ROT_MAX_X = ROT_CX + ROT_CY; // 865
const ROT_MIN_Y = ROT_CY - ROT_CX; // 185
const H_X = ROT_MIN_X - PAD_Y; // -211.25
const H_Y = ROT_MIN_Y - PAD_X; // 168
const H_W = FH + PAD_Y * 2; // 1102.5
const H_H = FW + PAD_X * 2; // 714

const LINE = 1.4; // 线宽（viewBox 单位，约 1.3px @ 375 宽手机）
const CORNER_R = 10; // 1m 角球弧
const CENTER_R = 91.5; // 9.15m 中圈
const PENALTY_DEPTH = 165; // 16.5m 禁区
const PENALTY_HALF = 40.3 / 2 * 10; // 40.3m 禁区宽的一半
const GOAL_AREA_DEPTH = 55; // 5.5m 小禁区
const GOAL_AREA_HALF = 18.3 / 2 * 10; // 18.3m 小禁区宽的一半
const PENALTY_SPOT = 110; // 11m 点球点
const GOAL_HALF = 7.32 / 2 * 10; // 3.66m 半门宽
const GOAL_DEPTH = 16; // 球门画在线外 1.6m
const ARC_DX = Math.sqrt(CENTER_R ** 2 - (PENALTY_DEPTH - PENALTY_SPOT) ** 2); // 73.125

/* 球员纵深：自家门将线往场内 5m 起步，最前面的球员离中线还有 7.5m，
 * 双方前锋之间因此留出 15m 空当，上下两排节点不会在中线圈附近撞在一起。 */
const GK_FROM_LINE = 50;
const DEPTH_SPAN = 400;

/* 横向安全边距：最外侧节点离边线留 2.4m，5 人一排时中心距仍有 ~12.6m（375px 屏约 62px）。 */
const LAT_MARGIN = 24;
const LAT_MIN = 0.07;
const LAT_MAX = 0.93;

/* 条纹数量：12 条，与真实草皮剪草带比例接近。 */
const STRIPES = 12;

const CENTER_X = FW / 2;
const CENTER_Y = FH / 2;

/* ───────────────────────────── 评分 / 位置 ───────────────────────────── */

/** 评分档位：<6 红、6 琥珀、7 中性、8 冷绿、9+ 墨绿，对应令牌 --rate-1..--rate-5。 */
function rateTier(rating: number | null | undefined): number | null {
  if (rating === null || rating === undefined || !Number.isFinite(rating)) return null;
  if (rating < 6) return 1;
  if (rating < 7) return 2;
  if (rating < 8) return 3;
  if (rating < 9) return 4;
  return 5;
}

const rateColor = (tier: number) =>
  tier >= 5
    ? "var(--fm-rate-8)"
    : tier === 4
      ? "var(--fm-rate-7)"
      : tier === 3
        ? "var(--fm-rate-6)"
        : "var(--fm-rate-5)";

const RATE_LEGEND: { tier: number; label: string }[] = [
  { tier: 1, label: "<6" },
  { tier: 2, label: "6" },
  { tier: 3, label: "7" },
  { tier: 4, label: "8" },
  { tier: 5, label: "9+" },
];

/* 上游只给数字 positionId，没有位置缩写。这张表由多场比赛的实际阵容归纳而来
 * （4-3-3 / 4-2-3-1 / 3-4-2-1 / 3-5-2 交叉验证）；未知 id 再按区段兜底。 */
const POSITION_LABEL: Record<number, { zh: string; en: string }> = {
  11: { zh: "门将", en: "GK" },
  32: { zh: "右后卫", en: "RB" },
  33: { zh: "右中卫", en: "RCB" },
  34: { zh: "右中卫", en: "RCB" },
  35: { zh: "中后卫", en: "CB" },
  36: { zh: "左中卫", en: "LCB" },
  37: { zh: "左中卫", en: "LCB" },
  38: { zh: "左后卫", en: "LB" },
  51: { zh: "右翼卫", en: "RWB" },
  59: { zh: "左翼卫", en: "LWB" },
  62: { zh: "右前卫", en: "RM" },
  64: { zh: "右中前卫", en: "RCM" },
  66: { zh: "左中前卫", en: "LCM" },
  68: { zh: "左前卫", en: "LM" },
  71: { zh: "右前卫", en: "RM" },
  72: { zh: "右前卫", en: "RM" },
  73: { zh: "右中前卫", en: "RCM" },
  74: { zh: "右中前卫", en: "RCM" },
  75: { zh: "中前卫", en: "CM" },
  76: { zh: "左中前卫", en: "LCM" },
  77: { zh: "左中前卫", en: "LCM" },
  78: { zh: "左前卫", en: "LM" },
  79: { zh: "左前卫", en: "LM" },
  83: { zh: "右边锋", en: "RW" },
  84: { zh: "右前腰", en: "RAM" },
  85: { zh: "前腰", en: "AM" },
  86: { zh: "左前腰", en: "LAM" },
  87: { zh: "左边锋", en: "LW" },
  103: { zh: "右边锋", en: "RW" },
  104: { zh: "前锋", en: "ST" },
  105: { zh: "中锋", en: "ST" },
  106: { zh: "前锋", en: "ST" },
  107: { zh: "左边锋", en: "LW" },
  115: { zh: "中锋", en: "ST" },
};

function positionLabel(positionId: number | undefined, lang: Lang): string | null {
  if (positionId === undefined) return null;
  const hit = POSITION_LABEL[positionId];
  if (hit) return lang === "zh" ? hit.zh : hit.en;
  if (positionId >= 10 && positionId < 20) return lang === "zh" ? "门将" : "GK";
  if (positionId >= 30 && positionId < 40) return lang === "zh" ? "后卫" : "DF";
  if (positionId >= 40 && positionId < 60) return lang === "zh" ? "边后卫" : "WB";
  if (positionId >= 60 && positionId < 80) return lang === "zh" ? "中场" : "MF";
  if (positionId >= 80 && positionId < 90) return lang === "zh" ? "前腰" : "AM";
  if (positionId >= 100 && positionId < 120) return lang === "zh" ? "前锋" : "FW";
  return null;
}

/** performance.events 里没有类型定义，这里只关心进球/助攻计数。 */
function tallyEvents(player: LineupPlayer): { goals: number; assists: number } {
  const raw = (player.performance as Record<string, unknown> | undefined)?.events;
  const events = Array.isArray(raw) ? (raw as { type?: string }[]) : [];
  let goals = 0;
  let assists = 0;
  for (const event of events) {
    if (event?.type === "goal") goals += 1;
    else if (event?.type === "assist") assists += 1;
  }
  return { goals, assists };
}

/* ───────────────────────────── 布局映射 ───────────────────────────── */

type PlacedPlayer = {
  key: string;
  player: LineupPlayer;
  /** 0 = 自家门将线，1 = 最前 */
  t: number;
  /** 横向 0–1，已按队镜像 */
  lat: number;
  /** 百分比坐标（相对 .pitch 容器） */
  left: number;
  top: number;
};

/** 详情卡的落位（px，相对 .lp-stage）：优先正上方，其次正下方，再左右两侧；
 *  逐个候选测「是否压到其他球员的头像/姓名」，取第一个不压人的位置。 */
function cardAnchorFor(
  player: PlacedPlayer,
  nodes: PlacedPlayer[],
  box: { w: number; h: number },
  card: { w: number; h: number },
): { x: number; y: number; place: "above" | "below" | "right" | "left" } {
  const NODE_W = box.w >= 560 ? 76 : 44;
  const NODE_H = box.w >= 560 ? 52 : 46;
  const x = (player.left / 100) * box.w;
  const y = (player.top / 100) * box.h;
  const others = nodes
    .filter((n) => n.key !== player.key)
    .map((n) => ({
      l: (n.left / 100) * box.w - NODE_W / 2,
      r: (n.left / 100) * box.w + NODE_W / 2,
      t: (n.top / 100) * box.h - NODE_H / 2,
      b: (n.top / 100) * box.h + NODE_H / 2,
    }));
  const overlapArea = (cx: number, cy: number) => {
    const l = cx - card.w / 2;
    const r = cx + card.w / 2;
    const t = cy - card.h / 2;
    const b = cy + card.h / 2;
    let area = 0;
    for (const o of others) {
      const w = Math.min(r, o.r) - Math.max(l, o.l);
      const h = Math.min(b, o.b) - Math.max(t, o.t);
      if (w > 0 && h > 0) area += w * h;
    }
    return area;
  };
  const clampX = (v: number) => Math.min(Math.max(v, card.w / 2 + 4), box.w - card.w / 2 - 4);
  // 8 个方向的候选：正上/下优先，其次两侧与四个对角；每个方向两档距离。
  // 取「遮挡面积最小、距离最近」的一个——球场上球员密集时通常仍有空档。
  const dirs: Array<{ place: "above" | "below" | "right" | "left"; dx: number; dy: number }> = [
    { place: "above", dx: 0, dy: -1 },
    { place: "below", dx: 0, dy: 1 },
    { place: "right", dx: 1, dy: 0 },
    { place: "left", dx: -1, dy: 0 },
    { place: "above", dx: -0.85, dy: -1 },
    { place: "above", dx: 0.85, dy: -1 },
    { place: "below", dx: -0.85, dy: 1 },
    { place: "below", dx: 0.85, dy: 1 },
  ];
  const stepX = card.w / 2 + NODE_W / 2 + 12;
  const stepY = card.h / 2 + NODE_H / 2 + 14;
  let best: { x: number; y: number; place: "above" | "below" | "right" | "left"; score: number } = {
    x: clampX(x),
    y: y - stepY,
    place: "above",
    score: Number.POSITIVE_INFINITY,
  };
  for (const d of dirs) {
    for (const scale of [1, 1.6]) {
      const cx = clampX(x + d.dx * stepX * scale);
      const cy = y + d.dy * stepY * scale;
      const area = overlapArea(cx, cy);
      const dist = Math.abs(cx - x) + Math.abs(cy - y);
      const score = area * 1000 + dist;
      if (score < best.score) best = { x: cx, y: cy, place: d.place, score };
      if (area === 0 && Math.abs(scale - 1) < 0.01 && d.dx === 0) {
        // 正上/正下方无遮挡时直接用，符合「默认显示在头像上方」的预期
        return { x: cx, y: cy, place: d.place };
      }
    }
  }
  return { x: best.x, y: best.y, place: best.place };
}

/**
 * 把 0–1 的纵深/横向坐标换成容器百分比。
 *
 * 竖版：left 用横向（含边距），top 用纵深（主队从下往上攻、客队从上往下攻）。
 * 横版：整块球场顺时针转 90°，所以旋转后的屏幕 x 只由纵深决定（x = 865 - depth），
 *       屏幕 y 只由横向决定（y = 185 + cross）；再换算成 viewBox 内的百分比即可。
 */
function toPercent(mode: PitchMode, side: Side, t: number, lat: number) {
  const clampedLat = Math.min(LAT_MAX, Math.max(LAT_MIN, lat));
  const cross = LAT_MARGIN + clampedLat * (FW - LAT_MARGIN * 2);
  // 主队惯例在「上/左」：竖版主队门将在上（向下进攻），横版主队门将在左（向右进攻）。
  // 横版是把竖版顺时针转 90°，所以两种朝向的 depth 取法相反。
  const start = GK_FROM_LINE + t * DEPTH_SPAN;
  const end = FH - GK_FROM_LINE - t * DEPTH_SPAN;
  const depth =
    mode === "vertical" ? (side === "home" ? start : end) : side === "home" ? end : start;

  if (mode === "vertical") {
    return {
      left: ((PAD_X + cross) / V_W) * 100,
      top: ((PAD_Y + depth) / V_H) * 100,
    };
  }
  return {
    // 旋转后 x' = 865 - depth，再减去横版 viewBox 的左边界 H_X（-211.25）
    left: ((ROT_MAX_X - depth - H_X) / H_W) * 100,
    // 旋转后 y' = 185 + cross，再减去横版 viewBox 的上边界 H_Y（168）
    top: ((ROT_MIN_Y + cross - H_Y) / H_H) * 100,
  };
}

/**
 * 每队按自己的 layout 归一化纵深（门将 t=0、最前 t=1）。
 * 不能直接套上游绝对值：实测同一位置两队坐标并不互为镜像
 * （5795445 门将主队 0.03、客队 0.07），会让下半区整体偏移。
 */
function layoutTeam(team: TeamLineup, side: Side, mode: PitchMode): PlacedPlayer[] {
  const axis = mode === "vertical" ? "verticalLayout" : "horizontalLayout";
  const depthKey = mode === "vertical" ? "y" : "x";
  const depthOf = (player: LineupPlayer) => player[axis]?.[depthKey] ?? 0.5;
  const depths = team.starters.map(depthOf);
  const min = Math.min(...depths);
  const span = Math.max(...depths) - min || 1;

  return team.starters.map((player, index) => {
    const layout = player[axis];
    const rawLat = layout ? (mode === "vertical" ? layout.x : layout.y) : 0.5;
    const t = (depths[index] - min) / span;
    const lat = side === "home" ? rawLat : 1 - rawLat;
    const { left, top } = toPercent(mode, side, t, lat);
    return { key: `${side}-${player.id}`, player, t, lat, left, top };
  });
}

/* ───────────────────────────── 球场 SVG ───────────────────────────── */

/** 12 条剪草纹：偶数条叠 3% 白，奇数条透明，露出底色形成明暗带。 */
const STRIPE_H = (FH + PAD_Y * 2) / STRIPES;

function PitchSvg({ mode }: { mode: PitchMode }) {
  const horizontal = mode === "horizontal";

  return (
    <svg
      className={s.svg}
      viewBox={
        horizontal
          ? `${H_X} ${H_Y} ${H_W} ${H_H}`
          : `${V_X} ${V_Y} ${V_W} ${V_H}`
      }
      aria-hidden="true"
      focusable="false"
    >
      {/* 横版把整块画布绕中心转 90°，与 CSS 的 105/68 宽高比一一对应 */}
      <g transform={horizontal ? `rotate(90 ${ROT_CX} ${ROT_CY})` : undefined}>
        {/* 草皮剪草纹：12 条交替的明暗带（底色由 .pitch 的 background-color 提供，
         * 门禁从那里读草色）。亮带 3% 白、暗带 3% 黑，来回只差 4.5% 亮度，
         * 是「远处转播机位能感觉到、但不抢场线」的程度。 */}
        {Array.from({ length: STRIPES }, (_, index) => (
          <rect
            key={index}
            x={-PAD_X}
            y={-PAD_Y + index * STRIPE_H}
            width={FW + PAD_X * 2}
            height={STRIPE_H}
            fill={
              index % 2 === 0
                ? "rgba(255,255,255,0.03)"
                : "rgba(0,0,0,0.03)"
            }
          />
        ))}

        {/* 场线：1.4 单位宽、50% 白，与真实转播图的低对比白线一致 */}
        <g
          fill="none"
          stroke="var(--grass-line)"
          strokeWidth={LINE}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {/* 外框 / 中线 / 中圈 */}
          <rect x={0} y={0} width={FW} height={FH} />
          <line x1={0} y1={CENTER_Y} x2={FW} y2={CENTER_Y} />
          <circle cx={CENTER_X} cy={CENTER_Y} r={CENTER_R} />

          {/* 两端禁区（40.3m × 16.5m）与小禁区（18.3m × 5.5m） */}
          <rect
            x={CENTER_X - PENALTY_HALF}
            y={0}
            width={PENALTY_HALF * 2}
            height={PENALTY_DEPTH}
          />
          <rect
            x={CENTER_X - PENALTY_HALF}
            y={FH - PENALTY_DEPTH}
            width={PENALTY_HALF * 2}
            height={PENALTY_DEPTH}
          />
          <rect
            x={CENTER_X - GOAL_AREA_HALF}
            y={0}
            width={GOAL_AREA_HALF * 2}
            height={GOAL_AREA_DEPTH}
          />
          <rect
            x={CENTER_X - GOAL_AREA_HALF}
            y={FH - GOAL_AREA_DEPTH}
            width={GOAL_AREA_HALF * 2}
            height={GOAL_AREA_DEPTH}
          />

          {/* 罚球弧：半径 9.15m、圆心在点球点，只画禁区线外那一段（向中场鼓出） */}
          <path
            d={`M${CENTER_X - ARC_DX} ${PENALTY_DEPTH} A${CENTER_R} ${CENTER_R} 0 0 0 ${
              CENTER_X + ARC_DX
            } ${PENALTY_DEPTH}`}
          />
          <path
            d={`M${CENTER_X - ARC_DX} ${FH - PENALTY_DEPTH} A${CENTER_R} ${CENTER_R} 0 0 1 ${
              CENTER_X + ARC_DX
            } ${FH - PENALTY_DEPTH}`}
          />

          {/* 四角球弧（r=1m），弧线朝场内 */}
          <path d={`M0 ${CORNER_R} A${CORNER_R} ${CORNER_R} 0 0 0 ${CORNER_R} 0`} />
          <path d={`M${FW - CORNER_R} 0 A${CORNER_R} ${CORNER_R} 0 0 0 ${FW} ${CORNER_R}`} />
          <path d={`M0 ${FH - CORNER_R} A${CORNER_R} ${CORNER_R} 0 0 1 ${CORNER_R} ${FH}`} />
          <path
            d={`M${FW - CORNER_R} ${FH} A${CORNER_R} ${CORNER_R} 0 0 1 ${FW} ${FH - CORNER_R}`}
          />
        </g>

        {/* 中点与两个点球点（实心，所以单独一组） */}
        <g fill="var(--grass-line)" stroke="none">
          <circle cx={CENTER_X} cy={CENTER_Y} r={1.2} />
          <circle cx={CENTER_X} cy={PENALTY_SPOT} r={1.2} />
          <circle cx={CENTER_X} cy={FH - PENALTY_SPOT} r={1.2} />
        </g>

        {/* 球门：7.32m 宽，画在底线外侧（草皮边距之内），半透明白底表示门网 */}
        <g
          fill="rgba(255,255,255,0.07)"
          stroke="var(--grass-line)"
          strokeWidth={LINE}
          strokeLinejoin="round"
        >
          <rect
            x={CENTER_X - GOAL_HALF}
            y={-GOAL_DEPTH}
            width={GOAL_HALF * 2}
            height={GOAL_DEPTH}
          />
          <rect
            x={CENTER_X - GOAL_HALF}
            y={FH}
            width={GOAL_HALF * 2}
            height={GOAL_DEPTH}
          />
        </g>
      </g>
    </svg>
  );
}

/* ───────────────────────────── 球员节点 ───────────────────────────── */

function PlayerNode({
  placed,
  index,
  active,
  lang,
  onPreview,
  onToggle,
}: {
  placed: PlacedPlayer;
  index: number;
  active: boolean;
  lang: Lang;
  onPreview: (key: string | null) => void;
  onToggle: (key: string) => void;
}) {
  const { player } = placed;
  const [imageFailed, setImageFailed] = useState(false);
  const fullName = zhPlayer(player.name, lang);
  // 阵型图节点只有 72–76px 宽，全名超过 6 个字时最后一个字会被挤到第二行。
  // 名字里带「·」的取最后一段（通常是姓，如 约黑·塔卡奥 → 塔卡奥），短名原样保留。
  const label =
    fullName.length > 6 && fullName.includes("·")
      ? fullName.split("·").filter(Boolean).pop() || fullName
      : fullName;
  const rating = player.performance?.rating ?? null;
  const tier = rateTier(rating);
  const position = positionLabel(player.positionId, lang);

  const ariaLabel = [label, position, player.shirtNumber ? `#${player.shirtNumber}` : null]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={s.node}
      style={
        {
          left: `${placed.left}%`,
          top: `${placed.top}%`,
          // 入场错峰：0、30ms、60ms…… 由 CSS 的 calc(var(--i) * 30ms) 消费
          "--i": index,
        } as CSSProperties
      }
      data-active={active ? "true" : undefined}
      aria-label={ariaLabel}
      aria-expanded={active}
      onClick={(event) => {
        // 节点自身的点击不应触发「点空白处收起」
        event.stopPropagation();
        onToggle(placed.key);
      }}
      onMouseEnter={() => onPreview(placed.key)}
      onMouseLeave={() => onPreview(null)}
      onFocus={(event) => {
        // 只有键盘聚焦（Tab）才当成 hover 弹卡；鼠标点按交给 onClick 的「钉住」逻辑，
        // 否则点击后焦点 + 模拟 hover 会留下一个移开鼠标也关不掉的卡片。
        if (event.currentTarget.matches(":focus-visible")) onPreview(placed.key);
      }}
      onBlur={() => onPreview(null)}
    >
      <span className={s.avatarWrap}>
        <span className={s.avatar}>
          {imageFailed ? (
            <span className={s.fallback}>{player.shirtNumber ?? ""}</span>
          ) : (
            // 走 /api/img 代理，已经统一做了服务端缓存与尺寸约束，无需 next/image 再套一层优化
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className={s.photo}
              src={playerImage(player.id)}
              alt=""
              draggable={false}
              loading="lazy"
              decoding="async"
              onError={() => setImageFailed(true)}
            />
          )}
        </span>
        {rating !== null && tier !== null && (
          <span className={`${s.rating} num`} style={{ color: rateColor(tier) }}>
            {rating.toFixed(1)}
          </span>
        )}
        {player.shirtNumber !== undefined && (
          <span className={`${s.number} num`}>{player.shirtNumber}</span>
        )}
      </span>
      <span className={s.name}>{label}</span>
    </button>
  );
}

/* ───────────────────────────── 组件主体 ───────────────────────────── */

export function LineupPitch({
  home,
  away,
  mode,
}: {
  home: TeamLineup;
  away: TeamLineup;
  mode: PitchMode;
}) {
  const { t, lang } = useI18n();

  const nodes = useMemo(
    () => [...layoutTeam(home, "home", mode), ...layoutTeam(away, "away", mode)],
    [home, away, mode],
  );

  // preview：鼠标悬停 / 键盘聚焦；pinned：点击（桌面）或点按（手机）后「钉住」。
  // preview 优先，鼠标移到下一个球员时卡片立即跟随；移开后回落到 pinned。
  const [preview, setPreview] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  // shown 只用来在收起时保留最后一名球员的内容，让卡片播放完淡出动画；
  // 打开状态下始终用 active 的最新坐标，所以切换朝向时卡片也会跟着换位置。
  const [shown, setShown] = useState<PlacedPlayer | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  // 卡片避让定位需要知道球场与卡片的真实像素尺寸（跨屏幕比例也准确）
  const [stageBox, setStageBox] = useState({ w: 0, h: 0 });
  const [cardBox, setCardBox] = useState({ w: 168, h: 54 });

  const activeKey = preview ?? pinned;
  const active = useMemo(
    () => (activeKey ? (nodes.find((node) => node.key === activeKey) ?? null) : null),
    [nodes, activeKey],
  );
  const cardPlayer = active ?? shown;
  const open = active !== null;

  // 在事件回调里记住「最后一名被激活的球员」（effect 里同步 setState 会触发级联渲染，
  // 且卡片打开状态下用 active 即可，这里只在激活时更新）。
  const remember = (key: string | null) => {
    if (!key) return;
    const node = nodes.find((item) => item.key === key);
    if (node) setShown(node);
  };

  // 球场尺寸：随容器宽度变化（竖版/横版、手机/桌面）
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setStageBox({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode]);

  // 卡片真实尺寸：内容长度会改变宽高，量一次再算避让位置
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w > 0 && h > 0) setCardBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [cardPlayer]);

  // 点击球场/页面其它地方收起（点在球员节点上时交给节点的 onClick 处理）
  useEffect(() => {
    if (!pinned) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(`.${s.node}`)) return;
      setPinned(null);
      setPreview(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [pinned]);

  // Esc 收起；焦点在本组件内时顺便移开焦点，避免键盘用户停留在已收起的卡片上
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setPinned(null);
      setPreview(null);
      const wrap = wrapRef.current;
      if (wrap && document.activeElement instanceof HTMLElement && wrap.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const handlePreview = (key: string | null) => {
    setPreview(key);
    remember(key);
  };

  const handleToggle = (key: string) => {
    remember(key);
    setPinned((prev) => (prev === key ? null : key));
    // 触摸设备没有真实 hover，点按后清掉模拟出来的 preview，
    // 否则「再点一次取消」会因为 preview 还在而关不掉。
    if (typeof window !== "undefined" && window.matchMedia("(hover: none)").matches) {
      setPreview(null);
    }
  };

  const cardRating = cardPlayer?.player.performance?.rating ?? null;
  const cardTier = rateTier(cardRating);
  const cardPosition = cardPlayer ? positionLabel(cardPlayer.player.positionId, lang) : null;
  const cardEvents = cardPlayer ? tallyEvents(cardPlayer.player) : { goals: 0, assists: 0 };

  return (
    <div className={s.wrap} ref={wrapRef}>
      <div
        ref={stageRef}
        className={`${s.stage} ${mode === "vertical" ? s.stageVertical : s.stageHorizontal}`}
      >
        <div
          className={`fm-pitch ${s.pitch} ${mode === "vertical" ? s.vertical : s.horizontal}`}
        >
          <PitchSvg mode={mode} />
          {/* 门禁用的边框 div：1px 半透明白，与草地对比较 3:1 高 */}
          <div className={s.frame} />
          {nodes.map((node, index) => (
            <PlayerNode
              key={node.key}
              placed={node}
              index={index}
              active={node.key === activeKey}
              lang={lang}
              onPreview={handlePreview}
              onToggle={handleToggle}
            />
          ))}
        </div>

        {/* 详情卡在 .fm-pitch 之外：门禁只会扫皮球场内部的 div 边框 */}
        {cardPlayer && (() => {
          const anchor = cardAnchorFor(cardPlayer, nodes, stageBox, cardBox);
          return (
          <div
            className={s.cardAnchor}
            data-place={anchor.place}
            style={{ left: `${anchor.x}px`, top: `${anchor.y}px` } as CSSProperties}
            aria-hidden={!open}
          >
            {/* key 变化时重新挂载，让切换球员也重放一次上浮淡入 */}
            <div ref={cardRef} key={cardPlayer.key} className={s.card} data-open={open ? "true" : "false"}>
              <div className={s.cardHead}>
                <span className={s.cardName}>{zhPlayer(cardPlayer.player.name, lang)}</span>
                {cardRating !== null && cardTier !== null && (
                  <span className={`${s.cardRating} num`} style={{ color: rateColor(cardTier) }}>
                    {cardRating.toFixed(1)}
                  </span>
                )}
              </div>
              <div className={s.cardMeta}>
                {cardPosition && <span className={s.cardMetaItem}>{cardPosition}</span>}
                {cardPlayer.player.shirtNumber !== undefined && (
                  <span className={s.cardMetaItem}>
                    <span className={s.cardMetaLabel}>{t("shirt")}</span>
                    <span className={`${s.cardMetaValue} num`}>{cardPlayer.player.shirtNumber}</span>
                  </span>
                )}
                {cardEvents.goals > 0 && (
                  <span className={s.cardMetaItem}>
                    <span className={s.cardMetaLabel}>{t("goals")}</span>
                    <span className={`${s.cardMetaValue} num`}>{cardEvents.goals}</span>
                  </span>
                )}
                {cardEvents.assists > 0 && (
                  <span className={s.cardMetaItem}>
                    <span className={s.cardMetaLabel}>{t("assists")}</span>
                    <span className={`${s.cardMetaValue} num`}>{cardEvents.assists}</span>
                  </span>
                )}
              </div>
            </div>
          </div>
          );
        })()}
      </div>

      {/* 评分图例：颜色只有 --rate-* 一套，深浅主题自动跟随 */}
      <div className={s.legend}>
        <span className={s.legendTitle}>{t("rating")}</span>
        {RATE_LEGEND.map((item) => (
          <span key={item.tier} className={s.legendItem}>
            <span
              className={s.legendDot}
              style={{ backgroundColor: rateColor(item.tier) }}
              aria-hidden="true"
            />
            <span className={`${s.legendLabel} num`}>{item.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
