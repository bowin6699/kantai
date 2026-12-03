"use client";

import { BRAND } from "@/lib/brand";

/**
 * 「看台 / THE STAND」品牌标识（Round 31 / 31.1 / 32 品牌升级）。
 *
 * 图标素材：`public/images/brand-icon-v3.webp`（128×128，深红底＋白色毛体「看台」，Round 32.1 起）。
 *
 * Round 32：导航里的品牌文字块收敛成固定 58px 宽的紧凑矩形（图标右侧紧贴），
 * 两行都撑满同一列宽：
 * - 英文副标 THE STAND：9px / 700 / letter-spacing .10em / leading-none，
 *   行宽 58px，左侧「T」与右侧「D」的**字形边缘**即列容器的左右边界；
 * - 中文「看台」拆成「看」「台」两个 span，用 `justify-between` 撑满同一列宽，
 *   于是「看」左缘对齐副标 T、「台」右缘对齐副标 D；
 * - 字号/字重/字距全部用 Tailwind（不再依赖 globals.css 的 `.of-brand-name`
 *   / `.of-brand-sub`，那两条基础定义由主代理统一收口，两者叠加也不冲突）。
 *
 * 关于副标的 `wordSpacing`：Inter Bold 9px + .10em 时 "THE STAND" 的自然
 * advance 是 59.61px（字形 ink 到 D 右缘是 58.37px），比 58px 列宽多约 1px，
 * 直接放进 58px 会让 D 右缘比「台」右缘多出 1px。这里只把唯一的词间距收
 * 1.056px（4.2px → 3.14px），letter-spacing 仍是规格里的 .10em，D 的字形
 * 右缘正好落在 57.31px，与「台」右缘（58 - 0.69）重合（实测偏差 < 0.05px）。
 */
export function BrandMark({
  size = 28,
  rounded,
  className,
}: {
  size?: number;
  /** 圆角半径；默认按尺寸的 24% 取，接近 `rounded-lg`。 */
  rounded?: number;
  className?: string;
}) {
  const radius = rounded ?? Math.round(size * 0.24);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/images/brand-icon-v3.webp"
      width={size}
      height={size}
      alt=""
      aria-hidden
      className={className}
      style={{
        display: "block",
        flexShrink: 0,
        width: size,
        height: size,
        borderRadius: radius,
        objectFit: "cover",
      }}
    />
  );
}

export function BrandLockup() {
  /**
   * Round 32.1：导航栏只保留单枚品牌图标（去重更清爽），
   * 桌面 36×36、移动 32×32，与导航项垂直居中；文字标识仅保留在
   * 首页深蓝头卡、设置页品牌卡与页脚中，保证无障碍读屏可辨识。
   */
  return (
    <span
      className="of-brand flex shrink-0 items-center"
      aria-label={`${BRAND.zh} ${BRAND.en}`}
      title={BRAND.zh}
      role="img"
    >
      {/* 不用 BrandMark：它的内联 width/height 会压过 CSS 的 390 断点，
          这里只给 HTML 尺寸属性做布局占位，实际尺寸交给 .brand-lockup-icon。 */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/brand-icon-v3.webp"
        width={36}
        height={36}
        alt=""
        aria-hidden
        className="brand-lockup-icon"
      />
    </span>
  );
}
