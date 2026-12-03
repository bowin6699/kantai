/**
 * 本地镜像时间戳格式化 —— 纯函数，无副作用，便于离线单测。
 *
 * 为什么需要：SQLite 里 `matches.updated_at` 是**毫秒**时间戳（例如
 * 1795794259563），而 LocalMatch 旧代码又乘了一次 1000，显示成 6/15、11/16
 * 这种离谱日期。这里按数值量级自动识别毫秒/秒，统一按北京时间（Asia/Shanghai）
 * 输出，与页面原有的 `toLocaleString("zh-CN", …)` 展示格式保持一致。
 */

/** 大于该值视为毫秒时间戳，否则视为秒（秒级时间戳约 1e9，毫秒约 1.7e12）。 */
const MILLISECOND_THRESHOLD = 1e12;

const LOCALE = "zh-CN";
const TIME_ZONE = "Asia/Shanghai";

/**
 * 把本地镜像的 `updated_at`（毫秒/秒时间戳，number/string/bigint）格式化成
 * 「月/日 时:分」（北京时间）。非法值（null/undefined/非有限数/≤0/无法解析）
 * 统一返回「未知」，任何异常也回退「未知」，绝不抛错。
 */
export function formatLocalMirrorUpdatedAt(
  value: number | string | bigint | null | undefined,
): string {
  try {
    if (value === null || value === undefined) return "未知";
    const raw = Number(value);
    if (!Number.isFinite(raw) || raw <= 0) return "未知";
    const ms = raw > MILLISECOND_THRESHOLD ? raw : raw * 1000;
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return "未知";
    return date.toLocaleString(LOCALE, {
      timeZone: TIME_ZONE,
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "未知";
  }
}
