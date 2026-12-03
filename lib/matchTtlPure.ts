/**
 * 比赛详情 TTL 的**纯函数**部分：不依赖 DB / Next runtime，便于单元测试。
 *
 * 背景（Round 37 只读排查结论）：
 *   - 详情页此前是 ISR（`revalidate = 30`），过期后 Next 会「先返回旧页、后台再生成」；
 *     低流量场次可能吐出十几分钟前的赛前快照（实测 76' vs 上游 90'）。
 *   - `lib/matchIngest.ts` 往 SQLite 写的是大写 `"LIVE"`，而旧代码判 `"live"`，
 *     导致直播场次的 20s 短 TTL 分支永不命中（实际走了 30s）。
 *   - 开球前后 15 分钟是状态最容易滞后的窗口（`started` 还停在上一次抓取），
 *     必须压到 20s，避免「刚开球点进详情页却显示未开赛」。
 *
 * Round 37.5（G6）修复：消除「开球后 150 分钟」悬崖。
 *   - 旧实现在 `kickoff + 2.5h` 之后把所有非终态一律退回 1800s；但补时/加时/伤停
 *     会让 LIVE 踢过 150 分钟，HT（中场）又被旧归一化漏成 OTHER —— 直播中的
 *     详情页会突然 30 分钟不刷新（恰是用户感知「卡住」的形态）。
 *   - 现规则：LIVE / HT 无论距开球多久恒 20s；已到预定开球时间但状态仍 NS
 *     （典型：推迟开球）在开球后 0–240 分钟内同样 20s，之后才平滑回落到
 *     300s（240–720min）/600s（>720min）。档位理由见 `matchDetailsRevalidateFor()`。
 *
 * 这里只做「状态 + 开球时间 → 秒数」的映射，DB 查询与微缓存在 `lib/matchTtl.ts`。
 */

/** 进行中：比分/事件/分钟必须实时。HT（中场休息）同样走此档。 */
export const MATCH_DETAILS_LIVE_REVALIDATE = 20;
/** 已完赛：Round 30 起 6h（比分/统计/阵容/事件全部定格）。 */
export const MATCH_DETAILS_FINISHED_REVALIDATE = 21_600;
/** 取消/改期：元信息后期仍可能被上游修正，保留 30min 心跳。 */
export const MATCH_DETAILS_CANCELLED_REVALIDATE = 1_800;
/** 本地库里还没有这场（刚开的新赛程）：先短一点。 */
export const MATCH_DETAILS_UNKNOWN_REVALIDATE = 120;
/** 开球前这个窗口内必须走最快档（秒：20s）。 */
export const MATCH_DETAILS_KICKOFF_WINDOW_MS = 15 * 60_000;

/**
 * 已过预定开球但仍未开赛（典型：推迟开球，DB 状态还停在 NS）的「按进行中追更」窗口：
 * 开球后 0–240 分钟（4h）内一律 20s —— 比赛随时可能开踢，必须尽快看到 started。
 */
export const MATCH_DETAILS_POSTPONED_WINDOW_MS = 240 * 60_000;
/**
 * 推迟后仍未开赛的平滑回落上限：240–720min → 300s；超过 720min（12h）认为
 * 当天基本不会再踢了 → 600s。两档都保留心跳，防上游事后补推「已开赛/改期」。
 */
export const MATCH_DETAILS_POSTPONED_SLOW_MS = 720 * 60_000;
/** 推迟 240–720min 档（秒）：仍保留 5min 心跳。 */
export const MATCH_DETAILS_POSTPONED_REVALIDATE = 300;
/** 推迟 >720min 档（秒）：当天基本作废，10min 心跳足够。 */
export const MATCH_DETAILS_POSTPONED_STALE_REVALIDATE = 600;

/** 归一化后的状态键；`LIVE` 覆盖 HT/中场（对取数节奏而言都是「进行中」）。 */
export type MatchStatusKey = "LIVE" | "FT" | "CANCELLED" | "NS" | "OTHER";

/**
 * 把上游/DB 里可能出现的各种状态写法归一化成固定枚举。
 *
 * 兼容：`"LIVE"` / `"live"` / `"InPlay"`、`"FT"` / `"AET"` / `"PEN"` / `"Finished"`、
 * `"CANCELLED"` / `"CANC"`、`"NS"` / `"NotStarted"` / `"Scheduled"`。
 *
 * Round 37.5：`HT` / `HalfTime` / `Half-time` / `Half time` / `H/T` 分别是
 * `lib/matchIngest.ts` 可能写入的中场状态（上游 `status.reason.short`），属于
 * **进行中**。这里直接归一到 `LIVE`（而不是新增枚举值），保证所有已有
 * 「LIVE 即进行中」的调用处（详情页 revalidate、进程内 SWR TTL）无需改动
 * 就自动把中场当进行中处理。
 */
