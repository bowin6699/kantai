/**
 * 「国家代码 + 联赛 id → 中文名」精确覆盖表。
 *
 * 背景：`lib/zhNames.ts` 的 `zhLeague()` 先按完整英文名查词典，再退到
 * `zhNames.generated.json` 里 AI 生成的模糊词条。不同国家会出现同名/近名赛事，
 * 生成的词条会把别国联赛串进来（线上 `/all-leagues` 实测 2026-11：
 * `ALB:9173 Superiore Qualification` 被译成「意大利足球甲级联赛资格赛」，
 * `ARG:9170 Primera B Nacional Qualification` 被译成「巴拿马乙级联赛资格赛」）。
 *
 * 因此凡是「国家分组」里展示的赛事，一律以 `COUNTRYCODE:leagueId` 为 key 做精确命中；
 * 命中不了才回落到 `zhLeague(name, lang, ccode)` 的模糊逻辑。
 *
 * 新增/修订时只改这里，UI 层（`app/all-leagues/page.tsx`）调用 `zhLeagueById()`。
 * 每个国家登记后，请把该国分组下的全部联赛人工核对一遍，避免再出现别国联赛名。
 */

import { zhLeague } from "./zhNames";

/** key 形如 `ALB:9173`（countryCode 大写 + 冒号 + 上游 leagueId）。 */
export const LEAGUE_NAME_BY_ID: Record<string, string> = {
  // ── 阿尔巴尼亚（ALB）──
  "ALB:260": "阿尔巴尼亚超级联赛",
  "ALB:9173": "阿尔巴尼亚超级联赛资格赛", // 原名 Superiore Qualification（旧译误为「意大利足球甲级联赛资格赛」）
  "ALB:10175": "阿尔巴尼亚超级杯",

  // ── 阿根廷（ARG）──
  "ARG:112": "阿甲",
  "ARG:8965": "阿根廷全国乙级联赛",
  "ARG:9213": "大都会乙级联赛 & 联邦A锦标赛",
  "ARG:9305": "阿根廷杯",
  "ARG:9381": "阿根廷超级杯",
  "ARG:10007": "阿根廷职业联赛杯",
  "ARG:9170": "阿根廷全国乙级联赛资格赛", // 原名 Primera B Nacional Qualification（旧译误为「巴拿马乙级联赛资格赛」）
  "ARG:10832": "阿根廷国际超级杯",
  "ARG:10075": "夏季锦标赛",
  "ARG:10053": "冠军杯",
};

/**
 * 赛事中文名解析（优先 `countryCode + leagueId` 精确命中）。
 *
 * 与 `zhLeague(name, lang, ccode)` 行为保持一致：`lang === "en"` 时返回原名。
 *
 * @param name   上游英文赛事名（用于回落模糊词典）
 * @param lang   当前界面语言
 * @param ccode  赛事所属国家/地区三字码（`ALB` / `ARG` …）
 * @param id     上游 leagueId（FotMob 数字 id）
 */
export function zhLeagueById(
  name: string | undefined,
  lang?: string,
  ccode?: string,
  id?: number,
): string {
  if (!name || lang === "en") return name ?? "";
  if (id !== undefined && ccode) {
    const hit = LEAGUE_NAME_BY_ID[`${ccode.toUpperCase()}:${id}`];
    if (hit) return hit;
  }
  return zhLeague(name, lang, ccode);
}
