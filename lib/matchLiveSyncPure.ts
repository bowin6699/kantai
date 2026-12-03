/**
 * 比赛详情「静默补刷」的纯函数层（Round 37.5 / G1+G4+G5）。
 *
 * 背景：`components/match/MatchLiveSync.tsx` 需要两件与 React/Next 无关的判定：
 *   1. **内容指纹**：补刷回来一份 matchDetails 后，只有「状态 / 开球 / 比分 / 分钟」
 *      真的变了才值得 `router.refresh()`，避免无意义重渲染；
 *   2. **下一次轮询间隔**：终态不再轮询；开球前 15 分钟才进入高频窗口；开球后
 *      2 分钟内若上游还停在「未开赛」（状态滞后），用 5s 快速重试；其余档位 25s。
 *
 * 本文件不 import 任何 Next / React / DB / Date.now / Math.random：
 * 输入完全由调用方注入，输出只由输入决定 —— 便于在 `node --experimental-strip-types`
 * 下做纯断言单测（`scripts/test-live-sync.mjs`）。
 */

/** 指纹规则版本号：格式改动必须 +1，避免调用方把两版字符串当成同一份数据。 */
export const MATCH_FINGERPRINT_VERSION = "mls-v1";

/** 缺值固定占位符（不得用时间戳/随机数填充缺值）。 */
export const FINGERPRINT_MISSING = "-";

/** 常规轮询间隔：进行中 / 开球窗口内 / 状态滞后超过 2 分钟。 */
export const LIVE_POLL_MS = 25_000;
/** 开球后 0–2 分钟内仍 !started 的快速重试间隔。 */
export const LATE_RETRY_MS = 5_000;
/** 开球后「未开赛」快速重试窗口（2 分钟）。 */
export const LATE_RETRY_WINDOW_MS = 2 * 60_000;
/** 开球前多久进入高频轮询窗口（15 分钟）。 */
export const PRE_KICKOFF_LEAD_MS = 15 * 60_000;
/** `setTimeout` 可接受的最大延迟（32 位有符号整数上限，防止溢出变成立即触发）。 */
export const MAX_TIMER_MS = 2_147_483_647;

/** 归一化后的直播状态集合。 */
export const NORMALIZED_LIVE_STATUSES = [
  "LIVE",
  "HT",
  "FT",
  "AET",
  "PEN",
  "CANCELLED",
  "POSTPONED",
  "NOT_STARTED",
  "OTHER",
] as const;

/** 归一化后的状态枚举。 */
export type NormalizedLiveStatus = (typeof NORMALIZED_LIVE_STATUSES)[number];

/** 终态：比赛已结束，比分不再变化（FT/AET/PEN）。 */
export const FINAL_LIVE_STATUSES: ReadonlySet<NormalizedLiveStatus> = new Set<NormalizedLiveStatus>([
  "FT",
  "AET",
  "PEN",
]);

/** 无需继续轮询的状态：终态 + 取消/改期。 */
export const NO_POLL_LIVE_STATUSES: ReadonlySet<NormalizedLiveStatus> =
  new Set<NormalizedLiveStatus>(["FT", "AET", "PEN", "CANCELLED", "POSTPONED"]);

/** 进行中状态（LIVE/HT）：必须按 25s 心跳。 */
export const IN_PLAY_LIVE_STATUSES: ReadonlySet<NormalizedLiveStatus> = new Set<NormalizedLiveStatus>([
  "LIVE",
  "HT",
]);

/**
 * 把上游/DB 里可能出现的状态写法归一化成固定枚举（大小写、空格、`_`、`-`、`.` 均忽略）。
 *
 * 兼容示例：
 *   - `LIVE` / `live` / `InPlay` / `in-play` → `LIVE`
 *   - `HT` / `Half-time` / `Half Time` → `HT`
 *   - `FT` / `Finished` / `Full-Time` → `FT`
 *   - `AET` / `After Extra Time` → `AET`
 *   - `PEN` / `Penalty Shootout` / `shootout` → `PEN`
 *   - `CANCELLED` / `Canceled` / `CANC` / `Abandoned` → `CANCELLED`
 *   - `POSTPONED` → `POSTPONED`
 *   - `NS` / `NotStarted` / `Not Started` / `Scheduled` / `Timed` / 空值 → `NOT_STARTED`
 *   - 其余未知写法 → `OTHER`
 */
