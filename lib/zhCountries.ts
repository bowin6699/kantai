/**
 * 国家/地区中文名对照。
 *
 * 上游（FotMob / FIFA 排名 / 赛事列表）只给英文名，`?lang=zh` 不生效，所以中文站
 * 需要本地词典。key 用**上游实际返回的写法**（FIFA 排名的 211 个成员名逐一核对，
 * 2026-11 抓取 `data/fifarankings/ranking` 得到），并补上其它接口常见的别名：
 * `Korea Republic` / `South Korea`、`IR Iran`、`Côte d'Ivoire` / `Ivory Coast`、
 * `Congo DR` / `DR Congo`、`USA` / `United States`、`China PR`、`UAE` 等。
 *
 * 查不到就原样返回：宁可保留英文，也不做机器音译。`lang === "en"` 时直接返回原名，
 * 与 `zhTeam` / `zhLeague` 的约定一致。
 *
 * 另有 `CCODE`（FIFA 三字码 → 中文）供赛事分组标题使用 —— 比赛页 `league.ccode`
 * 只有三个字母，原先 `components/match/LeagueSection.tsx` 里零星维护了 24 个，
 * 现在统一收在这里，新增国家只改一处。
 */

/** FIFA 211 个成员 + 常见非成员地区 / 上游别名。 */
const COUNTRY: Record<string, string> = {
  // ── 欧足联 ──
  Albania: "阿尔巴尼亚",
  Andorra: "安道尔",
  Armenia: "亚美尼亚",
  Austria: "奥地利",
  Azerbaijan: "阿塞拜疆",
  Belarus: "白俄罗斯",
  Belgium: "比利时",
  "Bosnia and Herzegovina": "波黑",
  "Bosnia-Herzegovina": "波黑",
  Bulgaria: "保加利亚",
  Croatia: "克罗地亚",
  Cyprus: "塞浦路斯",
  Czechia: "捷克",
  "Czech Republic": "捷克",
  Denmark: "丹麦",
  England: "英格兰",
  Estonia: "爱沙尼亚",
  "Faroe Islands": "法罗群岛",
  Finland: "芬兰",
  France: "法国",
  Georgia: "格鲁吉亚",
  Germany: "德国",
  Gibraltar: "直布罗陀",
  Greece: "希腊",
  Hungary: "匈牙利",
  Iceland: "冰岛",
  Israel: "以色列",
  Italy: "意大利",
  Kazakhstan: "哈萨克斯坦",
  Kosovo: "科索沃",
  Latvia: "拉脱维亚",
  Liechtenstein: "列支敦士登",
  Lithuania: "立陶宛",
  Luxembourg: "卢森堡",
  Malta: "马耳他",
  Moldova: "摩尔多瓦",
  Montenegro: "黑山",
  Netherlands: "荷兰",
  "North Macedonia": "北马其顿",
  Macedonia: "北马其顿",
  "Northern Ireland": "北爱尔兰",
  Norway: "挪威",
  Poland: "波兰",
  Portugal: "葡萄牙",
  "Republic of Ireland": "爱尔兰",
  Ireland: "爱尔兰",
  Romania: "罗马尼亚",
  Russia: "俄罗斯",
  "San Marino": "圣马力诺",
  Scotland: "苏格兰",
  Serbia: "塞尔维亚",
  Slovakia: "斯洛伐克",
  Slovenia: "斯洛文尼亚",
  Spain: "西班牙",
  Sweden: "瑞典",
  Switzerland: "瑞士",
  Turkiye: "土耳其",
  "Türkiye": "土耳其",
  "Türkiye Cumhuriyeti": "土耳其",
  Turkey: "土耳其",
  Ukraine: "乌克兰",
  Wales: "威尔士",

  // ── 南美足联 ──
  Argentina: "阿根廷",
  Bolivia: "玻利维亚",
  Brazil: "巴西",
  Chile: "智利",
  Colombia: "哥伦比亚",
  Ecuador: "厄瓜多尔",
  Paraguay: "巴拉圭",
  Peru: "秘鲁",
  Uruguay: "乌拉圭",
  Venezuela: "委内瑞拉",

  // ── 中北美及加勒比海足联 ──
  "Antigua and Barbuda": "安提瓜和巴布达",
  Anguilla: "安圭拉",
  Aruba: "阿鲁巴",
  Bahamas: "巴哈马",
  Barbados: "巴巴多斯",
  Belize: "伯利兹",
  Bermuda: "百慕大",
  Bonaire: "博奈尔",
  "British Virgin Islands": "英属维尔京群岛",
  Canada: "加拿大",
  "Cayman Islands": "开曼群岛",
  "Costa Rica": "哥斯达黎加",
  Cuba: "古巴",
  Curacao: "库拉索",
  "Curaçao": "库拉索",
  Dominica: "多米尼克",
  "Dominican Republic": "多米尼加共和国",
  "El Salvador": "萨尔瓦多",
  Grenada: "格林纳达",
  Guadeloupe: "瓜德罗普",
  Guatemala: "危地马拉",
  Guyana: "圭亚那",
  Haiti: "海地",
  Honduras: "洪都拉斯",
  Jamaica: "牙买加",
  Martinique: "马提尼克",
  Mexico: "墨西哥",
  Montserrat: "蒙特塞拉特",
  Nicaragua: "尼加拉瓜",
  Panama: "巴拿马",
  "Puerto Rico": "波多黎各",
  "St. Kitts and Nevis": "圣基茨和尼维斯",
  "Saint Kitts and Nevis": "圣基茨和尼维斯",
  "St. Lucia": "圣卢西亚",
  "Saint Lucia": "圣卢西亚",
  "St. Vincent and The Grenadines": "圣文森特和格林纳丁斯",
  "Saint Vincent and the Grenadines": "圣文森特和格林纳丁斯",
  Suriname: "苏里南",
  "Trinidad and Tobago": "特立尼达和多巴哥",
  "Turks and Caicos Islands": "特克斯和凯科斯群岛",
  USA: "美国",
  "United States": "美国",
  "U.S. Virgin Islands": "美属维尔京群岛",
  "US Virgin Islands": "美属维尔京群岛",

  // ── 非洲足联 ──
  Algeria: "阿尔及利亚",
  Angola: "安哥拉",
  Benin: "贝宁",
  Botswana: "博茨瓦纳",
  "Burkina Faso": "布基纳法索",
  Burundi: "布隆迪",
  Cameroon: "喀麦隆",
  "Cape Verde": "佛得角",
  "Cabo Verde": "佛得角",
  "Central African Republic": "中非共和国",
  Chad: "乍得",
  Comoros: "科摩罗",
  Congo: "刚果",
  "Congo DR": "刚果民主共和国",
  "DR Congo": "刚果民主共和国",
  "Democratic Republic of the Congo": "刚果民主共和国",
  Djibouti: "吉布提",
  Egypt: "埃及",
  "Equatorial Guinea": "赤道几内亚",
  Eritrea: "厄立特里亚",
  Eswatini: "斯威士兰",
  Swaziland: "斯威士兰",
  Ethiopia: "埃塞俄比亚",
  Gabon: "加蓬",
  Gambia: "冈比亚",
  Ghana: "加纳",
  Guinea: "几内亚",
  "Guinea-Bissau": "几内亚比绍",
  "Ivory Coast": "科特迪瓦",
  "Cote d'Ivoire": "科特迪瓦",
  "Côte d'Ivoire": "科特迪瓦",
  Kenya: "肯尼亚",
  Lesotho: "莱索托",
  Liberia: "利比里亚",
  Libya: "利比亚",
  Madagascar: "马达加斯加",
  Malawi: "马拉维",
  Mali: "马里",
  Mauritania: "毛里塔尼亚",
  Mauritius: "毛里求斯",
  Morocco: "摩洛哥",
  Mozambique: "莫桑比克",
  Namibia: "纳米比亚",
  Niger: "尼日尔",
  Nigeria: "尼日利亚",
  Rwanda: "卢旺达",
  "Sao Tome and Principe": "圣多美和普林西比",
  "São Tomé and Príncipe": "圣多美和普林西比",
  Senegal: "塞内加尔",
  Seychelles: "塞舌尔",
  "Sierra Leone": "塞拉利昂",
  Somalia: "索马里",
  "South Africa": "南非",
  "South Sudan": "南苏丹",
  Sudan: "苏丹",
  Tanzania: "坦桑尼亚",
  Togo: "多哥",
  Tunisia: "突尼斯",
  Uganda: "乌干达",
  Zambia: "赞比亚",
  Zimbabwe: "津巴布韦",

  // ── 亚足联 ──
  Afghanistan: "阿富汗",
  Australia: "澳大利亚",
  Bahrain: "巴林",
  Bangladesh: "孟加拉国",
  Bhutan: "不丹",
  Brunei: "文莱",
  Cambodia: "柬埔寨",
  China: "中国",
  "China PR": "中国",
  "Chinese Taipei": "中国台北",
  Guam: "关岛",
  "Hong Kong": "中国香港",
  India: "印度",
  Indonesia: "印度尼西亚",
  Iran: "伊朗",
  "IR Iran": "伊朗",
  Iraq: "伊拉克",
  Japan: "日本",
  Jordan: "约旦",
  Kuwait: "科威特",
  Kyrgyzstan: "吉尔吉斯斯坦",
  Laos: "老挝",
  Lebanon: "黎巴嫩",
  Macao: "中国澳门",
  Macau: "中国澳门",
  Malaysia: "马来西亚",
  Maldives: "马尔代夫",
  Mongolia: "蒙古",
  Myanmar: "缅甸",
  Nepal: "尼泊尔",
  "North Korea": "朝鲜",
  "Korea DPR": "朝鲜",
  Oman: "阿曼",
  Pakistan: "巴基斯坦",
  Palestine: "巴勒斯坦",
  Philippines: "菲律宾",
  Qatar: "卡塔尔",
  "Saudi Arabia": "沙特阿拉伯",
  Singapore: "新加坡",
  "South Korea": "韩国",
  "Korea Republic": "韩国",
  "Sri Lanka": "斯里兰卡",
  Syria: "叙利亚",
  Tajikistan: "塔吉克斯坦",
  Thailand: "泰国",
  "Timor-Leste": "东帝汶",
  "East Timor": "东帝汶",
  Turkmenistan: "土库曼斯坦",
  UAE: "阿联酋",
  "United Arab Emirates": "阿联酋",
  Uzbekistan: "乌兹别克斯坦",
  Vietnam: "越南",
  Yemen: "也门",

  // ── 大洋洲足联 ──
  "American Samoa": "美属萨摩亚",
  "Cook Islands": "库克群岛",
  Fiji: "斐济",
  "New Caledonia": "新喀里多尼亚",
  "New Zealand": "新西兰",
  "Papua New Guinea": "巴布亚新几内亚",
  Samoa: "萨摩亚",
  "Solomon Islands": "所罗门群岛",
  Tahiti: "塔希提",
  Tonga: "汤加",
  Vanuatu: "瓦努阿图",

  // ── 非 FIFA 成员 / 上游偶尔出现的地区 ──
  "French Guiana": "法属圭亚那",
  Reunion: "留尼汪",
  "Réunion": "留尼汪",
  Zanzibar: "桑给巴尔",
  "Great Britain": "英国",
  "United Kingdom": "英国",
  Europe: "欧洲",
  World: "世界",
};

