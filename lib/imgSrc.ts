/**
 * 远端图片 → 同源代理地址。
 *
 * 为什么不直接用 `localImage()`：那个在 `lib/imageCache.ts` 里，依赖 `node:fs`，
 * 一旦被客户端组件 import 就会把 node 内置模块打进浏览器包。这里只做一次
 * 纯字符串判断，服务端/客户端都能用。
 *
 * 代理侧（`/api/img?u=`）负责：磁盘缓存、7 天浏览器缓存、上游 403/404 时回中性占位图。
 * 放行主机必须与 `lib/imageCache.ts` 的 `FOTMOB_HOSTS` / `PARTNER_IMAGE_HOSTS` 保持一致，
 * 否则代理会 400、浏览器拿到裂图。不在放行名单里的（例如 fotmob 转来的 BBC 图床
 * `ichef.bbci.co.uk`）直接返回空串，让调用方的占位兜底接管——国内本来也访问不到。
 */
const ALLOWED_HOSTS = new Set(["fotmob.com", "www.fotmob.com", "images.fotmob.com", "images.performgroup.com"]);
const ALLOWED_SUFFIXES = [".fotmob.com", ".performgroup.com", ".minutemediacdn.com", ".sinaimg.cn"];

function isProxyable(src: string): boolean {
  let host: string;
  try {
    host = new URL(src).hostname.toLowerCase();
  } catch {
    return false;
  }
  return ALLOWED_HOSTS.has(host) || ALLOWED_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function remoteImg(src?: string | null): string {
  if (!src) return "";
  if (!/^https?:\/\//i.test(src)) return src;
  if (!isProxyable(src)) return "";
  return `/api/img?u=${encodeURIComponent(src)}`;
}
