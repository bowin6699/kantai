/**
 * 相对时间（中文 / 英文）。
 *
 * 之前每个组件各写一份 `ago()`，英文模式下会漏出「3 小时前」。
 * 统一走这里，`lang === "en"` 时输出 `3h ago`，并把日期换成英文月份缩写。
 */

export type RelLang = "zh" | "en";

const EN_MONTH = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export function relTime(iso: string | undefined | null, now: number, lang: string = "zh"): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t) || now <= 0) return "";
  const mins = Math.max(0, Math.floor((now - t) / 60000));
  const en = lang === "en";

  if (mins < 1) return en ? "just now" : "刚刚";
  if (mins < 60) return en ? `${mins}m ago` : `${mins} 分钟前`;
  const h = Math.floor(mins / 60);
  if (h < 24) return en ? `${h}h ago` : `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 7) return en ? `${d}d ago` : `${d} 天前`;
  const date = new Date(iso);
  return en
    ? `${EN_MONTH[date.getMonth()]} ${date.getDate()}`
    : `${date.getMonth() + 1}月${date.getDate()}日`;
}
