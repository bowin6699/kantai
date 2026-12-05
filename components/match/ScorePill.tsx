/**
 * 全站统一的比分组件。
 *
 * 背景：用户反馈「首页赛程是裸加粗数字、联赛页右侧赛程是白底圆角框」，
 * 两处样式不一致。这里收敛成一套：浅底 + 1px 发丝边框 + 4px 圆角 +
 * 等宽数字，16px/600（见 app/globals.css 的 `.score-pill`）。
 *
 * 为什么要单独一个组件：首页每行拆成两个 ScoreCell 会不可避免地和
 * 联赛页的「3-1」整块胶囊长得不一样；统一成单个胶囊后，两处完全一致。
 */
export function ScorePill({
  home,
  away,
  text,
  show,
  live,
  dim,
  flash,
  wide,
  className = "",
}: {
  home?: number | null;
  away?: number | null;
  /** 已格式化的比分（如上游给的 "3-1"），优先于 home/away */
  text?: string;
  /** 是否已有比分（未开赛显示 vs） */
  show: boolean;
  live?: boolean;
  /** 输球方整行变灰时，比分也跟着弱化 */
  dim?: boolean;
  flash?: boolean;
  wide?: boolean;
  className?: string;
}) {
  // 全站统一用带空格的中划线：首页曾出现「2 - 0」、联赛页「1-4」，用户 m14779 要求一致。
  const raw = text ?? `${home ?? 0}-${away ?? 0}`;
  const label = show ? raw.replace(/\s*[-–—]\s*/g, " - ") : "vs";
  // 读屏文案跟随可见比分（含上游给的 text）：「2 - 1」读成「2 比 1」。
  // 普通 span 上的 aria-label 读屏软件多半不读，所以改成「可见文字 aria-hidden + sr-only 文案」。
  const spoken = show ? label.replace(/ - /g, " 比 ") : "尚未开赛";
  return (
    <span
      className={`score-pill ${wide ? "score-pill--wide" : ""} ${flash ? "fm-flash" : ""} ${className}`}
      data-live={live ? "true" : "false"}
      data-dim={dim && show ? "true" : "false"}
      // 进行中的比分是会变的节点：只在这里挂 polite 播报，不挂整张列表
      aria-live={live ? "polite" : undefined}
      aria-atomic={live ? "true" : undefined}
    >
      <span aria-hidden="true">{label}</span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
}
