/**
 * 全站统计数值格式化。
 *
 * 之前每个组件各写一份：
 * - 球员页 `statValueText` 只处理 percent/fraction，其余原样输出（`104685.2` 没千分位、没单位）；
 * - 联赛榜单 `formatBoardValue` 只处理 fraction，`131,540` 与 `128,644.9` 小数位不一致；
 * - 联赛数据榜 `formatValue` 用「公里 / 公里/时」，另一处又是 `104685.2` 米。
 * 这里按上游 `statFormat`（number / fraction / percent / meter / kph / currency）
 * 统一成一套：千分位、固定小数位、明确单位。
 */

const GROUPED = (n: number, digits: number): string => {
  const safe = Math.min(Math.max(digits, 0), 4);
  const [intPart, decPart] = n.toFixed(safe).split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart ? `${grouped}.${decPart}` : grouped;
};

/** 无意义的小数位去掉：2.50 → 2.5、21.00 → 21。 */
const trimNumber = (n: number, digits: number): string => String(Number(n.toFixed(digits)));

/** 需要「分钟」单位的上游字段。 */
const MINUTE_KEYS = new Set([
  "minutes_played",
  "minutes",
  "time_played",
  "minutes_played_uppercase",
  // 联赛数据榜的上游字段名是缩写形式（/api/league-stats 的 stat=mins_played）
  "mins_played",
  "mins",
  "minutes_played_total",
]);

export interface StatLike {
  statFormat?: string | null;
  statValue?: string | number | null;
  per90?: number | null;
  localizedTitleId?: string | null;
  fractions?: number | null;
}

function pick(raw: StatLike, mode: "total" | "per90"): number | null {
  if (mode === "per90") {
    const n = Number(raw.per90);
    if (Number.isFinite(n)) return n;
  }
  const n = Number(String(raw.statValue ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/**
 * 按 statFormat 输出带单位、带千分位、小数位一致的值。
 * @param mode total = 总数值；per90 = 每 90 分钟
 */
export function formatStat(value: StatLike, mode: "total" | "per90" = "total"): string {
  const format = (value.statFormat ?? "").toLowerCase();
  const key = (value.localizedTitleId ?? "").toLowerCase();
  const digitsOpt = typeof value.fractions === "number" ? value.fractions : undefined;
  const n = pick(value, mode);
  if (n === null) return "—";

  switch (format) {
    case "percent":
      return `${trimNumber(n, mode === "total" ? 1 : 2)}%`;
    case "fraction":
      return trimNumber(n, digitsOpt ?? 2);
    case "meter":
      // 跑动距离：≥1km 用 km + 1 位小数，小距离保留 m
      return Math.abs(n) >= 1000
        ? `${trimNumber(n / 1000, digitsOpt ?? 1)} km`
        : `${GROUPED(n, digitsOpt ?? 0)} m`;
    case "kph":
      return `${trimNumber(n, digitsOpt ?? 1)} km/h`;
    case "currency": {
      // 身价统一大写简写：€159.3M / €70M / €689K
      const abs = Math.abs(n);
      if (abs >= 1e9) return `€${trimNumber(n / 1e9, 2)}B`;
      if (abs >= 1e6) return `€${trimNumber(n / 1e6, 1)}M`;
      if (abs >= 1e3) return `€${trimNumber(n / 1e3, 1)}K`;
      return `€${GROUPED(n, 0)}`;
    }
    case "number":
      if (MINUTE_KEYS.has(key)) return `${GROUPED(n, 0)} 分钟`;
      if (mode === "per90" && !Number.isInteger(n)) return trimNumber(n, 2);
      return GROUPED(n, Number.isInteger(n) ? 0 : digitsOpt ?? 1);
    default:
      if (Number.isInteger(n)) return GROUPED(n, 0);
      return trimNumber(n, digitsOpt ?? 2);
  }
}

/** 榜单/表格用的紧凑版：不显示「分钟」这类冗长单位，其余同 formatStat。 */
export function formatStatCompact(
  raw: string | number,
  format?: string,
  key?: string,
): string {
  return formatStat({ statValue: raw, statFormat: format, localizedTitleId: key });
}