export function normalizeLiveStatus(status?: string | null): NormalizedLiveStatus {
  const s = String(status ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s._-]+/g, "");

  if (!s) return "NOT_STARTED";

  switch (s) {
    case "LIVE":
    case "INPLAY":
    case "INPROGRESS":
    case "PLAYING":
      return "LIVE";
    case "HT":
    case "HALFTIME":
    case "HALF":
      return "HT";
    case "FT":
    case "FULLTIME":
    case "FINISHED":
      return "FT";
    case "AET":
    case "AFTEREXTRATIME":
      return "AET";
    case "PEN":
    case "PENALTIES":
    case "PENALTYSHOOTOUT":
    case "SHOOTOUT":
      return "PEN";
    case "CANCELLED":
    case "CANCELED":
    case "CANC":
    case "ABANDONED":
      return "CANCELLED";
    case "POSTPONED":
    case "POSTPONEMENT":
      return "POSTPONED";
    case "NS":
    case "NOTSTARTED":
    case "SCHEDULED":
    case "TIMED":
    case "UPCOMING":
      return "NOT_STARTED";
    default:
      return "OTHER";
  }
}

/** 指纹入参：所有字段允许缺省，缺省一律走固定占位符。 */
export interface MatchFingerprintInput {
  status?: string | null;
  started?: boolean | null;
  finished?: boolean | null;
  homeScore?: number | string | null;
  awayScore?: number | string | null;
  minuteText?: string | null;
}

function formatBool(v: boolean | null | undefined): string {
  if (v === true) return "1";
  if (v === false) return "0";
  return FINGERPRINT_MISSING;
}

function formatScore(v: number | string | null | undefined): string {
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : FINGERPRINT_MISSING;
  if (typeof v === "string") {
    const t = v.trim();
    return t ? t : FINGERPRINT_MISSING;
  }
  return FINGERPRINT_MISSING;
}

function formatMinuteText(v: string | null | undefined): string {
  if (typeof v !== "string") return FINGERPRINT_MISSING;
  const t = v.trim();
  return t ? t : FINGERPRINT_MISSING;
}

function formatStatus(v: string | null | undefined): string {
  if (v === null || v === undefined) return FINGERPRINT_MISSING;
  const t = v.trim();
  if (!t) return FINGERPRINT_MISSING;
  // 用归一化状态，避免 "LIVE"/"live"/"InPlay" 这类写法抖动触发无意义刷新。
  return normalizeLiveStatus(t);
}

/**
 * 计算一份「内容指纹」：稳定、可比较的字符串，用于判断补刷前后数据是否真的变化。
 *
 * 规则：
 *   - 固定字段顺序与分隔符，同一输入永远得到同一字符串；
 *   - 只包含 status / started / finished / 双方比分 / 分钟文案，**不含时间戳、随机数**；
 *   - 缺值（null/undefined/空串/NaN）统一用 `"-"`；
 *   - status 走 `normalizeLiveStatus`，大小写/别名变化不再触发刷新。
 */
export function computeMatchFingerprint(input: MatchFingerprintInput): string {
  return [
    MATCH_FINGERPRINT_VERSION,
    `status=${formatStatus(input.status)}`,
    `started=${formatBool(input.started)}`,
    `finished=${formatBool(input.finished)}`,
    `home=${formatScore(input.homeScore)}`,
    `away=${formatScore(input.awayScore)}`,
    `minute=${formatMinuteText(input.minuteText)}`,
  ].join("|");
}

/** 轮询间隔入参。`now` 与 `kickoffMs` 都是 epoch 毫秒，便于测试注入。 */
export interface NextPollDelayInput {
  now: number;
  kickoffMs: number;
  started?: boolean | null;
  finished?: boolean | null;
  status?: string | null;
}

