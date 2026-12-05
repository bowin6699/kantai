import { Children, type ReactNode } from "react";

/**
 * 键盘焦点样式：全站已有统一的 `:focus-visible`（2px 主蓝 outline + 2px 偏移，跟随圆角，
 * 见 app/globals.css），这里不再单独覆盖。保留导出，调用处无需改动。
 * 贴着 overflow 容器边缘的行改用 `fm-focus-inset`。
 */
export const FOCUS = "";

/**
 * 板块标题条（方向 B「控制台」的 `.tile-h`）：
 * 左端一格等宽源码小标（`src`，如 KEY / LOG / MAP），中间标题，右端可挂控件。
 * 只改外观：标题里的文字、右侧控件的 DOM 与 data-* 全部原样。
 */
export function SectionTitle({
  children,
  right,
  src,
}: {
  children: ReactNode;
  right?: ReactNode;
  /** 源码小标（3 字母等宽大写）；不传则不占格 */
  src?: string;
}) {
  return (
    <div className="pcb-tileh">
      {src ? (
        <span className="pcb-src" aria-hidden>
          {src}
        </span>
      ) : null}
      <div className="pcb-tileh-t">{children}</div>
      {right ? <div className="pcb-tileh-r">{right}</div> : null}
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
/** 分段控件外框：hover 底 + 4px 内边距，总高 36（与 h-control 一致） */
export const SEG_GROUP = "pcb-seg-group flex shrink-0 items-center rounded-md bg-hover p-1";
/** 分段按钮：视觉 28 高；按钮左右相邻，fm-hit-y 只把命中区纵向扩到 44 */
export const SEG =
  "pcb-seg fm-hit-y h-7 shrink-0 rounded-sm px-3 fs-14 font-semibold transition-colors";

/**
 * 筛选 chip（赛事筛选、射门类型筛选）：视觉 32 高（h-chip），fm-hit 把命中区扩到 44。
 * 横向滚动容器会裁掉伪元素，容器要留 `py-2`（上下各 8px ≥ 扩展的 6px）。
 */
export const CHIP =
  "pcb-chip fm-hit inline-flex h-chip shrink-0 items-center rounded-full px-3 fs-14 font-semibold transition-colors";
export const CHIP_ON = "bg-ink text-[var(--fm-on-ink)]";
export const CHIP_OFF = "bg-hover text-ink-2 hover:bg-[var(--fm-press)]";

export const segStyle = (on: boolean) => ({
  background: on ? "var(--fm-card)" : "transparent",
  color: on ? "var(--fm-ink)" : "var(--fm-ink-3)",
  border: `1px solid ${on ? "var(--fm-line)" : "transparent"}`,
});
