/**
 * 球场底图（105×68，横向，进攻向右）。
 *
 * 与 `components/player/PitchPanel.tsx` 里的 `PitchBase` 同一套坐标常量，
 * 但刻意各留一份：那边是射门散点图的内部实现，改它会牵动散点逻辑；
 * 这边是阵容搭建器的交互球场，需要低饱和绿茵 + 白色草坪线的独立皮肤。
 *
 * 颜色来自 `lineup.css` 里 `.lb-pitch` 声明的局部变量（浅/深色两套），
 * 由 LineupBuilder 把 `lb-pitch` 加在球场外层，SVG 通过继承拿到这些变量。
 */
export const PITCH_W = 105;
export const PITCH_H = 68;

const PEN_W = 16.5;
const PEN_H = 40.3;
const GA_W = 5.5;
const GA_H = 18.3;
const GOAL_H = 7.32;

const PEN_Y = (PITCH_H - PEN_H) / 2;
const GA_Y = (PITCH_H - GA_H) / 2;
const GOAL_Y = (PITCH_H - GOAL_H) / 2;

/** 点球弧与禁区线的交点：sqrt(9.15² - (PEN_W - 11)²) ≈ 7.31 */
const ARC_DY = 7.31;

/** 静态球场底图：草皮渐变 + 极低对比条纹 + 白色场地线。 */
export function PitchBase() {
  const stripeW = PITCH_W / 12;
  return (
    <>
      <defs>
        <linearGradient id="lb-grass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--lb-grass-1)" />
          <stop offset="100%" stopColor="var(--lb-grass-2)" />
        </linearGradient>
      </defs>

      <rect width={PITCH_W} height={PITCH_H} fill="url(#lb-grass)" />

      {/* 草坪条纹：只让大色块不呆板，不抢线 */}
      <g>
        {Array.from({ length: 12 }, (_, i) => (
          <rect
            key={i}
            x={i * stripeW}
            y={0}
            width={stripeW}
            height={PITCH_H}
            fill={i % 2 === 0 ? "var(--lb-stripe)" : "transparent"}
          />
        ))}
      </g>

      {/* 白色场地线：边线 / 中线 / 中圈 / 禁区 / 球门区 / 点球弧 / 角球弧 / 球门 */}
      <g fill="none" stroke="var(--lb-grass-line)" strokeWidth={0.32} strokeLinecap="round">
        <rect x={0.16} y={0.16} width={PITCH_W - 0.32} height={PITCH_H - 0.32} />
        <line x1={PITCH_W / 2} y1={0} x2={PITCH_W / 2} y2={PITCH_H} />
        <circle cx={PITCH_W / 2} cy={PITCH_H / 2} r={9.15} />

        <rect x={0} y={PEN_Y} width={PEN_W} height={PEN_H} />
        <rect x={0} y={GA_Y} width={GA_W} height={GA_H} />
        <rect x={PITCH_W - PEN_W} y={PEN_Y} width={PEN_W} height={PEN_H} />
        <rect x={PITCH_W - GA_W} y={GA_Y} width={GA_W} height={GA_H} />

        {/* 点球弧：只画禁区外的那一段 */}
        <path d={`M ${PEN_W} ${PITCH_H / 2 - ARC_DY} A 9.15 9.15 0 0 1 ${PEN_W} ${PITCH_H / 2 + ARC_DY}`} />
        <path
          d={`M ${PITCH_W - PEN_W} ${PITCH_H / 2 - ARC_DY} A 9.15 9.15 0 0 0 ${PITCH_W - PEN_W} ${PITCH_H / 2 + ARC_DY}`}
        />

        {/* 角球弧：圆心在四个角点，弧线朝场内 */}
        <path d="M 0 1 A 1 1 0 0 0 1 0" />
        <path d="M 104 0 A 1 1 0 0 0 105 1" />
        <path d="M 0 67 A 1 1 0 0 1 1 68" />
        <path d="M 105 67 A 1 1 0 0 0 104 68" />

        {/* 球门：简化画在边线内侧 */}
        <rect x={0} y={GOAL_Y} width={1.2} height={GOAL_H} fill="rgba(255, 255, 255, 0.16)" />
        <rect
          x={PITCH_W - 1.2}
          y={GOAL_Y}
          width={1.2}
          height={GOAL_H}
          fill="rgba(255, 255, 255, 0.16)"
        />
      </g>

      {/* 中点与两个点球点 */}
      <g fill="var(--lb-grass-line)">
        <circle cx={PITCH_W / 2} cy={PITCH_H / 2} r={0.45} />
        <circle cx={11} cy={PITCH_H / 2} r={0.4} />
        <circle cx={PITCH_W - 11} cy={PITCH_H / 2} r={0.4} />
      </g>
    </>
  );
}