/**
 * 硬夹断：把任意计算出的延迟收敛到 `[5000, 2147483647]` 的整数。
 *
 * 规则（task Round 37.5）：
 *   - 非有限值（NaN/±Infinity）或 `< 5000` → 25000（宁可慢，不可疯狂重试）；
 *   - 超过 `MAX_TIMER_MS` → 2147483647（避免 setTimeout 溢出后立即触发）。
 *
 * 单独导出便于单测覆盖「硬夹断」本身（其余分支只会产出 5000/25000）。
 */
export function clampPollDelayMs(delayMs: number): number {
  if (!Number.isFinite(delayMs) || delayMs < LATE_RETRY_MS) return LIVE_POLL_MS;
  return Math.min(Math.floor(delayMs), MAX_TIMER_MS);
}

/**
 * 计算下一次静默补刷的延迟（毫秒）；`null` 表示**不要轮询**。
 *
 * 判定顺序（前面的规则优先）：
 *   1. 终态：`finished === true` 或 status 归一为 FT/AET/PEN/CANCELLED/POSTPONED → `null`；
 *   2. kickoffMs 非法（!Number.isFinite，含缺失/空串解析失败）→ 25000；
 *   3. `now` 非法（!Number.isFinite）→ 25000（防御，不产出 NaN）；
 *   4. `now < kickoffMs - 15min` → `null`（还早，调用方可在窗口边界再唤醒）；
 *   5. 开球前 15 分钟窗口内（含边界）→ 25000；
 *   6. 直播中（status LIVE/HT）→ 25000；
 *   7. 开球后 0–2 分钟且 !started（上游状态滞后）→ 5000；
 *   8. 开球后 >2 分钟且 !started → 25000；
 *   9. started 且未 finished → 25000；
 *   10. 其余异常组合（如未 started 但时间/状态矛盾）→ NaN → 硬夹断成 25000。
 */
export function computeNextPollDelayMs(input: NextPollDelayInput): number | null {
  const status = normalizeLiveStatus(input.status);
  const started = input.started === true;
  const finished = input.finished === true;

  // 1) 终态：已完赛 / 取消 / 改期 —— 完全不轮询（保住「完赛秒开」）。
  if (finished || NO_POLL_LIVE_STATUSES.has(status)) return null;

  // 2) 开球时间不可用：退化为 25s 慢心跳，绝不产出 NaN。
  if (!Number.isFinite(input.kickoffMs)) return LIVE_POLL_MS;

  // 3) now 不可用：同样退化，避免 NaN 传播进 setTimeout。
  if (!Number.isFinite(input.now)) return LIVE_POLL_MS;

  const now = input.now;
  const kickoffMs = input.kickoffMs;

  // 4) 已开赛 / 中场：无论开球字段是否异常（甚至偏到未来），都保持 25s 心跳。
  //    必须放在「距开球还早 → null」之前：否则数据不一致时成功路径会 null → 停表断链。
  if (started || IN_PLAY_LIVE_STATUSES.has(status)) return LIVE_POLL_MS;

  // 5) 距开球还早（>15min）：不轮询，由调用方在窗口边界再排队。
  if (now < kickoffMs - PRE_KICKOFF_LEAD_MS) return null;

  // 5)+6) 已进入开球窗口 / 已经开赛：25s 心跳。
  if (now < kickoffMs) return LIVE_POLL_MS;

  // 7)-9) 开球之后：上游说 started 就正常 25s；没 started 则前 2 分钟 5s 快重试。
  let delayMs: number = Number.NaN;
  if (now <= kickoffMs + LATE_RETRY_WINDOW_MS) {
    delayMs = started ? LIVE_POLL_MS : LATE_RETRY_MS;
  } else if (!started) {
    // 过了快速重试窗口仍未 started：上游状态可能严重滞后，降频到 25s 慢慢等。
    delayMs = LIVE_POLL_MS;
  } else {
    // started 且未 finished：正常直播心跳。
    delayMs = LIVE_POLL_MS;
  }

  return clampPollDelayMs(delayMs);
}
