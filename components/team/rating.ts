/**
 * 评分徽标的底色：≥8 / ≥7 / ≥6 / 其余 → --fm-rate-8/7/6/5，字色统一 --fm-rate-ink。
 * 不带 "use client"：服务端组件（TopRated）和客户端组件（SquadList）都能直接调用。
 */
export function ratingBg(rating: number): string {
  return rating >= 8
    ? "var(--fm-rate-8)"
    : rating >= 7
      ? "var(--fm-rate-7)"
      : rating >= 6
        ? "var(--fm-rate-6)"
        : "var(--fm-rate-5)";
}
