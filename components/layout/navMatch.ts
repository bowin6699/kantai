/**
 * 主导航（TopNav / BottomNav）选中规则。
 *
 * 详情页归入所属栏目：比赛详情 → 比赛，联赛详情 → 联赛，文章 → 新闻。
 * 球队、球员、教练等页面的归属是信息架构问题，未定之前不高亮任何一项。
 */
const SECTION_PREFIXES: Record<string, string[]> = {
  "/": ["/match/"],
  "/news": ["/article"],
  "/all-leagues": ["/leagues/"],
};

function matches(path: string, prefix: string): boolean {
  if (prefix.endsWith("/")) return path.startsWith(prefix);
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function isNavActive(path: string | null, href: string): boolean {
  if (!path) return false;
  const own = href === "/" ? path === "/" : matches(path, href);
  return own || (SECTION_PREFIXES[href] ?? []).some((p) => matches(path, p));
}
