/**
 * 中文搜索词 → 上游英文检索词。
 *
 * 背景：FotMob 的 suggest 接口只索引英文名（2026-11 实测 `term=阿森纳` 返回 `[]`），
 * 中文查询必须先换成英文再请求。本模块只跑在客户端，做的是**词典反查**：
 *
 *   1. 球员：`ZH_PLAYERS`（约 2800 条，覆盖五大联赛）反向索引；
 *   2. 球队 / 联赛：`lib/zhNames.ts` 只导出 `zhTeam` / `zhLeague` 两个函数，
 *      `TEAM` / `LEAGUE` 两张表没有导出，无法在模块外反查。为了不改动
 *      `lib/zhNames.ts`（该文件由其他 Agent 维护），这里同步了一份
 *      中文 → 英文的只读快照。**zhNames 增删队名时请同步本文件的两张表**；
 *   3. 口语简称：皇马、巴萨、国米、C 罗…… 词典按全名收录，用户真正会敲的是简称。
 *
 * 索引在第一次中文查询时惰性构建（模块级缓存），之后每次查询只做字符串匹配，
 * 不在每次输入时重建 2800+ 条词典。
 */

import { ZH_PLAYERS, zhPlayer } from "./zhPlayers";
import { TEAM, LEAGUE } from "./zhNames";
import { COUNTRIES_ZH } from "./zhCountries";

/** 一次查询最多换几个英文词去请求上游：整句「阿森纳对曼联」最多拆两队。 */
const MAX_TERMS = 3;

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

export function hasCjk(text: string): boolean {
  return CJK_RE.test(text);
}

type AliasTable = Record<string, string>;

