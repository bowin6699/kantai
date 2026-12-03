import { zhTeam } from "@/lib/zhNames";

/**
 * 表格/列表里用的球队短名（FotMob 也是这么做的：表格里 Tottenham 而不是 Tottenham Hotspur）。
 * 注意：球队页、阵容页、球员页一律用 `zhTeam`（全名），这里只给密集表格用。
 * key 用英文原名（与 lib/zhNames.ts 的 TEAM 一致）。
 */
export const TEAM_SHORT: Record<string, string> = {
  // 英超
  "Manchester City": "曼城",
  "Manchester United": "曼联",
  "Tottenham Hotspur": "热刺",
  Tottenham: "热刺",
  "Newcastle United": "纽卡斯尔",
  "Wolverhampton Wanderers": "狼队",
  "Brighton & Hove Albion": "布莱顿",
  "Brighton and Hove Albion": "布莱顿",
  "West Ham United": "西汉姆",
  "Nottingham Forest": "诺丁汉森林",
  "Leeds United": "利兹联",
  "Sheffield United": "谢菲联",
  "Leicester City": "莱斯特",
  "Aston Villa": "维拉",
  // 西甲
  "Real Madrid": "皇马",
  Barcelona: "巴萨",
  "Atletico Madrid": "马竞",
  "Real Betis": "贝蒂斯",
  "Real Sociedad": "皇家社会",
  "Villarreal": "黄潜",
  "Athletic Bilbao": "毕尔巴鄂",
  "Celta Vigo": "塞尔塔",
  "Deportivo Alaves": "阿拉维斯",
  "Rayo Vallecano": "巴列卡诺",
  "Real Valladolid": "巴拉多利德",
  "Espanyol": "西班牙人",
  // 意甲
  Juventus: "尤文",
  "Inter": "国米",
  "Internazionale": "国米",
  "AC Milan": "米兰",
  Napoli: "那不勒斯",
  Roma: "罗马",
  Lazio: "拉齐奥",
  Atalanta: "亚特兰大",
  Fiorentina: "佛罗伦萨",
  Bologna: "博洛尼亚",
  Torino: "都灵",
  Udinese: "乌迪内斯",
  Genoa: "热那亚",
  "Hellas Verona": "维罗纳",
  // 德甲
  "Bayern Munich": "拜仁",
  "Borussia Dortmund": "多特",
  "Bayer Leverkusen": "勒沃库森",
  "RB Leipzig": "莱比锡",
  "Eintracht Frankfurt": "法兰克福",
  "Borussia Monchengladbach": "门兴",
  "VfB Stuttgart": "斯图加特",
  "Werder Bremen": "不来梅",
  "VfL Wolfsburg": "沃尔夫斯堡",
  "Union Berlin": "柏林联合",
  "Mainz 05": "美因茨",
  "FC Augsburg": "奥格斯堡",
  // 法甲
  "Paris Saint-Germain": "巴黎",
  Marseille: "马赛",
  Lyon: "里昂",
  Monaco: "摩纳哥",
  Lille: "里尔",
  Nice: "尼斯",
  Lens: "朗斯",
  Rennes: "雷恩",
  "Saint-Etienne": "圣埃蒂安",
  Nantes: "南特",
  Strasbourg: "斯特拉斯堡",
  // 其他常见
  "Sporting CP": "葡萄牙体育",
  "Benfica": "本菲卡",
  "FC Porto": "波尔图",
  Ajax: "阿贾克斯",
  PSV: "埃因霍温",
  Feyenoord: "费耶诺德",
  "Club Brugge": "布鲁日",
  "Celtic": "凯尔特人",
  Rangers: "流浪者",
  "Galatasaray": "加拉塔萨雷",
  "Fenerbahce": "费内巴切",
  "Besiktas": "贝西克塔斯",
};

/** 表格用的球队短名：中文走短名表，英文原样返回，查不到回退全名。 */
export function zhTeamShort(name: string, lang?: string): string {
  if (!name) return "";
  if (lang === "en") return name;
  const full = zhTeam(name, lang);
  return TEAM_SHORT[name] ?? TEAM_SHORT[full] ?? full;
}

/**
 * 首页/赛程行里用的队名：先取中文全名，再剥掉「足球俱乐部 / 俱乐部 / 足球会」这类
 * 通用后缀（布拉迪斯拉发斯洛万 → 布拉迪斯拉发斯洛万；京都桑加足球俱乐部 → 京都桑加），
 * 避免长名在窄列里只剩前几个字。剥完不足 3 个字则保留原名。
 */
export function zhTeamRow(name: string, lang?: string): string {
  if (!name) return "";
  if (lang === "en") return name;
  const full = zhTeam(name, lang);
  const trimmed = full.replace(/(足球俱乐部|足球会|俱乐部)$/u, "").trim();
  return trimmed.length >= 3 ? trimmed : full;
}