/** FIFA 三字码 → 中文（赛事标题 `league.ccode` 用）。 */
const CCODE: Record<string, string> = {
  ALB: "阿尔巴尼亚",
  ALG: "阿尔及利亚",
  ARG: "阿根廷",
  ARM: "亚美尼亚",
  AUS: "澳大利亚",
  AUT: "奥地利",
  AZE: "阿塞拜疆",
  BAN: "孟加拉国",
  BEL: "比利时",
  BIH: "波黑",
  BLR: "白俄罗斯",
  BOL: "玻利维亚",
  BRA: "巴西",
  BUL: "保加利亚",
  CAN: "加拿大",
  CHI: "智利",
  CHN: "中国",
  COL: "哥伦比亚",
  CRC: "哥斯达黎加",
  CRO: "克罗地亚",
  CYP: "塞浦路斯",
  CZE: "捷克",
  DEN: "丹麦",
  ECU: "厄瓜多尔",
  EGY: "埃及",
  ENG: "英格兰",
  ESP: "西班牙",
  EST: "爱沙尼亚",
  FIN: "芬兰",
  FRA: "法国",
  FRO: "法罗群岛",
  GEO: "格鲁吉亚",
  GER: "德国",
  GHA: "加纳",
  GRE: "希腊",
  GUA: "危地马拉",
  HON: "洪都拉斯",
  HUN: "匈牙利",
  IDN: "印度尼西亚",
  IND: "印度",
  IRN: "伊朗",
  IRQ: "伊拉克",
  IRL: "爱尔兰",
  ISL: "冰岛",
  ISR: "以色列",
  ITA: "意大利",
  JPN: "日本",
  KAZ: "哈萨克斯坦",
  KOR: "韩国",
  KSA: "沙特阿拉伯",
  KUW: "科威特",
  LTU: "立陶宛",
  LUX: "卢森堡",
  LVA: "拉脱维亚",
  MAR: "摩洛哥",
  MAS: "马来西亚",
  MDA: "摩尔多瓦",
  MEX: "墨西哥",
  MKD: "北马其顿",
  MNE: "黑山",
  NED: "荷兰",
  NGA: "尼日利亚",
  NIR: "北爱尔兰",
  NOR: "挪威",
  NZL: "新西兰",
  PAN: "巴拿马",
  PAR: "巴拉圭",
  PER: "秘鲁",
  POL: "波兰",
  POR: "葡萄牙",
  QAT: "卡塔尔",
  ROU: "罗马尼亚",
  RSA: "南非",
  RUS: "俄罗斯",
  SCO: "苏格兰",
  SIN: "新加坡",
  SLV: "萨尔瓦多",
  SRB: "塞尔维亚",
  SUI: "瑞士",
  SVK: "斯洛伐克",
  SVN: "斯洛文尼亚",
  SWE: "瑞典",
  TAN: "坦桑尼亚",
  THA: "泰国",
  TUN: "突尼斯",
  TUR: "土耳其",
  UAE: "阿联酋",
  UKR: "乌克兰",
  URU: "乌拉圭",
  USA: "美国",
  UZB: "乌兹别克斯坦",
  VEN: "委内瑞拉",
  VIE: "越南",
  WAL: "威尔士",
  // 赛事 / 大洲
  INT: "国际",
  EUR: "欧洲",
  AFC: "亚洲",
  CAF: "非洲",
  CONCACAF: "中北美",
  CONMEBOL: "南美",
  OFC: "大洋洲",
  FIFA: "国际足联",
  UEFA: "欧足联",
};

