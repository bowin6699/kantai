"use client";

/**
 * 比赛详情页的「静默补刷」守卫（Round 37 / 37.5）。
 *
 * 背景：详情页此前是 ISR（revalidate=30），过期后 Next 先返回旧页、后台再生成；
 * 低流量场次会吐出十几分钟前的赛前快照 —— 用户刚开球点进来却看到「未开赛」。
 * 服务端改成 force-dynamic 之后，本组件负责兜住三件事：
 *
 *   1. **内容指纹（G1）**：开球窗口内静默轮询 BFF，只有 status / started / finished /
 *      比分 / 分钟真的变了才 `router.refresh()` —— 比分、分钟、进球事件、红牌、
 *      ShotMap 都跟着刷新；无变化则保持 DOM 不动，避免无意义重渲染。
 *   2. **稳定单循环（G3）**：续排只靠 `timerRef` + `finally`，**不依赖 props 变化的
 *      effect 重跑来续命**。即使 `router.refresh()` 回来的 props 和上次一模一样、
 *      或者本次 fetch 失败，也会在 `finally` 里重新排下一次；只有卸载或终态才停表。
 *   3. **安全调度（G4/G5）**：间隔计算全部走 `lib/matchLiveSyncPure.ts` 的纯函数，
 *      `kickoffIso` 缺失/非法时回落 25s，绝不产生 `setTimeout(NaN)=0` 的死循环；
 *      开球前 15 分钟外不发请求、窗口内 25s、开球后 2 分钟内未开赛 5s 快重试。
 *
 * 已完赛（FT/AET/PEN）场次 **零定时器零请求**，保住 Round 30 的「完赛秒开」。
 * Round 37.5 Review 加固：每次 effect-run 有独立 runId + AbortController ——
 * 同一组件实例切换 matchId（/match/A → /match/B）时，旧 run 的在飞请求会被 abort，
 * 也不可能再抢走新 run 的定时器。
 *
 * 所有 setState 都发生在异步回调里（effect 体内只做调度），避免
 * `react-hooks/set-state-in-effect` 规则报错。
 */

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import {
  clampPollDelayMs,
  LIVE_POLL_MS,
  MAX_TIMER_MS,
  PRE_KICKOFF_LEAD_MS,
  computeMatchFingerprint,
  computeNextPollDelayMs,
  normalizeLiveStatus,
} from "@/lib/matchLiveSyncPure";

/** 回到前台 / bfcache 恢复后，距离上次同步不足该值时不再补刷（防抖）。 */
const VISIBLE_MIN_GAP_MS = 8_000;
/** 单次轮询请求超时（上游最坏 9s，这里略短，失败后按阶段退避）。 */
const FETCH_TIMEOUT_MS = 8_000;
/** 首屏挂载后第一次校对的延迟（只排一次，避免挂载瞬间与 SSR 重复请求）。 */
const INITIAL_TICK_DELAY_MS = 800;

type Props = {
  matchId: string;
  /** ISO 开球时间（`header.status.utcTime`，缺失时用 `general.matchTimeUTCDate` 兜底） */
  kickoffIso?: string | null;
  started: boolean;
  finished: boolean;
  /**
   * 服务端用同一套 `computeMatchFingerprint()` 算好的首屏内容指纹（G1）。
   * 用于开球窗口内的「无变化不刷新」判定；缺失时退化为服务端未提供指纹。
   */
  initialFingerprint?: string | null;
};

type PolledStatus = {
  started?: boolean | null;
  finished?: boolean | null;
  cancelled?: boolean | null;
  reason?: { short?: string | null } | null;
  liveTime?: { short?: string | null } | null;
};

type PolledDetail = {
  header?: {
    teams?: { score?: number | string | null }[] | null;
    status?: PolledStatus | null;
  } | null;
};

/** 终态判定：返回 true 表示比赛已结束/取消/改期，调用方应停表。 */
function isTerminalStatus(
  statusShort: string | null | undefined,
  st: PolledStatus | null | undefined,
): boolean {
  if (st?.finished || st?.cancelled) return true;
  const normalized = normalizeLiveStatus(statusShort);
  return (
    normalized === "FT" ||
    normalized === "AET" ||
    normalized === "PEN" ||
    normalized === "CANCELLED" ||
    normalized === "POSTPONED"
  );
}

