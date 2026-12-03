/**
 * FIFA 三字码 → 国旗 emoji。
 *
 * 上游 `allLeagues` 用的是 FIFA 三字码（ALB/ARG/…），而国旗 emoji 需要 ISO 3166-1
 * 两位码。这里只收本站实际会出现的国家/地区（allLeagues 的 94 个 + 常见补充），
 * 查不到时返回空串，由调用方决定是否渲染（不显示比显示白旗更干净）。
 *
 * 英/苏/威尔士/北爱尔兰没有独立 emoji，统一用 🇬🇧。
 */
const ISO2: Record<string, string> = {
  ALB: "AL", ALG: "DZ", ARG: "AR", ARM: "AM", AUS: "AU", AUT: "AT", AZE: "AZ",
  BAN: "BD", BLR: "BY", BEL: "BE", BOL: "BO", BIH: "BA", BRA: "BR", BUL: "BG",
  CAN: "CA", CHI: "CL", CHN: "CN", COL: "CO", CRC: "CR", CRO: "HR", CYP: "CY",
  CZE: "CZ", DEN: "DK", ECU: "EC", EGY: "EG", SLV: "SV", ENG: "GB", EST: "EE",
  FRO: "FO", FIN: "FI", FRA: "FR", GEO: "GE", GER: "DE", GHA: "GH", GRE: "GR",
  GUA: "GT", HON: "HN", HUN: "HU", ISL: "IS", IND: "IN", IDN: "ID", IRN: "IR",
  IRQ: "IQ", IRL: "IE", ISR: "IL", ITA: "IT", JPN: "JP", KAZ: "KZ", KUW: "KW",
  LVA: "LV", LTU: "LT", LUX: "LU", MKD: "MK", MAS: "MY", MEX: "MX", MDA: "MD",
  MNE: "ME", MAR: "MA", NED: "NL", NZL: "NZ", NGA: "NG", NIR: "GB", NOR: "NO",
  PAN: "PA", PAR: "PY", PER: "PE", POL: "PL", POR: "PT", QAT: "QA", ROU: "RO",
  RUS: "RU", KSA: "SA", SCO: "GB", SRB: "RS", SIN: "SG", SVK: "SK", SVN: "SI",
  RSA: "ZA", KOR: "KR", ESP: "ES", SWE: "SE", SUI: "CH", TAN: "TZ", THA: "TH",
  TUN: "TN", TUR: "TR", UKR: "UA", UAE: "AE", USA: "US", URU: "UY", UZB: "UZ",
  VEN: "VE", VIE: "VN", WAL: "GB",
  /* 常见补充（比赛分组/球队页可能用到） */
  NED2: "NL", CIV: "CI", CMR: "CM", SEN: "SN", MLI: "ML", GAB: "GA", ANG: "AO",
  ZAM: "ZM", UGA: "UG", KEN: "KE", ETH: "ET", SUD: "SD", LBY: "LY", JOR: "JO",
  LBN: "LB", SYR: "SY", OMA: "OM", BHR: "BH", YEM: "YE", AFG: "AF", PAK: "PK",
  SRI: "LK", NEP: "NP", MYA: "MM", CAM: "KH", LAO: "LA", PHI: "PH", TPE: "TW",
  HKG: "HK", MAC: "MO", PRK: "KP", MGL: "MN", TJK: "TJ", TKM: "TM", KGZ: "KG",
  CUB: "CU", JAM: "JM", HAI: "HT", TRI: "TT", PUR: "PR", DOM: "DO", PAN2: "PA",
  GUA2: "GT", CRC2: "CR", BAH: "BS", BAR: "BB", GUY: "GY", SUR: "SR", ECU2: "EC",
  FIN2: "FI", IRL2: "IE", SCO2: "GB", WLS: "GB",
};

/** FIFA 三字码 → 国旗 emoji；未知返回空串。 */
export function flagEmoji(code: string | undefined | null): string {
  const key = (code ?? "").trim().toUpperCase();
  if (!key) return "";
  const iso = ISO2[key];
  if (!iso || !/^[A-Z]{2}$/.test(iso)) return "";
  return String.fromCodePoint(...[...iso].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}
