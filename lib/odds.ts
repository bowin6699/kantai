/**
 * 赔率换算工具（纯函数，无 Node 依赖，服务端 / 客户端都能 import）。
 *
 * 数据源事实：ESPN（DraftKings / Bet 365 等 bookmaker）下发的是**美式赔率**：
 *   `" +450"`、`"-175"`、`320` 这种。页面要展示小数赔率，还要算隐含概率。
 *
 * 三套表示法：
 *  - 美式赔率（American / moneyline）：正数 = 下注 100 的净盈利（+450 → 押 100 赢 450）；
 *    负数 = 要盈利 100 所需的本金（-175 → 押 175 赢 100）。
 *  - 小数赔率（decimal / European）：含本金的返还倍数（1.57 = 押 1 收回 1.57）。
 *    换算：正 → 1 + m / 100；负 → 1 + 100 / |m|。
 *  - 隐含概率（implied probability）：1 / 小数赔率。三项相加通常 >100%，
 *    多出来的部分就是水位（vig / overround）；展示前要归一到 100%。
 */

export interface DecimalOdds {
  home: number | null;
  draw: number | null;
  away: number | null;
}

export interface ImpliedProbabilities {
  /** 百分比，三项之和恰为 100（前提是三项都有值）。 */
  home: number | null;
  draw: number | null;
  away: number | null;
}

const roundTo = (value: number, digits: number): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/**
 * 美式赔率 → 小数赔率（含本金）。
 *
 * 支持 `"+450"` / `"-175"` / `450` / `-175` / `"EVEN"` 等写法。
 * 非法输入（空、0、-50、+50 这类绝对值 < 100 的无符号数）返回 null。
 */
export function americanToDecimal(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;

  if (typeof value === "number") {
    if (!Number.isFinite(value) || value === 0) return null;
    if (value >= 100) return roundTo(1 + value / 100, 4);
    if (value <= -100) return roundTo(1 + 100 / -value, 4);
    return null;
  }

  const raw = value.trim().replace(/\s+/g, "");
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === "even" || lower === "ev" || lower === "evens") return 2;

  const m = /^([+-]?)(\d+(?:\.\d+)?)$/.exec(raw);
  if (!m) return null;
  const n = Number(m[2]);
  if (!Number.isFinite(n) || n <= 0) return null;

  // 无符号时按惯例猜：>=100 是正赔率（+450），<100 视为负赔率（-150）。
  const sign = m[1];
  if (sign === "+" || (sign === "" && n >= 100)) {
    if (n < 100) return null;
    return roundTo(1 + n / 100, 4);
  }
  if (n < 100) return null;
  return roundTo(1 + 100 / n, 4);
}

/** 小数赔率 → 隐含概率（0–1，未去水位）。无效值返回 null。 */
export function decimalToImplied(decimal: number | null | undefined): number | null {
  if (decimal === null || decimal === undefined) return null;
  if (!Number.isFinite(decimal) || decimal <= 1) return null;
  return 1 / decimal;
}

/**
 * 三项小数赔率 → 隐含概率（百分比），去掉水位、归一到 100%。
 *
 * 常见赛前盘：主胜 2.10 / 平局 3.40 / 客胜 3.60
 *   → 1/2.10 + 1/3.40 + 1/3.60 ≈ 1.048（水位 4.8%）
 *   → 归一后 45.5% / 28.1% / 26.5%（四舍五入后把误差补给占比最大的一项，保证和为 100）。
 *
 * 缺项（例如无平局的淘汰赛）时只对存在的项归一化，缺项返回 null。
 */
export function normalizeImplied(odds: DecimalOdds): ImpliedProbabilities {
  const keys = ["home", "draw", "away"] as const;
  const raw: Partial<Record<(typeof keys)[number], number>> = {};
  for (const key of keys) {
    const p = decimalToImplied(odds[key]);
    if (p !== null) raw[key] = p;
  }
  const present = keys.filter((key) => raw[key] !== undefined);
  const sum = present.reduce((acc, key) => acc + (raw[key] as number), 0);
  if (!present.length || sum <= 0) return { home: null, draw: null, away: null };

  // 先取到 0.1% 精度，再把舍入误差补给占比最大的一项，保证三项和恰好 100.0。
  const tenths: Partial<Record<(typeof keys)[number], number>> = {};
  let totalTenths = 0;
  for (const key of present) {
    const t = Math.round(((raw[key] as number) / sum) * 1000);
    tenths[key] = t;
    totalTenths += t;
  }
  const largest = present.reduce((a, key) =>
    (raw[key] as number) > (raw[a] as number) ? key : a,
  );
  tenths[largest] = (tenths[largest] as number) + (1000 - totalTenths);

  return {
    home: tenths.home === undefined ? null : roundTo(tenths.home / 10, 1),
    draw: tenths.draw === undefined ? null : roundTo(tenths.draw / 10, 1),
    away: tenths.away === undefined ? null : roundTo(tenths.away / 10, 1),
  };
}

/** 小数赔率四舍五入到指定位数（API 输出统一 2 位）。 */
export function roundDecimal(decimal: number | null | undefined, digits = 2): number | null {
  if (decimal === null || decimal === undefined || !Number.isFinite(decimal)) return null;
  return roundTo(decimal, digits);
}

/** 展示用小数赔率，固定两位（1.6666 → "1.67"）；无值返回破折号。 */
export function fmtDecimal(decimal: number | null | undefined, digits = 2): string {
  if (decimal === null || decimal === undefined || !Number.isFinite(decimal)) return "—";
  return decimal.toFixed(digits);
}

/** 展示用百分比（45.4545 → "45.5%"）；无值返回破折号。 */
export function fmtPercent(percent: number | null | undefined, digits = 1): string {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return "—";
  return `${percent.toFixed(digits)}%`;
}
