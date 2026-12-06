import type { ReactNode } from "react";

/** 边角页统一外壳：外层 fm-page 统一左右留白（16/20/24），卡片宽度上限不变 */
export function PageShell({
  children,
  wide = false,
  rail,
  maxWidth,
}: {
  children: ReactNode;
  /** 新闻流这类需要多列的页面用宽壳，其余边角页保持窄阅读宽度 */
  wide?: boolean;
  /** ≥1280 时右侧的上下文栏（B 控制台三栏的第三栏） */
  rail?: ReactNode;
  /** 需要比 wide 更宽的内容页（如 FAQ 双列）用像素上限覆盖 */
  maxWidth?: number;
}) {
  return (
    <div className="b2-edge-wrap">
      <div
        className={`b2-edge mx-auto ${wide ? "b2-edge-wide" : "b2-edge-narrow"} ${
          rail ? "b2-rail-page" : ""
        }`}
        style={maxWidth ? { maxWidth } : undefined}
      >
        {children}
        {rail}
      </div>
    </div>
  );
}

export function PageHead({
  title,
  sub,
  aside,
  kicker = "SECTION",
}: {
  title: string;
  sub?: ReactNode;
  aside?: ReactNode;
  kicker?: string;
}) {
  return (
    <div className="b2-ph">
      <div className="b2-ph-main">
        <div className="b2-ph-kicker">
          <b>{kicker}</b>
          <span aria-hidden>·</span>
          <i>看台 THE STAND</i>
        </div>
        <h1>{title}</h1>
        {sub ? <p className="b2-ph-sub">{sub}</p> : null}
        {aside ? <div className="mt-2 flex flex-wrap items-center gap-2">{aside}</div> : null}
      </div>
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="b2-sec-label">{children}</div>;
}

/** 上游数据缺失时的说明块 —— 只陈述事实，不编造字段 */
export function Notice({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="b2-notice">
      <p className="b2-notice-t">{title}</p>
      {children ? <div className="b2-notice-b">{children}</div> : null}
    </div>
  );
}

export function Code({ children }: { children: ReactNode }) {
  return (
    <code
      className="mx-1 rounded-sm px-1 py-px fs-14"
      style={{
        background: "var(--fm-card)",
        border: "1px solid var(--fm-line)",
        color: "var(--fm-ink-2)",
      }}
    >
      {children}
    </code>
  );
}

export function FootNote({ children }: { children: ReactNode }) {
  return (
    <p className="px-4 py-5 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
      {children}
    </p>
  );
}
