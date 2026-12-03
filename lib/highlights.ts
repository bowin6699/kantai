/**
 * 比赛集锦（高光视频）查询的公共契约。
 *
 * 由 `lib/sources/hoofoot.ts` 实现，`/api/highlights` 与比赛详情页共用，
 * UI 组件只依赖这些类型，避免抓取层与展示层互相绑定。
 */
export type HighlightSource = "hoofoot";

/** 查询入参：只用比赛详情页已有的字段，避免额外请求上游。 */
export type HighlightQuery = {
  /** 上游比赛 id（数字） */
  matchId: number | string;
  /** 主队英文全名（用于标准化匹配） */
  homeName: string;
  /** 客队英文全名（用于标准化匹配） */
  awayName: string;
  /** 开球时间（ISO 或 `YYYY-MM-DD HH:mm:ss`），用于日期 ±1 天容错 */
  utcTime?: string | null;
  /** 仅已结束的比赛才查集锦 */
  finished: boolean;
  /** 联赛/杯赛英文名，可选，用于提升匹配准确度 */
  leagueName?: string | null;
};

/** 统一返回结构（用户契约，禁止增删字段名）。 */
export type HighlightResult = {
  matched: boolean;
  title?: string;
  /** 无广告可直接内嵌时的播放地址（iframe / 视频源） */
  embedUrl?: string;
  /** hoofoot.net 对应集锦原页链接（兜底或来源跳转） */
  pageUrl?: string;
  thumbnailUrl?: string;
  source: HighlightSource;
};

export const NO_HIGHLIGHT: HighlightResult = {
  matched: false,
  source: "hoofoot",
};

export function isMatchedHighlight(
  value: HighlightResult | null | undefined,
): value is HighlightResult & { matched: true } {
  return Boolean(value && value.matched && (value.embedUrl || value.pageUrl));
}

/* ------------------------------------------------------------------ *
 * 站内播放（Round 25）：从 Hoofoot 详情页的 `data-token="r2:<videoId>"`
 * 按钮解析出视频 id，再拼成 Cloudflare Worker 代理的 HLS 地址，交给前端
 * hls.js 播放。类型放在这里，抓取层（`lib/sources/hoofootStream.ts`）、
 * `/api/highlights/stream` 与 UI 共用同一份契约。
 * ------------------------------------------------------------------ */

/** 一个可选清晰度 / 解说版本：`masterUrl` 是 Worker 代理的 HLS 主播放列表。 */
export type HighlightStreamVariant = {
  /** 详情页按钮文案（已清洗成大写），如 `EXT` / `S-EXT` / `SH` */
  label: string;
  /** hoofoot 详情页 `data-token="r2:<videoId>"` 里的视频 id */
  videoId: string;
  /** `${NEXT_PUBLIC_HL_PROXY_BASE}/videos/<videoId>/master.m3u8` */
  masterUrl: string;
};

/**
 * 站内播放解析结果（`ok:false` 时 `reason` 是稳定的机器可读原因，不是给用户看的文案）。
 *
 * `reason` 当前取值：`bad_page_url`（不是 hoofoot 详情页）、`no_proxy`
 * （未配置 Worker 代理）、`fetch_failed`（详情页两次抓取都失败）、`no_video`
 * （详情页没有视频按钮）、`no_playable_variant`（解析出的版本在 Worker 上全部
 * 明确 404/410）。失败原因都不写负缓存。
 */
export type HighlightStreamResult =
  | {
      ok: true;
      /** 选中的首选版本（英文完整集锦优先），同时也是 `variants[0]` */
      preferred: HighlightStreamVariant;
      /** 全部可选版本，`preferred` 在最前 */
      variants: HighlightStreamVariant[];
      /** 是否命中本地 SQLite 缓存（命中时本轮没有再请求 hoofoot） */
      cached: boolean;
    }
  | {
      ok: false;
      reason: string;
      /** 仅 `no_playable_variant` 时附带：解析出的全部版本（已按优先级排序），供排障 / 前端兜底展示 */
      variants?: HighlightStreamVariant[];
    };
