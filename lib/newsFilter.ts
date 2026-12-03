/**
 * 新闻源可达性过滤。
 *
 * 站点部署在国内服务器上，部分外媒域名无法直连（BBC 返回 000、
 * The Analyst 被 Cloudflare 403），这些条目的正文无法抓取，点开只能降级。
 * 与其让用户看到打不开的新闻，不如在列表层就过滤掉。
 *
 * 可通过 `NEWS_BLOCKED_HOSTS`（逗号分隔）覆盖，默认即下面这份实测名单。
 */
const DEFAULT_BLOCKED = [
  "bbc.co.uk",
  "bbc.com",
  "theanalyst.com",
];

function normaliseHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

const BLOCKED: Set<string> = new Set(
  (process.env.NEWS_BLOCKED_HOSTS ?? DEFAULT_BLOCKED.join(","))
    .split(",")
    .map((h) => normaliseHost(h.trim()))
    .filter(Boolean),
);

type NewsLike = { page?: { url?: string } };

export function newsItemHost(item: NewsLike): string {
  const raw = item.page?.url?.trim();
  if (!raw) return "";
  try {
    const url = /^https?:\/\//i.test(raw) ? new URL(raw) : new URL(`https://www.fotmob.com${raw.startsWith("/") ? "" : "/"}${raw}`);
    return normaliseHost(url.host);
  } catch {
    return "";
  }
}

/** 上游相对路径（fotmob 站内新闻）视为可达。 */
export function isReachableNewsItem(item: NewsLike): boolean {
  const host = newsItemHost(item);
  if (!host) return true;
  return !BLOCKED.has(host);
}
