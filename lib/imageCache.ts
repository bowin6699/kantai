/**
 * On-disk cache for FotMob images served through `/api/img`.
 *
 *   GET /api/img?u=<encodeURIComponent(https://images.fotmob.com/…png)>
 *
 * Only https URLs on `fotmob.com` (or a subdomain) are accepted. The first
 * request downloads the image with a browser-like UA/Referer, validates the
 * content type (image/*) and size (≤ 5 MB), then writes it atomically to
 * `.data/img/<sha256(url)>.<ext>`. Subsequent requests within the 7-day TTL are
 * served from disk. Concurrent requests for the same URL share one download.
 *
 * `localImage()` is the client-safe half of this module: it only does string
 * work, so components can import it without pulling Node built-ins into the
 * browser bundle. Cache code obtains `node:fs/promises` lazily through
 * `process.getBuiltinModule()` for the same reason.
 */

/** Directory (relative to the project root) where images are stored. */
export const IMAGE_CACHE_DIR = ".data/img";

/** Cache entry lifetime: 7 days. */
export const IMAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Hard cap on a downloaded image: 5 MiB. */
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** Upstream request timeout. */
export const IMAGE_FETCH_TIMEOUT_MS = 10_000;

/** Browser cache policy for a successful response. */
export const IMAGE_CACHE_CONTROL = "public, max-age=604800, immutable";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REFERER = "https://www.fotmob.com/";

/** Bare host plus the documented CDN hosts. Subdomains are allowed as well. */
const FOTMOB_HOSTS = new Set(["fotmob.com", "www.fotmob.com", "images.fotmob.com"]);
const FOTMOB_SUFFIX = ".fotmob.com";

/**
 * 新闻封面来自 fotmob 的内容合作方（Sports Illustrated / Perform 的图库），
 * 上游 /api/news 直接下发 `https://images.performgroup.com/...`、
 * `https://images2.minutemediacdn.com/...`。这些图在国内直连常常超时/裂图，
 * 同样走本站代理 + 磁盘缓存，顺手也能吃到 403 占位图逻辑。
 */
const PARTNER_IMAGE_HOSTS = new Set(["images.performgroup.com"]);
const PARTNER_IMAGE_SUFFIXES = [".performgroup.com", ".minutemediacdn.com", ".sinaimg.cn"];

const KNOWN_EXTS = ["webp", "png", "jpg", "svg", "bin"] as const;
type CacheExt = (typeof KNOWN_EXTS)[number];

const CONTENT_TYPE_BY_EXT: Readonly<Record<CacheExt, string>> = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  svg: "image/svg+xml",
  bin: "application/octet-stream",
};

export interface CachedImage {
  /** Image bytes, ready to be used as a Response body. */
  body: ArrayBuffer;
  /** Content-Type reported by the upstream (stored verbatim). */
  contentType: string;
  /** Byte length of `body`. */
  size: number;
  /** True when this request was served from an existing, unexpired file. */
  cached: boolean;
  /** Absolute path of the cached file. */
  filePath: string;
}

/** Thrown when the URL is not an allowed FotMob https URL. */
export class InvalidImageUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidImageUrlError";
  }
}

/** Thrown when the upstream fetch/validation fails. */
export class UpstreamImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpstreamImageError";
  }
}

/* ------------------------------- URL helpers ----------------------------- */

/** True for absolute https URLs on `fotmob.com` or one of its subdomains. */
export function isCacheableImageUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return (
    FOTMOB_HOSTS.has(host) ||
    host.endsWith(FOTMOB_SUFFIX) ||
    PARTNER_IMAGE_HOSTS.has(host) ||
    PARTNER_IMAGE_SUFFIXES.some((suffix) => host.endsWith(suffix))
  );
}

/**
 * Turn a FotMob image URL into a same-origin proxy URL.
 *
 * Relative sources (`/icon.svg`), data URLs and non-FotMob absolute URLs are
 * returned unchanged — the proxy only accepts FotMob https URLs, so rewriting
 * anything else would just produce a 400.
 */
export function localImage(src: string | null | undefined): string {
  if (!src) return "";
  if (!isCacheableImageUrl(src)) return src;
  return `/api/img?u=${encodeURIComponent(src)}`;
}

