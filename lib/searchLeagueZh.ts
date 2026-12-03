/**
 * 搜索页赛事名的局部兜底：`zhLeague` 没收录的赛事名在这里补一层翻译。
 *
 * 上游 suggest 会直接带出主词典尚未收录的新赛事名。实测 2026-11 的
 * 「Major League Soccer Sprint Season Eastern/Western Conference」（MLS 2027
 * 冲刺赛季东/西部）在 lib/zhNames.ts 里没有映射，中文界面会漏出整段英文。
 * 按任务约定不改编全站词典，只在搜索页加局部映射；拿不到更细的译名时回退到
 * 「美职联」这类更通用的中文名，绝不在中文界面展示整段英文赛事名。
 *
 * 只给 app/search/page.tsx 用，其他页面仍走 lib/zhNames.ts 的 zhLeague。
 */

import { zhLeague } from "./zhNames";

/** 局部精确映射：主词典未收录、但上游 suggest 实际会返回的赛事名。 */
const LEAGUE_ZH: Record<string, string> = {
  "Major League Soccer Sprint Season Eastern Conference": "美职联冲刺赛季东部联盟",
  "Major League Soccer Sprint Season Western Conference": "美职联冲刺赛季西部联盟",
};

/** MLS 前缀后面的尾词：拼出比「美职联」更细的中文名。 */
const MLS_TAIL_ZH: Record<string, string> = {
  "sprint season": "冲刺赛季",
  "eastern conference": "东部联盟",
  "western conference": "西部联盟",
  "sprint season eastern conference": "冲刺赛季东部联盟",
  "sprint season western conference": "冲刺赛季西部联盟",
};

/**
 * 搜索页联赛名：先走全站词典 `zhLeague`；只有返回原英文（= 没译出来）时才用
 * 本页的局部映射，避免与主词典的规则抢译已有的赛事。
 */
export function searchLeagueZh(
  name: string | undefined,
  lang: string,
  ccode?: string,
): string {
  if (!name || lang === "en") return name ?? "";
  const key = name.trim();
  const zh = zhLeague(key, lang, ccode);
  if (zh !== key) return zh;

  const exact = LEAGUE_ZH[key];
  if (exact) return exact;

  const mls = key.match(/^(?:Major\s+League\s+Soccer|MLS)\b[\s:–—-]*(.*)$/i);
  if (mls) {
    const tail = MLS_TAIL_ZH[mls[1].trim().toLowerCase()];
    return tail ? `美职联${tail}` : "美职联";
  }
  return zh;
}