/** 队名快照（中文 → 英文），与 lib/zhNames.ts 的 TEAM 保持一致。 */
const TEAM_ALIASES: AliasTable = {
  "阿森纳": "Arsenal",
  "阿斯顿维拉": "Aston Villa",
  "伯恩茅斯": "AFC Bournemouth",
  "布伦特福德": "Brentford",
  "布莱顿": "Brighton & Hove Albion",
  "切尔西": "Chelsea",
  "水晶宫": "Crystal Palace",
  "埃弗顿": "Everton",
  "富勒姆": "Fulham",
  "伊普斯维奇": "Ipswich Town",
  "利兹联": "Leeds United",
  "莱斯特城": "Leicester City",
  "利物浦": "Liverpool",
  "曼城": "Manchester City",
  "曼联": "Manchester United",
  "纽卡斯尔联": "Newcastle United",
  "诺丁汉森林": "Nottingham Forest",
  "南安普顿": "Southampton",
  "托特纳姆热刺": "Tottenham Hotspur",
  "西汉姆联": "West Ham United",
  "狼队": "Wolverhampton Wanderers",
  "桑德兰": "Sunderland",
  "赫尔城": "Hull City",
  "考文垂": "Coventry City",
  "伯恩利": "Burnley",
  "谢菲尔德联": "Sheffield United",
  "诺维奇": "Norwich City",
  "沃特福德": "Watford",
  "米德尔斯堡": "Middlesbrough",
  "西布朗": "West Bromwich Albion",
  "德比郡": "Derby County",
  "斯托克城": "Stoke City",
  "斯旺西": "Swansea City",
  "卡迪夫城": "Cardiff City",
  "布里斯托尔城": "Bristol City",
  "普雷斯顿": "Preston North End",
  "女王公园巡游者": "Queens Park Rangers",
  "米尔沃尔": "Millwall",
  "普利茅斯": "Plymouth",
  "朴茨茅斯": "Portsmouth",
  "皇家马德里": "Real Madrid",
  "巴塞罗那": "Barcelona",
  "马德里竞技": "Atletico Madrid",
  "塞维利亚": "Sevilla",
  "皇家社会": "Real Sociedad",
  "毕尔巴鄂竞技": "Athletic Club",
  "比利亚雷亚尔": "Villarreal",
  "皇家贝蒂斯": "Real Betis",
  "瓦伦西亚": "Valencia",
  "赫罗纳": "Girona",
  "塞尔塔": "Celta Vigo",
  "赫塔费": "Getafe",
  "奥萨苏纳": "Osasuna",
  "马略卡": "Mallorca",
  "巴列卡诺": "Rayo Vallecano",
  "阿拉维斯": "Alaves",
  "西班牙人": "Espanyol",
  "埃尔切": "Elche",
  "莱万特": "Levante",
  "皇家奥维耶多": "Real Oviedo",
  "拉斯帕尔马斯": "Las Palmas",
  "巴拉多利德": "Valladolid",
  "拜仁慕尼黑": "Bayern Munich",
  "多特蒙德": "Borussia Dortmund",
  "莱比锡红牛": "RB Leipzig",
  "勒沃库森": "Bayer Leverkusen",
  "法兰克福": "Eintracht Frankfurt",
  "斯图加特": "VfB Stuttgart",
  "弗赖堡": "SC Freiburg",
  "柏林联合": "Union Berlin",
  "沃尔夫斯堡": "Wolfsburg",
  "美因茨": "Mainz 05",
  "门兴格拉德巴赫": "Borussia Mönchengladbach",
  "云达不莱梅": "Werder Bremen",
  "奥格斯堡": "Augsburg",
  "霍芬海姆": "Hoffenheim",
  "圣保利": "St. Pauli",
  "海登海姆": "Heidenheim",
  "荷尔斯泰因基尔": "Holstein Kiel",
  "波鸿": "Bochum",
  "国际米兰": "Inter",
  "AC米兰": "AC Milan",
  "尤文图斯": "Juventus",
  "那不勒斯": "Napoli",
  "罗马": "Roma",
  "拉齐奥": "Lazio",
  "亚特兰大": "Atalanta",
  "佛罗伦萨": "Fiorentina",
  "博洛尼亚": "Bologna",
  "都灵": "Torino",
  "乌迪内斯": "Udinese",
  "热那亚": "Genoa",
  "科莫": "Como",
  "卡利亚里": "Cagliari",
  "莱切": "Lecce",
  "维罗纳": "Verona",
  "帕尔马": "Parma",
  "恩波利": "Empoli",
  "威尼斯": "Venezia",
  "蒙扎": "Monza",
  "巴黎圣日耳曼": "Paris Saint-Germain",
  "马赛": "Marseille",
  "摩纳哥": "Monaco",
  "里昂": "Lyon",
  "里尔": "Lille",
  "尼斯": "Nice",
  "朗斯": "Lens",
  "雷恩": "Rennes",
  "斯特拉斯堡": "Strasbourg",
  "南特": "Nantes",
  "蒙彼利埃": "Montpellier",
  "图卢兹": "Toulouse",
  "布雷斯特": "Brest",
  "兰斯": "Reims",
  "欧塞尔": "Auxerre",
  "昂热": "Angers",
  "勒阿弗尔": "Le Havre",
  "圣埃蒂安": "Saint-Etienne",
  "巴黎FC": "Paris FC",
  "凯尔特人": "Celtic",
  "格拉斯哥流浪者": "Rangers",
  "本菲卡": "Benfica",
  "波尔图": "Porto",
  "葡萄牙体育": "Sporting CP",
  "布拉加": "Sporting Braga",
  "阿贾克斯": "Ajax",
  "埃因霍温": "PSV",
  "费耶诺德": "Feyenoord",
  "阿尔克马尔": "AZ Alkmaar",
  "布鲁日": "Club Brugge",
  "安德莱赫特": "Anderlecht",
  "萨尔茨堡红牛": "Red Bull Salzburg",
  "布拉格斯拉维亚": "Slavia Prague",
  "布拉格斯巴达": "Sparta Prague",
  "萨格勒布迪纳摩": "Dinamo Zagreb",
  "贝尔格莱德红星": "Red Star Belgrade",
  "顿涅茨克矿工": "Shakhtar Donetsk",
  "基辅迪纳摩": "Dynamo Kyiv",
  "加拉塔萨雷": "Galatasaray",
  "费内巴切": "Fenerbahce",
  "贝西克塔斯": "Beşiktaş",
  "奥林匹亚科斯": "Olympiacos",
  "帕纳辛奈科斯": "Panathinaikos",
  "雅典AEK": "AEK Athens",
  "伯尔尼年轻人": "Young Boys",
  "巴塞尔": "Basel",
  "迈阿密国际": "Inter Miami CF",
  "洛杉矶银河": "LA Galaxy",
  "洛杉矶FC": "LAFC",
  "西雅图海湾人": "Seattle Sounders",
  "亚特兰大联": "Atlanta United",
  "利雅得胜利": "Al Nassr",
  "利雅得新月": "Al Hilal",
  "吉达联合": "Al Ittihad",
  "吉达国民": "Al Ahli",
  "弗拉门戈": "Flamengo",
  "帕尔梅拉斯": "Palmeiras",
  "科林蒂安": "Corinthians",
  "圣保罗": "São Paulo",
  "博卡青年": "Boca Juniors",
  "河床": "River Plate",
  "浦和红钻": "Urawa Red Diamonds",
  "横滨水手": "Yokohama F. Marinos",
  "川崎前锋": "Kawasaki Frontale",
  "神户胜利船": "Vissel Kobe",
  "上海海港": "Shanghai Port",
  "上海申花": "Shanghai Shenhua",
  "山东泰山": "Shandong Taishan",
  "北京国安": "Beijing Guoan",
  "英格兰": "England",
  "法国": "France",
  "德国": "Germany",
  "西班牙": "Spain",
  "意大利": "Italy",
  "葡萄牙": "Portugal",
  "荷兰": "Netherlands",
  "比利时": "Belgium",
  "克罗地亚": "Croatia",
  "巴西": "Brazil",
  "阿根廷": "Argentina",
  "乌拉圭": "Uruguay",
  "哥伦比亚": "Colombia",
  "智利": "Chile",
  "秘鲁": "Peru",
  "厄瓜多尔": "Ecuador",
  "巴拉圭": "Paraguay",
  "玻利维亚": "Bolivia",
  "委内瑞拉": "Venezuela",
  "墨西哥": "Mexico",
  "美国": "USA",
  "加拿大": "Canada",
  "日本": "Japan",
  "韩国": "South Korea",
  "中国": "China",
  "澳大利亚": "Australia",
  "新西兰": "New Zealand",
  "土耳其": "Turkiye",
  "捷克": "Czechia",
  "斯洛伐克": "Slovakia",
  "斯洛文尼亚": "Slovenia",
  "波兰": "Poland",
  "乌克兰": "Ukraine",
  "俄罗斯": "Russia",
  "塞尔维亚": "Serbia",
  "阿尔巴尼亚": "Albania",
  "芬兰": "Finland",
  "亚美尼亚": "Armenia",
  "塞浦路斯": "Cyprus",
  "黑山": "Montenegro",
  "拉脱维亚": "Latvia",
  "立陶宛": "Lithuania",
  "白俄罗斯": "Belarus",
  "马耳他": "Malta",
  "埃斯瓦蒂尼": "Eswatini",
  "苏里南": "Suriname",
  "印度": "India",
  "乌兹别克斯坦": "Uzbekistan",
  "加纳": "Ghana",
  "索马里": "Somalia",
  "科特迪瓦": "Ivory Coast",
  "冈比亚": "Gambia",
  "几内亚": "Guinea",
  "厄立特里亚": "Eritrea",
  "刚果民主共和国": "DR Congo",
  "塞拉利昂": "Sierra Leone",
  "赤道几内亚": "Equatorial Guinea",
  "津巴布韦": "Zimbabwe",
  "马达加斯加": "Madagascar",
  "几内亚比绍": "Guinea-Bissau",
  "贝宁": "Benin",
  "中非共和国": "Central African Republic",
  "喀麦隆": "Cameroon",
  "纳米比亚": "Namibia",
  "塞内加尔": "Senegal",
  "苏丹": "Sudan",
  "波黑": "Bosnia and Herzegovina",
  "北马其顿": "North Macedonia",
  "威尔士": "Wales",
  "苏格兰": "Scotland",
  "北爱尔兰": "Northern Ireland",
  "爱尔兰": "Ireland",
  "冰岛": "Iceland",
  "挪威": "Norway",
  "瑞典": "Sweden",
  "丹麦": "Denmark",
  "奥地利": "Austria",
  "瑞士": "Switzerland",
  "匈牙利": "Hungary",
  "罗马尼亚": "Romania",
  "保加利亚": "Bulgaria",
  "希腊": "Greece",
  "以色列": "Israel",
  "埃及": "Egypt",
  "摩洛哥": "Morocco",
  "阿尔及利亚": "Algeria",
  "突尼斯": "Tunisia",
  "尼日利亚": "Nigeria",
  "南非": "South Africa",
  "沙特阿拉伯": "Saudi Arabia",
  "卡塔尔": "Qatar",
  "伊朗": "Iran",
  "阿联酋": "United Arab Emirates",
  "伊拉克": "Iraq",
  "约旦": "Jordan",
  "哥斯达黎加": "Costa Rica",
  "巴拿马": "Panama",
  "牙买加": "Jamaica",
  "洪都拉斯": "Honduras",
  "萨尔瓦多": "El Salvador",
  "危地马拉": "Guatemala",
  "卢旺达": "Rwanda",
};