function assertCacheableImageUrl(raw: string): string {
  if (!isCacheableImageUrl(raw)) {
    throw new InvalidImageUrlError(`not an allowed FotMob https URL: ${raw.slice(0, 200)}`);
  }
  return new URL(raw).toString();
}

/* ------------------------------- fs plumbing ----------------------------- */

type FsPromises = typeof import("node:fs/promises");

let fsPromise: FsPromises | null = null;

/**
 * Lazily load `node:fs/promises`. A static import would make this module (and
 * therefore `localImage`) unusable from client components.
 */
function fs(): FsPromises {
  if (fsPromise) return fsPromise;
  const getBuiltinModule = (
    process as NodeJS.Process & { getBuiltinModule?: (id: string) => unknown }
  ).getBuiltinModule;
  if (typeof getBuiltinModule !== "function") {
    throw new Error("imageCache requires Node.js >= 22.3 (process.getBuiltinModule)");
  }
  fsPromise = getBuiltinModule.call(process, "node:fs/promises") as FsPromises;
  return fsPromise;
}

function cacheDir(): string {
  return `${process.cwd()}/${IMAGE_CACHE_DIR}`;
}

function imagePath(hash: string, ext: CacheExt): string {
  return `${cacheDir()}/${hash}.${ext}`;
}

function metaPath(hash: string): string {
  return `${cacheDir()}/${hash}.json`;
}

function tmpPathFor(target: string): string {
  const nonce = Math.random().toString(36).slice(2, 8);
  return `${target}.${process.pid}.${Date.now().toString(36)}.${nonce}.tmp`;
}

function extForContentType(mediaType: string): CacheExt {
  if (mediaType === "image/webp") return "webp";
  if (mediaType === "image/png") return "png";
  if (mediaType === "image/jpeg") return "jpg";
  if (mediaType === "image/svg+xml") return "svg";
  return "bin";
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/* --------------------------------- cache --------------------------------- */

interface CacheMeta {
  v: 1;
  url: string;
  contentType: string;
  ext: CacheExt;
  fetchedAt: number;
}

function isCacheExt(value: unknown): value is CacheExt {
  return typeof value === "string" && (KNOWN_EXTS as readonly string[]).includes(value);
}

function parseMeta(text: string): CacheMeta | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const meta = value as Record<string, unknown>;
  if (
    meta.v !== 1 ||
    typeof meta.url !== "string" ||
    typeof meta.contentType !== "string" ||
    !isCacheExt(meta.ext) ||
    typeof meta.fetchedAt !== "number"
  ) {
    return null;
  }
  return {
    v: 1,
    url: meta.url,
    contentType: meta.contentType,
    ext: meta.ext,
    fetchedAt: meta.fetchedAt,
  };
}

async function readText(path: string): Promise<string | null> {
  try {
    return await fs().readFile(path, "utf8");
  } catch {
    return null;
  }
}

async function statFile(path: string) {
  try {
    return await fs().stat(path);
  } catch {
    return null;
  }
}

/** Copy bytes into a standalone ArrayBuffer (Response accepts that as BodyInit). */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function readFromDisk(path: string, contentType: string): Promise<CachedImage | null> {
  const stat = await statFile(path);
  if (!stat || !stat.isFile()) return null;
  if (stat.size <= 0 || stat.size > IMAGE_MAX_BYTES) return null;
  if (Date.now() - stat.mtimeMs > IMAGE_TTL_MS) return null;
  const file = await fs().readFile(path);
  return {
    body: toArrayBuffer(file),
    contentType,
    size: file.byteLength,
    cached: true,
    filePath: path,
  };
}

async function readCache(url: string, hash: string): Promise<CachedImage | null> {
  const dir = cacheDir();

  // Normal path: metadata written alongside the image tells us the exact
  // content type (needed for `bin`, where the extension carries no type).
  const rawMeta = await readText(metaPath(hash));
  if (rawMeta) {
    const meta = parseMeta(rawMeta);
    if (meta && meta.url === url) {
      const hit = await readFromDisk(`${dir}/${hash}.${meta.ext}`, meta.contentType);
      if (hit) return hit;
    }
  }

  // Fallback for legacy/copied cache files that have no metadata sidecar.
  for (const ext of KNOWN_EXTS) {
    const hit = await readFromDisk(`${dir}/${hash}.${ext}`, CONTENT_TYPE_BY_EXT[ext]);
    if (hit) return hit;
  }
  return null;
}