/** 大小写不敏感索引：上游同一国家会写成 `Saint Vincent and The Grenadines`
 *  / `Saint Vincent and the Grenadines`，逐条登记别名太脆，统一按小写兜底。 */
const COUNTRY_CI: Record<string, string> = {};
for (const [k, v] of Object.entries(COUNTRY)) COUNTRY_CI[k.toLowerCase()] = v;

/**
 * 中文 → 英文反查（同一条目有多个英文别名时取最先登记的一个）。
 * 搜索 / 跳转等场景需要由中文国家名换回上游英文名时用。
 */
export const COUNTRIES_ZH: Record<string, string> = {};
for (const [en, zh] of Object.entries(COUNTRY)) {
  if (zh !== en && !COUNTRIES_ZH[zh]) COUNTRIES_ZH[zh] = en;
}

/** 供脚本统计用：词典条目数（不含 CCODE）。 */
export const ZH_COUNTRY_COUNT = Object.keys(COUNTRY).length;

export function zhCountry(name: string | undefined, lang?: string): string {
  if (!name || lang === "en") return name ?? "";
  const n = name.trim();
  const direct = COUNTRY[n];
  if (direct) return direct;
  const ci = COUNTRY_CI[n.toLowerCase()];
  if (ci) return ci;

  // 青年队 / 女足后缀：`France U21`、`Korea Republic (W)`
  const suffix = n.match(/^(.*?)\s*(?:\((?:W|Women)\)|\bU-?(\d{2}))$/i);
  if (suffix) {
    const key = suffix[1].trim();
    const base = COUNTRY[key] ?? COUNTRY_CI[key.toLowerCase()];
    if (base) return `${base}${suffix[2] ? `U${suffix[2]}` : "女足"}`;
  }

  // `Bosnia and Herzegovina` ↔ `Bosnia & Herzegovina` 之类的连接词差异
  const alt = n.replace(/\s+and\s+/gi, " & ");
  if (COUNTRY[alt] ?? COUNTRY_CI[alt.toLowerCase()]) return COUNTRY[alt] ?? COUNTRY_CI[alt.toLowerCase()];
  const alt2 = n.replace(/\s*&\s*/g, " and ");
  return COUNTRY[alt2] ?? COUNTRY_CI[alt2.toLowerCase()] ?? n;
}

/** 三字码 → 中文；未知码原样返回（如 `INT` 未收录时不会变成空串）。 */
export function zhCcode(code: string | undefined, lang?: string): string {
  if (!code || lang === "en") return code ?? "";
  return CCODE[code.toUpperCase()] ?? code;
}
/** 国家名或三字码 → 中文：`Japan` / `JPN` / `ENG` 都能处理。 */
export function zhCountryOrCode(value: string | undefined, lang?: string): string {
  if (!value || lang === "en") return value ?? "";
  const byName = zhCountry(value, lang);
  if (byName !== value) return byName;
  return zhCcode(value, lang);
}