export function MatchLiveSync({
  matchId,
  kickoffIso,
  started,
  finished,
  initialFingerprint,
}: Props) {
  const router = useRouter();
  const { lang } = useI18n();
  const [late, setLate] = useState(false);

  const fingerprintRef = useRef<string | null>(initialFingerprint ?? null);
  const startedRef = useRef(started);
  const finishedRef = useRef(finished);
  const kickoffRef = useRef<number>(
    kickoffIso ? Date.parse(kickoffIso) : Number.NaN,
  );
  /** effect-run 代号：每次 mount/matchId 变化 +1，旧 run 的所有回调据此失效。 */
  const runIdRef = useRef(0);

  // 用 effect 同步 props → ref（渲染期写 ref 会被 react-hooks/refs 规则拦住）。
  useEffect(() => {
    startedRef.current = started;
  }, [started]);
  useEffect(() => {
    finishedRef.current = finished;
  }, [finished]);
  useEffect(() => {
    const ms = kickoffIso ? Date.parse(kickoffIso) : Number.NaN;
    kickoffRef.current = Number.isFinite(ms) ? ms : Number.NaN;
  }, [kickoffIso]);
  useEffect(() => {
    // 服务端刷新后若给出新的首屏指纹，采纳它作为下一次比较的基准。
    if (initialFingerprint) fingerprintRef.current = initialFingerprint;
  }, [initialFingerprint]);

  useEffect(() => {
    // 本次 run 立即挂上代号；上一个 run 的定时器/在飞请求随即全部失效。
    runIdRef.current += 1;
    const runId = runIdRef.current;

    // FT 秒开红线：已完赛零定时器、零请求、零监听。
    if (finishedRef.current) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    let inFlight = false;
    let lastSync = 0;
    let stopped = false;

    const isActive = () => !stopped && runIdRef.current === runId;

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const stop = () => {
      stopped = true;
      clearTimer();
    };

    /** 「睡到某个时间点再校一次」用的唤醒定时器：允许 <5s 的短等待。 */
    const scheduleWake = (delayMs: number) => {
      if (!isActive()) return;
      clearTimer();
      const raw = Number.isFinite(delayMs) ? delayMs : LIVE_POLL_MS;
      const safe = Math.min(MAX_TIMER_MS, Math.max(500, Math.round(raw)));
      timer = setTimeout(() => {
        void tick();
      }, safe);
    };

    /** 轮询续排：统一走 `clampPollDelayMs`（非有限/<5s → 25s，上限 32 位整数）。 */
    const schedulePoll = (delayMs: number | null) => {
      if (!isActive()) return;
      if (delayMs === null) {
        stop();
        return;
      }
      clearTimer();
      timer = setTimeout(() => {
        void tick();
      }, clampPollDelayMs(delayMs));
    };

    async function tick() {
      if (!isActive()) return;
      if (inFlight) return;
      if (finishedRef.current) {
        stop();
        return;
      }

      const now = Date.now();
      const kickoffMs = kickoffRef.current;
      const startedNow = startedRef.current;

      // 还没到「开球前 15 分钟」：只安排一次窗口唤醒，不发任何请求（G5）。
      if (
        !startedNow &&
        Number.isFinite(kickoffMs) &&
        now < kickoffMs - PRE_KICKOFF_LEAD_MS
      ) {
        setLate(false);
        scheduleWake(kickoffMs - PRE_KICKOFF_LEAD_MS - now + 500);
        return;
      }

      inFlight = true;
      lastSync = now;
      let nextDelay: number | null | undefined;

      try {
        // 手动 AbortController：既能在卸载/切场时立即中止，也能实现 8s 超时。
        controller = new AbortController();
        const timeoutTimer = setTimeout(() => {
          controller?.abort();
        }, FETCH_TIMEOUT_MS);
        try {
          const res = await fetch(
            `/api/fm/data/matchDetails?matchId=${encodeURIComponent(matchId)}`,
            { cache: "no-store", signal: controller.signal },
          );
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const json = (await res.json()) as PolledDetail;
          if (!isActive()) return;

          const st = json?.header?.status ?? null;
          const statusShort =
            st?.reason?.short ?? (st?.cancelled ? "CANCELLED" : null);

          // G1：只有内容指纹真的变了才刷新 UI。
          const fingerprint = computeMatchFingerprint({
            status: statusShort,
            started: st?.started,
            finished: st?.finished,
            homeScore: json?.header?.teams?.[0]?.score,
            awayScore: json?.header?.teams?.[1]?.score,
            minuteText: st?.liveTime?.short,
          });
          const changed = fingerprint !== fingerprintRef.current;
          fingerprintRef.current = fingerprint;

          // 把最新状态先写回 ref，供本次续排计算使用（不受 props 刷新时机影响）。
          startedRef.current = Boolean(st?.started);
          finishedRef.current = Boolean(st?.finished);

          if (isTerminalStatus(statusShort, st)) {
            setLate(false);
            stop();
            if (changed) router.refresh();
            return;
          }

          if (changed) router.refresh();

          // 「已到开球时间仍显示未开赛」才提示；开球时间缺失时不要凭空声称已到点。
          if (!st?.started) {
            setLate(Number.isFinite(kickoffMs) && Date.now() >= kickoffMs);
          } else {
            setLate(false);
          }

          nextDelay = computeNextPollDelayMs({
            now: Date.now(),
            kickoffMs,
            started: st?.started,
            finished: st?.finished,
            status: statusShort,
          });
        } finally {
          clearTimeout(timeoutTimer);
        }
      } catch {
        // 网络失败 / 被 abort / 超时：不打扰用户，按当前阶段退避，绝不产生 NaN。
        if (!isActive()) return;
        nextDelay = computeNextPollDelayMs({
          now: Date.now(),
          kickoffMs: kickoffRef.current,
          started: startedRef.current,
          finished: finishedRef.current,
          status: null,
        });
        if (nextDelay === null) nextDelay = LIVE_POLL_MS;
      } finally {
        inFlight = false;
        controller = null;
        // G3：续排只在这里做，与本轮 fetch 成败、props 是否变化无关。
        if (isActive()) {
          if (nextDelay === undefined) nextDelay = LIVE_POLL_MS;
          if (nextDelay === null) stop();
          else schedulePoll(nextDelay);
        }
      }
    }

    // 首排：已开赛 / 已过开球时间 → 800ms 后先校一次；否则睡到开球前 15 分钟。
    const now0 = Date.now();
    const kickoff0 = kickoffRef.current;
    if (startedRef.current || (Number.isFinite(kickoff0) && now0 >= kickoff0)) {
      scheduleWake(INITIAL_TICK_DELAY_MS);
    } else if (Number.isFinite(kickoff0)) {
      scheduleWake(kickoff0 - PRE_KICKOFF_LEAD_MS - now0 + 500);
    } else {
      scheduleWake(LIVE_POLL_MS);
    }

    // 回到前台 / bfcache 恢复：≥8s 节流后立即补刷一次（清掉旧定时器，避免双拍）。
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (!isActive()) return;
      if (Date.now() - lastSync < VISIBLE_MIN_GAP_MS) return;
      if (inFlight) return;
      clearTimer();
      void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);

    return () => {
      // 先让本 run 失效，再 abort 在飞请求 + 清定时器：
      // 这样即便 matchId 复用到同一实例，旧链也不会抢新链的定时器。
      if (runIdRef.current === runId) runIdRef.current += 1;
      stopped = true;
      clearTimer();
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
    // 只依赖 matchId/router：props 变化（router.refresh 回来的新数据）绝不能重启循环，
    // 否则 G3 的「props 不变就断链」问题会以另一种形式复发。
  }, [matchId, router]);

  if (!late || started || finished) return null;

  return (
    <div
      data-match-live-sync="waiting-kickoff"
      className="mx-auto flex w-full max-w-[1000px] items-center gap-2 px-4 pb-1 pt-2"
      style={{ color: "var(--fm-ink-3)" }}
      role="status"
      aria-live="polite"
    >
      <span
        aria-hidden
        className="fm-pulse inline-block h-[7px] w-[7px] shrink-0 rounded-full"
        style={{ background: "var(--color-live)" }}
      />
      <span className="fs-12">
        {lang === "en"
          ? "Kick-off time has passed — waiting for live data…"
          : "比赛已到开球时间，正在等待比分数据…"}
      </span>
    </div>
  );
}