/* -------------------------------- fetching ------------------------------- */

async function readBodyCapped(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > IMAGE_MAX_BYTES) {
    throw new UpstreamImageError(`body too large (${declared} bytes)`);
  }

  if (!res.body) {
    const body = new Uint8Array(await res.arrayBuffer());
    if (body.byteLength > IMAGE_MAX_BYTES) {
      throw new UpstreamImageError(`body too large (> ${IMAGE_MAX_BYTES} bytes)`);
    }
    return body;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    total += value.byteLength;
    if (total > IMAGE_MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new UpstreamImageError(`body too large (> ${IMAGE_MAX_BYTES} bytes)`);
    }
    chunks.push(value);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function downloadAndStore(url: string, hash: string): Promise<CachedImage> {
  const dir = cacheDir();
  await fs().mkdir(dir, { recursive: true });

  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
        Referer: REFERER,
        "Accept-Language": "en-US,en;q=0.9",
      },
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new UpstreamImageError(`timeout after ${IMAGE_FETCH_TIMEOUT_MS} ms`);
    }
    throw new UpstreamImageError(
      `fetch failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!res.ok) {
    throw new UpstreamImageError(`upstream responded ${res.status}`);
  }

  // Redirects are followed, but they must stay inside the FotMob domain.
  if (res.url && !isCacheableImageUrl(res.url)) {
    throw new UpstreamImageError(`redirected to a disallowed URL: ${res.url}`);
  }

  const contentType = (res.headers.get("content-type") ?? "").trim();
  const mediaType = contentType.split(";")[0].trim().toLowerCase();
  if (!mediaType.startsWith("image/")) {
    throw new UpstreamImageError(`unexpected content-type "${contentType || "(none)"}"`);
  }

  const ext = extForContentType(mediaType);
  const body = await readBodyCapped(res);
  if (body.byteLength === 0) {
    throw new UpstreamImageError("empty response body");
  }

  const finalPath = imagePath(hash, ext);
  const finalMetaPath = metaPath(hash);
  const meta: CacheMeta = { v: 1, url, contentType, ext, fetchedAt: Date.now() };
  const imageTmp = tmpPathFor(finalPath);
  const metaTmp = tmpPathFor(finalMetaPath);

  try {
    await fs().writeFile(imageTmp, body);
    await fs().writeFile(metaTmp, JSON.stringify(meta), "utf8");
    await fs().rename(imageTmp, finalPath);
    await fs().rename(metaTmp, finalMetaPath);
  } catch (error) {
    await Promise.allSettled([
      fs().rm(imageTmp, { force: true }),
      fs().rm(metaTmp, { force: true }),
    ]);
    throw error;
  }

  // The upstream content type can change between refreshes (png -> webp);
  // drop any stale variant so one URL keeps exactly one cached file.
  await Promise.allSettled(
    KNOWN_EXTS.filter((other) => other !== ext).map((other) =>
      fs().rm(`${dir}/${hash}.${other}`, { force: true }),
    ),
  );

  return { body: toArrayBuffer(body), contentType, size: body.byteLength, cached: false, filePath: finalPath };
}

/**
 * In-process dedupe: at most one download per URL at a time. Entries are
 * removed when the download settles, whether it succeeds or fails.
 */
const inFlight = new Map<string, Promise<CachedImage>>();

/**
 * Return the cached image for `url`, downloading it on a miss/expiry.
 *
 * @throws InvalidImageUrlError for non-FotMob / non-https URLs.
 * @throws UpstreamImageError when the upstream request or its payload is bad.
 */
export async function fetchAndCache(raw: string): Promise<CachedImage> {
  const url = assertCacheableImageUrl(raw);
  const hash = await sha256Hex(url);

  const cached = await readCache(url, hash);
  if (cached) return cached;

  const running = inFlight.get(url);
  if (running) {
    const shared = await running;
    // The bytes were downloaded once for both callers; no second file write.
    return { ...shared, cached: true };
  }

  const task: Promise<CachedImage> = downloadAndStore(url, hash).finally(() => {
    inFlight.delete(url);
  });
  inFlight.set(url, task);
  return task;
}