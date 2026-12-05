import type { ReactNode } from "react";

/** 边角页统一外壳：外层 fm-page 统一左右留白（16/20/24），卡片宽度上限不变 */
export function PageShell({
  children,
  wide = false,
}: {
  children: ReactNode;
  /** 新闻流这类需要多列的页面用宽壳，其余边角页保持 760 的阅读宽度 */
  wide?: boolean;
}) {
  return (
    <div className="fm-page md:mt-4">
      <div
        className={`fm-glass mx-auto ${wide ? "md:max-w-[1160px]" : "md:max-w-[760px]"}`}
      >
        {children}
      </div>
    </div>
  );
}

export function PageHead({
  title,
  sub,
  aside,
}: {
  title: string;
  sub?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div
      className="flex items-start justify-between gap-3 px-4 pb-3 pt-4 md:px-5"
      style={{ borderBottom: "1px solid var(--fm-line)" }}
    >
      <div className="min-w-0">
        <h1 className="t-h1 truncate">{title}</h1>
        {sub ? (
          <p className="t-meta mt-1" style={{ color: "var(--fm-ink-3)" }}>
            {sub}
          </p>
        ) : null}
      </div>
      {aside ? <div className="flex min-h-7 shrink-0 items-center">{aside}</div> : null}
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <div
      className="t-label border-b px-4 pb-2 pt-4 md:px-5"
      style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-3)" }}
    >
      {children}
    </div>
  );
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
    <div
      className="mx-4 my-3 rounded-sm border px-3 py-3"
      style={{ borderColor: "var(--fm-line)", background: "var(--fm-hover)" }}
    >
      <p className="fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
        {title}
      </p>
      {children ? (
        <div className="mt-1 fs-14" style={{ color: "var(--fm-ink-3)", lineHeight: "var(--lh-body)" }}>
          {children}
        </div>
      ) : null}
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