export function normalizeMatchStatus(status?: string | null): MatchStatusKey {
  const s = String(status ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, "");
  if (!s) return "NS";
  if (s === "LIVE" || s === "INPLAY") return "LIVE";
  // 中场休息也是进行中：绝不能归成 OTHER（旧 bug：HT 走 OTHER 后按开球时长退化成长缓存）。
  if (s === "HT" || s === "HALFTIME" || s === "H/T") return "LIVE";
  if (s === "FT" || s === "AET" || s === "PEN" || s === "FINISHED") return "FT";
  // 上游 reason.short 的真实写法（Round 37.5 Review 实证）：
  //   AW = Awarded（判负/判胜，视同完赛）；CAN/AB = Cancelled/Abandoned；
  //   PP = Postponed（改期）：按「本场不会再有数据更新」处理，走取消档 30min 心跳。
  if (s === "AW" || s === "AWARDED") return "FT";
  if (
    s === "CANCELLED" ||
    s === "CANCELED" ||
    s === "CANC" ||
    s === "CAN" ||
    s === "ABANDONED" ||
    s === "AB"
  ) {
    return "CANCELLED";
  }
  // 完整单词 "Postponed" 保持 OTHER（走平滑回落档），只有上游真实短码 PP 走取消档。
  if (s === "PP") return "CANCELLED";
  if (s === "NS" || s === "NOTSTARTED" || s === "SCHEDULED") return "NS";
  return "OTHER";
}

/**
 * 单场比赛详情的取数节奏（秒）。
 *
 * @param status    本地 DB（或上游）状态字符串，大小写不敏感
 * @param kickoffMs 开球时间（epoch ms），未知传 null
 * @param now       便于测试注入的当前时间
 */
export function matchDetailsRevalidateFor(
  status: string | null | undefined,
  kickoffMs: number | null,
  now: number = Date.now(),
): number {
  const key = normalizeMatchStatus(status);

  // 进行中（LIVE / HT / InPlay …）：只要未到终态，无论距开球多久一律 20s。
  // 补时、加时、伤停、暂停后恢复都可能让一场球踢过 2.5h；绝不能按开球时长退化。
  if (key === "LIVE") return MATCH_DETAILS_LIVE_REVALIDATE;
  if (key === "FT") return MATCH_DETAILS_FINISHED_REVALIDATE;
  if (key === "CANCELLED") return MATCH_DETAILS_CANCELLED_REVALIDATE;
  // 状态非终态但开球时间未知：短心跳，等下一次 ingest 补上开球时间。
  if (kickoffMs === null || !Number.isFinite(kickoffMs)) return MATCH_DETAILS_UNKNOWN_REVALIDATE;

  const delta = kickoffMs - now;

  // ---- 开球前（delta > 0）：按临近程度分级，Round 37 规则保持不变 ----
  if (delta > 0) {
    // 开球前 15min 内：首发/伤停/开球时间可能随时变，最快档。
    if (delta <= MATCH_DETAILS_KICKOFF_WINDOW_MS) return MATCH_DETAILS_LIVE_REVALIDATE;
    if (delta > 3 * 3_600_000) return 1_800; // 开赛前 3h 以上：只有赔率/伤停这类慢变数据
    if (delta > 30 * 60_000) return 600; // 开赛前 30min–3h
    return 60; // 开赛前 15–30min（>15min 已被上面的窗口分支接住）
  }

  // ---- 已过预定开球（delta <= 0）但状态仍未到终态：Round 37.5 起无 150min 悬崖 ----
  // 旧实现开球 2.5h 后把任何非终态一律退回 1800s：LIVE 一旦进入补时/加时就直接
  // 触发；推迟开球（NS）也会在 2.5h 后突然长缓存 —— 现按「越久越可能踢完/不踢」
  // 平滑回落，而不是断崖：
  //   0–240min     → 20s   （随时可能开踢，必须最早发现 started；含推迟开球）
  //   240–720min   → 300s  （4–12h：保留 5min 心跳，防上游补推状态/改期）
  //   >720min      → 600s  （12h 以上：当天基本作废，10min 心跳足够）
  // NS 之外的非终态（Postponed / OTHER 等）也走同一档，避免在别的状态上再留悬崖。
  const elapsed = -delta;
  if (elapsed <= MATCH_DETAILS_POSTPONED_WINDOW_MS) return MATCH_DETAILS_LIVE_REVALIDATE;
  if (elapsed <= MATCH_DETAILS_POSTPONED_SLOW_MS) return MATCH_DETAILS_POSTPONED_REVALIDATE;
  return MATCH_DETAILS_POSTPONED_STALE_REVALIDATE;
}

/**
 * 进程内 SWR 缓存用的 TTL（毫秒）：与取数节奏同档，但给一个 5s 下限，
 * 避免 20s 档在内存里过期太快导致每个请求都回源。
 */
export function matchDetailsTtlMs(
  status: string | null | undefined,
  kickoffMs: number | null,
  now: number = Date.now(),
): number {
  return Math.max(5_000, matchDetailsRevalidateFor(status, kickoffMs, now) * 1_000);
}
