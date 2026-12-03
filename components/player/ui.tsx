import { Children, type ReactNode } from "react";

/**
 * 键盘焦点样式（全站没有 `:focus-visible` 规则，新增交互元素自己带上）。
 * 只用 CSS 变量，不引入新颜色。
 */
export const FOCUS =
  "outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-brand)]";

/** 模块标题行（11.5px / 粗体 / 弱色），右侧可挂一个控件 */
export function SectionTitle({
  children,
  right,
}: {
  children: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-4 pb-1 pt-3">
      <div className="min-w-0 fs-14 font-semibold" style={{ color: "var(--fm-ink-4)" }}>
        {children}
      </div>
      {right}
    </div>
  );
}

/** 竖直堆叠若干模块，用 1px 细线分隔（null 自动丢弃） */
export function Stack({ children }: { children: ReactNode }) {
  const items = Children.toArray(children);
  return (
    <>
      {items.map((child, i) => (
        <div key={i} style={i > 0 ? { borderTop: "1px solid var(--fm-line)" } : undefined}>
          {child}
        </div>
      ))}
    </>
  );
}

/**
 * 分段控件（总计/每 90 分钟、射门/热区、俱乐部/国家队）的按钮外观。
 * 选中态用卡片色 + 1px 细线：`--fm-card` 与 `--fm-hover` 在暗色下只差一点，
 * 只靠底色区分会看不见。
 */
export const segStyle = (on: boolean) => ({
  background: on ? "var(--fm-card)" : "transparent",
  color: on ? "var(--fm-ink)" : "var(--fm-ink-3)",
  border: `1px solid ${on ? "var(--fm-line)" : "transparent"}`,
});