/** 联赛/赛事快照（中文 → 英文），与 lib/zhNames.ts 的 LEAGUE 保持一致。 */
const LEAGUE_ALIASES: AliasTable = {
  "英超": "Premier League",
  "英冠": "Championship",
  "英甲": "League One",
  "英乙": "League Two",
  "足总杯": "FA Cup",
  "联赛杯": "EFL Cup",
  "社区盾": "Community Shield",
  "欧冠": "Champions League",
  "欧联": "Europa League",
  "欧协联": "Conference League",
  "欧国联": "UEFA Nations League",
  "欧国联A级": "UEFA Nations League A",
  "欧国联B级": "UEFA Nations League B",
  "欧国联C级": "UEFA Nations League C",
  "欧国联D级": "UEFA Nations League D",
  "欧洲杯": "Euro",
  "欧洲杯预选赛": "Euro Qualification",
  "世界杯": "World Cup",
  "世预赛": "World Cup Qualification",
  "俱乐部友谊赛": "Club friendlies",
  "友谊赛": "Friendlies",
  "国际友谊赛": "International Friendlies",
  "非洲杯": "Africa Cup of Nations",
  "非洲杯预选赛": "Africa Cup of Nations Qualification",
  "美洲杯": "Copa America",
  "解放者杯": "Copa Libertadores",
  "南美杯": "Copa Sudamericana",
  "中北美国家联赛": "Concacaf Nations League",
  "中北美冠军杯": "Concacaf Champions Cup",
  "世俱杯": "FIFA Club World Cup",
  "超级杯": "Super Cup",
  "欧洲超级杯": "UEFA Super Cup",
  "西甲": "LaLiga",
  "西乙": "Segunda Division",
  "国王杯": "Copa del Rey",
  "西班牙超级杯": "Supercopa",
  "德甲": "Bundesliga",
  "德乙": "2. Bundesliga",
  "德国杯": "DFB Pokal",
  "意甲": "Serie A",
  "意乙": "Serie B",
  "意大利杯": "Coppa Italia",
  "法甲": "Ligue 1",
  "法乙": "Ligue 2",
  "法国杯": "Coupe de France",
  "法国超级杯": "Trophee des Champions",
  "荷甲": "Eredivisie",
  "葡超": "Primeira Liga",
  "土超": "Super Lig",
  "苏超": "Scottish Premiership",
  "比甲": "Belgian Pro League",
  "瑞超": "Swiss Super League",
  "奥甲": "Austrian Bundesliga",
  "瑞典超": "Allsvenskan",
  "挪超": "Eliteserien",
  "丹超": "Danish Superliga",
  "捷甲": "Czech First League",
  "波甲": "Ekstraklasa",
  "克甲": "HNL",
  "塞尔维亚超": "SuperLiga",
  "希超": "Greek Super League",
  "美职联": "MLS",
  "美国超联": "USL Super League",
  "墨超": "Liga MX",
  "墨西哥女超": "Liga MX Femenil",
  "哥伦比亚甲": "Primera A",
  "哥伦比亚乙": "Primera B",
  "巴甲": "Brasileirao",
  "巴乙": "Serie B Brasil",
  "阿甲": "Liga Profesional",
  "智利甲": "Primera Division",
  "秘鲁甲": "Liga 1",
  "厄瓜多尔甲": "LigaPro",
  "日职联": "J. League",
  "K联赛1": "K League 1",
  // 上游把中超存成「Super League」（ccode CHN），搜全名反而 0 结果，用 CSL 才能命中。
  "中超": "CSL",
  "沙特联": "Saudi Pro League",
  "澳超": "A-League",
  "U21欧青赛附加赛": "UEFA U21 Qualification Playoff",
  "澳大利亚锦标赛": "Australian Championship",
  "乌拉圭甲级联赛": "Liga AUF Uruguaya",
  "乌拉圭甲级联赛 闭幕季": "Liga AUF Uruguaya Clausura",
  "乌拉圭甲级联赛 开幕季": "Liga AUF Uruguaya Apertura",
  "墨西哥扩展联赛": "Liga de Expansión MX",
  "甲级联赛": "Primera División",
  "国家联赛": "Liga Nacional",
  "巴拿马甲级联赛": "Liga Panameña de Fútbol",
  "阿根廷职业联赛": "Liga Profesional de Fútbol",
  "瑞士甲级联赛升级附加赛": "Federale A Promotion Playoff",
  "澳大利亚锦标赛 B组": "Australian Championship Grp. B",
  "阿根廷超级杯": "Supercopa Argentina",
  "冠军杯": "Trofeo de Campeones",
  "女足欧洲杯": "UEFA Women's Euro",
  "女足欧冠": "Women's Champions League",
};

