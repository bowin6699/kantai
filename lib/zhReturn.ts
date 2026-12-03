/**
 * 上游伤病「预计复出」文本中文化。
 *
 * FotMob 的 `unavailability.expectedReturn` 是英文自由文本，实测有三类：
 *   - "Late November 2026"  → "2026年11月下旬"
 *   - "Unknown"             → "未知"
 *   - "24 December 2026"    → "2026年12月24日"
 * 另有球员页 `expectedReturnFallback` 可能是 "Early March 2026" 一类。
 * 认不出来的原样返回，避免把英文猜成错误的中文。
 */

const MONTHS: Record<string, string> = {
  january: "1月",
  february: "2月",
  march: "3月",
  april: "4月",
  may: "5月",
  june: "6月",
  july: "7月",
  august: "8月",
  september: "9月",
  october: "10月",
  november: "11月",
  december: "12月",
};

const PARTS: Record<string, string> = {
  early: "上旬",
  mid: "中旬",
  late: "下旬",
};

export function zhExpectedReturn(raw?: string | null, lang: "zh" | "en" = "zh"): string {
  const s = (raw || "").trim();
  if (!s) return "";
  if (lang === "en") return s;

  if (/^unknown$/i.test(s)) return "未知";

  // "Late November 2026" / "Early March 2027"
  const m1 = s.match(/^(early|mid|late)\s+([A-Za-z]+)\s+(\d{4})$/i);
  if (m1) {
    const mo = MONTHS[m1[2].toLowerCase()];
    if (mo) return `${m1[3]}年${mo}${PARTS[m1[1].toLowerCase()]}`;
  }

  // "24 December 2026"
  const m2 = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (m2) {
    const mo = MONTHS[m2[2].toLowerCase()];
    if (mo) return `${m2[3]}年${mo}${Number(m2[1])}日`;
  }

  // "December 2026"
  const m3 = s.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (m3) {
    const mo = MONTHS[m3[1].toLowerCase()];
    if (mo) return `${m3[2]}年${mo}`;
  }

  return s;
}
