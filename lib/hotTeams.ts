/**
 * Round 41-B：热门球队「每日摘要」预翻译预热。
 *
 * 背景：摘要翻译从「逐段独立请求」改成「整批上下文翻译」后（Round 41-A），
 * 球队页首访未命中仍要等 `after()` 后台补译 + ISR / nginx 缓存窗口，期间页面
 * 露英文。这里在 cron 调用的 `/api/news/prefetch` 尾部，按热门球队列表提前把
 * `overview.newsSummary.items` 的英文摘要整批翻译并写进 `news_zh`，把「首访
 * 露英文」压缩到「摘要刚更新且还没轮到预热」的窄区间。
 *
 * 约定：
 * - 只做预热：fetch 非 2xx / 超时 / JSON 解析失败 / 翻译失败都吞掉，绝不 throw；
 * - 有硬预算：cron 总超时 100s，默认只给 12s，且每次请求都按剩余预算收缩超时，
 *   避免最后一个队在预算边缘拖出十几秒；
 * - 与球队页共用 `readSummaryCache` / `translateSummaries` / `summaryId`，缓存
 *   命中即零请求，不会重复翻译，也不会绕过「严格当前版本」的缓存校验。
 */

import type { TeamPayloadData } from "@/components/team/types";

import { FM_ORIGIN, UA } from "./fotmob";
import { signedHeaders } from "./fotmobXmas";
import { buildTeamSummaryContext } from "./summaryContext";
import { readSummaryCache, summaryId, translateSummaries } from "./translate";

/**
 * 热门球队 id（FotMob team id，2026-12 用 `signedHeaders()` 逐一实探确认，
 * 均存在且 `overview.newsSummary.items` 有 3 条）。
 *
 * 顺序即预热优先级：英超/西甲/意甲/德甲的传统热门在前，其余按需补充。
 * 只放确认过 id 的球队——错 id 在 FotMob 会返回 200 空对象，浪费预算。
 */
export const HOT_TEAM_IDS: number[] = [
  8456, // Manchester City
  9825, // Arsenal
  8633, // Real Madrid
  8636, // Inter
  9823, // Bayern München
  9885, // Juventus
  8586, // Tottenham Hotspur
  10260, // Manchester United
  8650, // Liverpool
  8455, // Chelsea
  10261, // Newcastle United
  8634, // Barcelona
];

/** 预热统计；字段全部单调累加，异常路径只加 `failed`。 */
export interface PrewarmStats {
  /** 实际开始处理的球队数（含失败的球队）。 */
  teams: number;
  /** 检查的摘要段数（每队最多 3 段，按 `summaryId` 去重后计数）。 */
  checked: number;
  /** 「当前版本」缓存未命中的段数。 */
  missing: number;
  /** 本轮翻译返回的段数（翻译已成功但可能没写进库）。 */
  translated: number;
  /** 翻译后确认已落 `news_zh` 的段数（用于区分「翻了但没写进去」）。 */
  wrote: number;
  /** 处理失败的球队数（网络/超时/非 2xx/JSON 异常等）。 */
  failed: number;
  elapsedMs: number;
  /** `FM_PREWARM=0` 时整体关闭。 */
  disabled?: boolean;
}

/** 每队最多取几条摘要：上游「每日摘要」固定 3 条，留出上限防止 payload 变胖。 */
const MAX_SUMMARIES_PER_TEAM = 3;
/** 球队 JSON 单请求硬上限（与 `lib/fotmob.ts` 的 FM 请求超时一致）。 */
const TEAM_FETCH_TIMEOUT_MS = 9_000;
/** 整批摘要翻译超时；`translateSummaries` 内部会夹在 1s–60s。 */
const TRANSLATE_TIMEOUT_MS = 8_000;
/** 预算尾部只剩几毫秒时，仍给一次极短请求的机会（而不是负超时直接炸）。 */
const MIN_REQUEST_TIMEOUT_MS = 500;
/** 默认预算：cron 总超时 100s，新闻预取之后最多再占 12s。 */
const DEFAULT_BUDGET_MS = 12_000;
/** 默认并发：3 个球队同时预热（每队 1 次 fetch + 至多 1 次翻译）。 */
const DEFAULT_CONCURRENCY = 3;
/** 并发上限：再高只会同时压上游/翻译通道，预算内也翻不了几队。 */
const MAX_CONCURRENCY = 5;

function teamUrl(teamId: number): string {
  return `${FM_ORIGIN}/api/data/teams?id=${teamId}`;
}

/** 取 payload 的英文摘要：最多 3 条、trim 后非空、按 `summaryId` 去重。 */
function summaryTexts(payload: TeamPayloadData | null | undefined): string[] {
  const items = payload?.overview?.newsSummary?.items;
  if (!Array.isArray(items)) return [];

  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (out.length >= MAX_SUMMARIES_PER_TEAM) break;
    const text = typeof item?.summary === "string" ? item.summary.trim() : "";
    if (!text) continue;
    const id = summaryId(text);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(text);
  }
  return out;
}