/** 中文媒体口语简称：不在 zhNames 全名表里的高频叫法。 */
/** 球星简称 → 上游英文名；全名由 ZH_PLAYERS 提供，这里补中文媒体常用简称。 */
const STAR_ALIASES: AliasTable = {
  梅西: "Lionel Messi",
  "C罗": "Cristiano Ronaldo",
  罗纳尔多: "Cristiano Ronaldo",
  姆巴佩: "Kylian Mbappé",
  哈兰德: "Erling Haaland",
  萨拉赫: "Mohamed Salah",
  德布劳内: "Kevin De Bruyne",
  维尼修斯: "Vinícius Júnior",
  贝林厄姆: "Jude Bellingham",
  亚马尔: "Lamine Yamal",
  内马尔: "Neymar",
  莱万: "Robert Lewandowski",
  凯恩: "Harry Kane",
  萨卡: "Bukayo Saka",
  福登: "Phil Foden",
  赖斯: "Declan Rice",
  范戴克: "Virgil van Dijk",
  莫德里奇: "Luka Modrić",
  克罗斯: "Toni Kroos",
  罗德里: "Rodri",
  佩德里: "Pedri",
  库尔图瓦: "Thibaut Courtois",
  卡瓦哈尔: "Dani Carvajal",
  奥纳纳: "André Onana",
  拉什福德: "Marcus Rashford",
};

const FALLBACK_ALIASES: AliasTable = {
  皇马: "Real Madrid",
  巴萨: "Barcelona",
  国米: "Inter",
  米兰: "AC Milan",
  大巴黎: "Paris Saint-Germain",
  巴黎: "Paris Saint-Germain",
  多特: "Borussia Dortmund",
  马竞: "Atletico Madrid",
  拜仁: "Bayern Munich",
  尤文: "Juventus",
  热刺: "Tottenham Hotspur",
  枪手: "Arsenal",
  蓝军: "Chelsea",
  红军: "Liverpool",
  梅西: "Lionel Messi",
  "C罗": "Cristiano Ronaldo",
  内马尔: "Neymar",
  本泽马: "Karim Benzema",
  苏亚雷斯: "Luis Suárez",
  萨拉赫: "Mohamed Salah",
};

interface Entry {
  zh: string;
  en: string;
  norm: string;
}

interface SearchIndex {
  /** 规范化的中文名 → 英文名（同名多球员时有多项）。 */
  exact: Map<string, string[]>;
  entries: Entry[];
}

let cachedIndex: SearchIndex | null = null;

/**
 * 归一化中文查询：去掉空格、间隔号、括号、连字符等「输入习惯噪声」，
 * 让「本·怀特」「本怀特」「Ｃ罗」这类写法都能落到同一条词典上。
 * 只在含 CJK 的查询上使用，英文查询保持原样。
 */
function normalizeZh(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s·•.．\-—–_'‘’"“”()（）]/g, "");
}