/**
 * 拉一个球队的 payload（只取摘要所需字段，不 import `fm()` 的页面兜底逻辑）。
 * 上游对未知 id 返回 200 空对象，这里视为「没有摘要」而不是失败。
 */
async function fetchTeamPayload(
  teamId: number,
  timeoutMs: number,
): Promise<TeamPayloadData | null> {
  const url = teamUrl(teamId);
  const headers: Record<string, string> = {
    "User-Agent": UA,
    Accept: "application/json, text/plain, */*",
    Referer: `${FM_ORIGIN}/`,
    ...(await signedHeaders(url)),
  };
  const res = await fetch(url, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(Math.max(MIN_REQUEST_TIMEOUT_MS, Math.floor(timeoutMs))),
  });
  if (!res.ok) throw new Error(`team ${teamId}: HTTP ${res.status}`);
  return (await res.json()) as TeamPayloadData | null;
}

/**
 * 预热单个球队；任何异常都在这里吃掉并只记 `failed`。
 *
 * `remainingMs` 是本次预热的总剩余预算：fetch 与翻译的超时都按它收缩，
 * 保证预算边缘的球队不会把整个 cron 请求拖过 100s。
 */
async function prewarmOneTeam(
  teamId: number,
  remainingMs: number,
  stats: PrewarmStats,
): Promise<void> {
  stats.teams += 1;
  const startedAt = Date.now();
  try {
    const payload = await fetchTeamPayload(
      teamId,
      Math.min(TEAM_FETCH_TIMEOUT_MS, remainingMs),
    );
    if (!payload?.details?.name) return; // 未知 id / 空 payload：无摘要可预热

    const texts = summaryTexts(payload);
    stats.checked += texts.length;
    if (texts.length === 0) return;

    const entries = texts.map((text) => ({ id: summaryId(text), text }));
    const hit = readSummaryCache(entries.map((entry) => entry.id));
    const missing = entries.filter((entry) => !hit.has(entry.id));
    stats.missing += missing.length;
    if (missing.length === 0) return;

    const leftMs = Math.max(0, remainingMs - (Date.now() - startedAt));
    const zh = await translateSummaries(missing, buildTeamSummaryContext(payload), {
      timeoutMs: Math.min(TRANSLATE_TIMEOUT_MS, Math.max(1_000, leftMs)),
      // 硬 deadline：单队内「智谱整批 + 一次修订 + B 站 3 段」的总耗时不能突破剩余预算。
      deadlineMs: Date.now() + leftMs,
    });
    stats.translated += zh.size;

    // 复读缓存确认是否真的落库（写库失败时 translateSummaries 仍会返回译文）。
    stats.wrote += readSummaryCache(missing.map((entry) => entry.id)).size;
  } catch {
    stats.failed += 1;
  }
}

/**
 * 预热热门球队的每日摘要。
 *
 * - `FM_PREWARM=0`：整体关闭，返回 `disabled: true` 的全零统计；
 * - 默认按 `HOT_TEAM_IDS` 顺序、3 并发推进；每领一个新队前检查预算，
 *   超过 `budgetMs` 立即停止（已在飞的请求不会再领新队）；
 * - 任何失败只让 `failed` +1，函数本身永不抛错。
 */
export async function prewarmTeamSummaries(opts: {
  budgetMs?: number;
  teamIds?: number[];
  concurrency?: number;
} = {}): Promise<PrewarmStats> {
  const start = Date.now();
  const stats: PrewarmStats = {
    teams: 0,
    checked: 0,
    missing: 0,
    translated: 0,
    wrote: 0,
    failed: 0,
    elapsedMs: 0,
  };

  if (process.env.FM_PREWARM === "0") {
    return { ...stats, disabled: true };
  }

  const budgetMs =
    typeof opts.budgetMs === "number" && Number.isFinite(opts.budgetMs) && opts.budgetMs > 0
      ? opts.budgetMs
      : DEFAULT_BUDGET_MS;
  const concurrency =
    typeof opts.concurrency === "number" && Number.isFinite(opts.concurrency) && opts.concurrency >= 1
      ? Math.min(Math.floor(opts.concurrency), MAX_CONCURRENCY)
      : DEFAULT_CONCURRENCY;

  // 防御异常输入：只接受正整数 id，去重但保持 HOT_TEAM_IDS 的先后顺序。
  const queue: number[] = [];
  for (const teamId of opts.teamIds ?? HOT_TEAM_IDS) {
    if (!Number.isInteger(teamId) || teamId <= 0 || queue.includes(teamId)) continue;
    queue.push(teamId);
  }

  // 停顿式并发池：等价于按 concurrency 分片，但预算耗尽后不再领新队。
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    for (;;) {
      if (Date.now() - start >= budgetMs) return;
      const index = cursor;
      cursor += 1;
      if (index >= queue.length) return;
      await prewarmOneTeam(queue[index], budgetMs - (Date.now() - start), stats);
    }
  });
  await Promise.all(workers);

  stats.elapsedMs = Date.now() - start;
  return stats;
}