function buildIndex(): SearchIndex {
  const exact = new Map<string, string[]>();
  const entries: Entry[] = [];
  const seen = new Set<string>();

  const add = (zh: string, en: string) => {
    const norm = normalizeZh(zh);
    if (!norm || !en) return;
    const dedupeKey = `${norm}\u0000${en}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    entries.push({ zh, en, norm });
    const hit = exact.get(norm);
    if (hit) {
      if (!hit.includes(en)) hit.push(en);
    } else {
      exact.set(norm, [en]);
    }
  };

  // 队名、联赛名优先：中文搜索里「米兰」指俱乐部，比同名球员常见得多。
  // 先吃 zhNames 的权威词典（避免两份数据漂移），再叠加本文件的口语简称快照。
  for (const [en, zh] of Object.entries(TEAM)) add(zh, en);
  for (const [en, zh] of Object.entries(LEAGUE)) add(zh, en);
  for (const [zh, en] of Object.entries(COUNTRIES_ZH)) add(zh, en);
  for (const [zh, en] of Object.entries(TEAM_ALIASES)) add(zh, en);
  for (const [zh, en] of Object.entries(LEAGUE_ALIASES)) add(zh, en);
  for (const [zh, en] of Object.entries(STAR_ALIASES)) add(zh, en);
  for (const [zh, en] of Object.entries(FALLBACK_ALIASES)) add(zh, en);
  for (const [en, zh] of Object.entries(ZH_PLAYERS)) add(zh, en);

  return { exact, entries };
}

function getIndex(): SearchIndex {
  cachedIndex ??= buildIndex();
  return cachedIndex;
}

/**
 * 把用户输入换成上游能检索的英文词。
 *
 * - 纯英文/其它非中文输入：原样返回（保持原有英文搜索行为）；
 * - 中文精确命中（含简称、去间隔号后命中）：直接返回词典里的英文名；
 * - 中文模糊命中：按「前缀/包含」打分，整句「阿森纳对曼联」能拆出多队，
 *   越靠前、越短的词优先；
 * - 结果去重，最多 `MAX_TERMS` 个。
 */
export function resolveSearchTerms(raw: string): string[] {
  const query = raw.trim();
  if (!query) return [];
  if (!hasCjk(query)) return [query];

  const norm = normalizeZh(query);
  if (!norm) return [];

  const { exact, entries } = getIndex();

  const exactMatches = exact.get(norm);
  if (exactMatches && exactMatches.length > 0) {
    return exactMatches.slice(0, MAX_TERMS);
  }

  const candidates: Array<{ en: string; rank: number; pos: number; len: number }> = [];
  for (const entry of entries) {
    let rank = 0;
    let pos = -1;
    if (entry.norm.startsWith(norm)) {
      rank = 2;
      pos = 0;
    } else if (entry.norm.includes(norm)) {
      rank = 2;
      pos = entry.norm.indexOf(norm);
    } else if (norm.includes(entry.norm) && entry.norm.length >= 2) {
      rank = 1;
      pos = norm.indexOf(entry.norm);
    }
    if (rank > 0) {
      candidates.push({ en: entry.en, rank, pos, len: entry.norm.length });
    }
  }

  candidates.sort((a, b) => b.rank - a.rank || a.pos - b.pos || a.len - b.len);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = candidate.en.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(candidate.en);
    if (out.length >= MAX_TERMS) break;
  }
  return out;
}
/**
 * 搜索结果里的球员名。少数球星的词典音译过长（如 "利奥内尔·梅西"），
 * 或不在 ZH_PLAYERS 里（萨拉赫），这里按英文全名给一个中文常用短名；
 * 其余仍走 zhPlayer 的词典/音译。lang === "en" 时保持英文。
 */
const PLAYER_SHORT_OVERRIDES: Record<string, string> = {
  "Lionel Messi": "梅西",
  "Mohamed Salah": "萨拉赫",
  Neymar: "内马尔",
  "Karim Benzema": "本泽马",
  "Luis Suárez": "苏亚雷斯",
};

export function zhSearchPlayer(name: string | undefined, lang: string): string {
  if (!name || lang === "en") return name ?? "";
  return PLAYER_SHORT_OVERRIDES[name] ?? zhPlayer(name, lang);
}
