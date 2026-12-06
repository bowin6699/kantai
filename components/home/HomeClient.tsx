"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { shiftDate, ymd } from "@/lib/fotmob";
import type { FmLeagueGroup, FmMatch, FmMatchesResponse } from "@/lib/fotmob";
import { useFavourites } from "@/lib/favourites";
import { zhChannel } from "@/lib/zhChannels";
// 分钟文案清洗统一走 lib/matchState.ts（与 /match/[id] 同一个出口），本组件不再自定义格式
import { cleanLiveClock } from "@/lib/matchState";
import { TV_QUICK_CODES, TV_REGION_KEY, TV_REGIONS, tvRegionName } from "@/lib/tvRegions";
import { LeftRail } from "@/components/home/HomeRails";
// B 控制台（设计标准：prototypes/b2/home.html）。只换渲染结构与样式类，数据/轮询/筛选逻辑不动。
import { DateBar } from "@/components/home/b/DateBar";
import { FocusCard } from "@/components/home/b/FocusCard";
import { ScopeChips, SourceList, StatusLegend } from "@/components/home/b/FilterPanel";
import type { Scope } from "@/components/home/b/FilterPanel";
import { RunGroup } from "@/components/home/b/RunGroup";
import { SideRail } from "@/components/home/b/SideRail";
import { Tile } from "@/components/home/b/ui";
import { isLive } from "@/lib/format";
import { zhLeague } from "@/lib/zhNames";
import { stageSummary } from "@/components/match/stageLabel";
import { useI18n } from "@/lib/i18n";
import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Skeleton } from "@/components/ui/skeleton";

type Slot = "all" | "night" | "morning" | "afternoon" | "evening";
const SLOTS: { key: Slot; label: string; i18n: string; from: number; to: number }[] = [
  { key: "all", label: "开赛时间", i18n: "kickoff", from: 0, to: 24 },
  { key: "night", label: "凌晨 0-6", i18n: "slotNight", from: 0, to: 6 },
  { key: "morning", label: "上午 6-12", i18n: "slotMorning", from: 6, to: 12 },
  { key: "afternoon", label: "下午 12-18", i18n: "slotAfternoon", from: 12, to: 18 },
  { key: "evening", label: "晚上 18-24", i18n: "slotEvening", from: 18, to: 24 },
];

/**
 * 站点时区：服务端预取（server 的 `ymd(new Date())`）与运营口径都按 Asia/Shanghai。
 * 客户端显式按同一时区算「今天」：既让海外用户浏览器的时区差异不影响判断，
 * 也保证水合前后对「今天」的认定一致（首屏先沿用 SSR 传入的日期）。
 */
const SITE_TZ = "Asia/Shanghai";
/** 前台可见时的静默轮询间隔 */
const POLL_MS = 30_000;
/** 后台返回 / bfcache 恢复后，距上次成功同步不足这个间隔就不重复请求 */
const RESUME_MIN_GAP_MS = 8_000;
/** 静默请求超时：上游抖动时不至于让一次请求挂死、卡住后续轮询 */
const FETCH_TIMEOUT_MS = 15_000;

/** 客户端时钟下的「站点今天」（yyyyMMdd，Asia/Shanghai）。 */
function siteToday(): string {
  try {
    // en-US + formatToParts 拿到的是 Asia/Shanghai 的年月日，不受浏览器本地时区影响
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: SITE_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const y = pick("year");
    const m = pick("month");
    const d = pick("day");
    if (y.length === 4 && m && d) return `${y}${m}${d}`;
  } catch {
    // 极老浏览器不支持 Intl timeZone 时退回本地时区（与 lib/fotmob 的 ymd 一致）
  }
  return ymd(new Date());
}

/**
 * 站点时区的 YYYYMMDD 前后偏移（只用于判断「昨天视图」）。
 * Round 34：首页在「昨天」桶里仍可能有未完赛场次（北京凌晨的跨零点场次），
 * 此时也需要 30 秒静默同步，直到它们全部完赛。
 */
function shiftYmd(key: string, days: number): string {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(4, 6));
  const d = Number(key.slice(6, 8));
  return new Date(Date.UTC(y, m - 1, d) + days * 86_400_000)
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, "");
}

export default function HomeClient({
  initialDate,
  initialData,
}: {
  /** 服务端预取的日期（yyyyMMdd），首屏直接渲染，避免 LCP 阶段空白 */
  initialDate: string;
  /** 服务端预取的当日赛程；取不到时为 null，由客户端补取 */
  initialData: FmMatchesResponse | null;
}) {
  const { t, lang } = useI18n();
  const [date, setDate] = useState(initialDate);
  const [data, setData] = useState<FmMatchesResponse | null>(initialData);
  /**
   * 当前 data 属于哪一天。切日期后、新数据回来前，data 还是旧一天的，
   * 直接渲染会出现「未来日期里混着完场/正在进行」——用 dataDate 拦住。
   */
  const [dataDate, setDataDate] = useState<string | null>(initialData ? initialDate : null);
  const [loading, setLoading] = useState(!initialData);
  const [err, setErr] = useState<string | null>(null);
  /**
   * 站点「今天」（yyyyMMdd，Asia/Shanghai）。首屏先沿用 SSR 传来的日期，保证水合一致；
   * 挂载后再用客户端时钟校正——SSR 页面可能被 ISR / Nginx 缓存，跨零点后仍是昨天。
   */
  const [todayStr, setTodayStr] = useState(initialDate);
  /** 最近一次成功同步的毫秒时间戳：E2E 观测钩子 data-home-sync-at。 */
  const [syncAt, setSyncAt] = useState(0);
  /** 成功轮询次数（只统计静默同步）：E2E 观测钩子 data-home-poll-count。 */
  const [pollCount, setPollCount] = useState(0);
  const [onlyFav, setOnlyFav] = useState(false);
  const [liveOnly, setLiveOnly] = useState(false);
  const [tvOnly, setTvOnly] = useState(false);
  // 转播地区：默认中国大陆，跟 tv-guide 页共用 localStorage，国外用户切一次到处生效
  const [tvCountry, setTvCountry] = useState("CN");
  // 比赛 id → 转播频道（中文名）。勾「电视播出」后既用于筛选，也显示在行内。
  const [tvById, setTvById] = useState<Map<number, string[]> | null>(null);
  const [slot, setSlot] = useState<Slot>("all");
  /** 未赛 / 完场收窄（纯客户端过滤，B 控制台的 5 个筛选 chip 之一） */
  const [phase, setPhase] = useState<"all" | "upcoming" | "finished">("all");
  /** 输入源面板选中的联赛（null = 全部赛事）；同样只是把已拿到的数据收窄 */
  const [leagueFilter, setLeagueFilter] = useState<number | null>(null);
  const { list: favs, isFav, toggle } = useFavourites();
  const reqId = useRef(0);
  /** 当前展示的数据是“哪一次请求”拉回来的（请求发起时间戳）——静默更新只在响应更新时生效。 */
  const dataTsRef = useRef(0);
  /** 最近一次同步成功的时间戳；「回到前台是否立刻补一次」以它为基准做 8s 节流。 */
  const lastOkRef = useRef(0);
  /** 正在进行的请求数：避免水合校正、pageshow、轮询同时打多枪。 */
  const inflightRef = useRef(0);
  /** 前台轮询定时器（页面隐藏时清掉）。 */
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** 跨日静默校正失败后的兜底重试定时器。 */
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** date / today 的 ref 镜像：事件与请求回调里读最新值，避免闭包旧值。 */
  const dateRef = useRef(date);
  const todayRef = useRef(todayStr);
  /** 水合后的首屏校正只做一次。 */
  const bootRef = useRef(false);
  /** 当前视图里是否仍有「已开球未结束」场次：决定非今天视图（昨天页签）是否继续轮询。 */
  const liveRef = useRef(false);
  /** 赛程列表容器：给 LIVE 行补 data-live-min 观测钩子用。 */
  const listRef = useRef<HTMLDivElement>(null);

  // 吸顶条只在自己真正贴住视口顶部时加投影：没滚动时不加，避免卡片内部出现一道假阴影。
  const stickyRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const top = stickyRef.current?.getBoundingClientRect().top;
      setStuck(top !== undefined && top <= 61);
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(measure);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    measure();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  /**
   * 拉取某一天的赛程。
   * - silent：静默刷新。不显示骨架、不清空列表、不重置筛选/展开、失败不弹错——首页实时同步全靠它。
   * - adoptDate：跨日校正时把 UI 的日期一起切过去（成功后才切，避免先闪一下空列表）。
   * 返回是否成功，供调用方决定要不要重试。
   */
  const load = useCallback(
    async (d: string, opts: { silent?: boolean; adoptDate?: boolean } = {}) => {
      const silent = opts.silent === true;
      const id = ++reqId.current;
      const startedAt = Date.now();
      inflightRef.current += 1;
      if (!silent) setLoading(true);
      try {
        const res = await fetch(`/api/fm/data/matches?date=${d}`, {
          // 实时数据要“此刻”的：跳过浏览器与中间层缓存
          cache: "no-store",
          // 上游卡住时也不让这次请求挂死（否则会一直占着 inflight 挡后续同步）。
          // AbortSignal.timeout 需 Safari 16.4+：老浏览器降级为不设超时，而不是整个同步抛错。
          ...(typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
            ? { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
            : {}),
        });
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as FmMatchesResponse;
        // 已被更新的一次请求取代
        if (id !== reqId.current) return false;
        // 防乱序：响应必须比当前展示的数据“发起得更晚”才允许覆盖（慢请求不能盖掉新数据）
        if (startedAt < dataTsRef.current) return false;
        // 静默轮询只为“当前正在看的日期”服务；用户切走后回来的旧响应直接丢弃
        if (silent && !opts.adoptDate && d !== dateRef.current) return false;
        dataTsRef.current = startedAt;
        setData(json);
        setDataDate(d);
        if (opts.adoptDate && dateRef.current !== d) {
          dateRef.current = d;
          setDate(d);
        }
        setErr(null);
        lastOkRef.current = Date.now();
        setSyncAt(lastOkRef.current);
        if (silent) setPollCount((n) => n + 1);
        return true;
      } catch (e) {
        // 静默失败：保留旧数据、不打扰用户；非静默（首屏/手动切日）才显示错误
        if (!silent && id === reqId.current) setErr(e instanceof Error ? e.message : "error");
        return false;
      } finally {
        if (inflightRef.current > 0) inflightRef.current -= 1;
        // 只有最后一次请求能收尾；静默请求本就没开骨架，这里统一置 false 防止
        // “非静默请求被一次静默刷新取代”后 loading 卡在 true
        if (id === reqId.current) setLoading(false);
      }
    },
    [],
  );

  /**
   * 给 LIVE 行补 `data-live-min`（E2E 观测钩子）。写范围只允许改本文件、不能改 MatchRow，
   * 所以这里做 DOM 镜像：直接读行里**已经渲染好**的分钟文案（与详情页同源于 liveTime/phaseOf），
   * 不另写格式化规则、不改任何视觉。
   */
  const annotateLiveMinutes = useCallback(() => {
    const root = listRef.current;
    if (!root) return;
    const rows = root.querySelectorAll<HTMLElement>(".fm-row-in");
    rows.forEach((row) => {
      // LIVE 行的结构：<span class="fm-pulse"/> 后面紧跟那个 span 里就是 phase.label（如 "63'"）
      const raw =
        row.querySelector<HTMLElement>(".fm-pulse")?.nextElementSibling?.textContent?.trim() ?? "";
      // 干净化只去掉不可见字符/弯撇号，视觉不变；属性值可直接用于 E2E 断言（如 data-live-min="63'"）
      const label = raw ? cleanLiveClock(raw) || raw : "";
      if (!label) {
        if (row.hasAttribute("data-live-min")) row.removeAttribute("data-live-min");
        return;
      }
      if (row.getAttribute("data-live-min") !== label) row.setAttribute("data-live-min", label);
    });
  }, []);

  // date 的 ref 镜像：请求回调 / 事件回调里读最新日期，避免闭包旧值
  useEffect(() => {
    dateRef.current = date;
  }, [date]);

  /** 手动切日期：立即更新 UI（旧数据由 stale 挡住），并按“非静默”方式拉取。 */
  const selectDate = useCallback(
    (d: string) => {
      if (d === dateRef.current) return;
      dateRef.current = d;
      setDate(d);
      void load(d);
    },
    [load],
  );

  /**
   * 实时同步引擎。以客户端时钟为唯一「今天」判定：
   * 1) 水合后立即静默校正一次（即使有 initialData 也校正——SSR 快照里的分钟可能已落后半小时）；
   * 2) 前台可见时每 30s 静默轮询；页面隐藏时暂停/清除定时器；
   * 3) visibilitychange(hidden→visible)、pageshow(含 bfcache 恢复，persisted 真/假都处理) 时，
   *    距上次成功同步 ≥8s 才立即补一次；
   * 4) 跨零点（页面一直开着、或 bfcache 里躺到第二天）自动跟进客户端的「今天」。
   * 以上全部静默：不闪骨架、不重置筛选与展开状态、不动滚动位置、失败不报错。
   */
  useEffect(() => {
    const clientToday = siteToday();
    todayRef.current = clientToday;

    const isTodayView = () => dateRef.current === todayRef.current;
    /**
     * 「昨天」视图：北京凌晨的跨零点场次落在 UTC 昨天桶里。
     * 只要该视图还有已开球未结束的比赛，就要继续 30s 静默同步，直到它们变成 FT。
     */
    const isYesterdayView = () => dateRef.current === shiftYmd(todayRef.current, -1);
    const shouldPollView = () => isTodayView() || (isYesterdayView() && liveRef.current);

    /** 跨日静默校正失败：20s 后兜底重试（不闪骨架、不报错，成功后原子切日）。 */
    const scheduleRetry = () => {
      if (retryTimerRef.current !== null) return;
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        if (document.visibilityState !== "visible") return;
        const today = siteToday();
        // 用户已手动切到别的日期就不抢回来（仍停留在旧日期/原 SSR 日期时才重试）
        if (dateRef.current !== today && dateRef.current !== initialDate) return;
        void load(today, { silent: true, adoptDate: dateRef.current !== today }).then((ok) => {
          if (!ok) scheduleRetry();
        });
      }, 20_000);
    };

    /** 跨零点校正：只有原本停在「今天」视图时才自动跟进；用户手选的日期不动。 */
    const followClientToday = () => {
      const ct = siteToday();
      if (ct === todayRef.current) return false;
      const wasOnToday = isTodayView();
      todayRef.current = ct;
      setTodayStr(ct);
      if (!wasOnToday) return false;
      void load(ct, { silent: true, adoptDate: true }).then((ok) => {
        if (!ok) scheduleRetry();
      });
      return true;
    };

    /** 回到前台 / bfcache 恢复：距上次成功同步 ≥8s 才补一次，避免抖动时连打。 */
    const refreshIfStale = () => {
      if (document.visibilityState !== "visible") return;
      if (inflightRef.current > 0) return;
      if (!shouldPollView()) return;
      if (Date.now() - lastOkRef.current < RESUME_MIN_GAP_MS) return;
      void load(isTodayView() ? todayRef.current : dateRef.current, { silent: true });
    };

    // 水合后的首屏校正：放到下一轮宏任务，不阻塞首屏交互/水合。
    const bootTimer = setTimeout(() => {
      if (bootRef.current) return;
      bootRef.current = true;
      // 客户端时钟校正「今天」（放在回调里而不是 effect 体里，避免同步 setState 引发级联渲染）
      if (clientToday !== initialDate) setTodayStr(clientToday);
      const staleDay = initialDate !== clientToday;
      if (!initialData) {
        // 首屏没有 SSR 数据：骨架已经在显示，走常规加载（失败给错误提示 + 重试）
        if (staleDay) {
          dateRef.current = clientToday;
          setDate(clientToday);
        }
        void load(clientToday, { adoptDate: true });
        return;
      }
      if (staleDay) {
        // SSR 拿的是缓存里的昨天：先继续展示旧数据，拿到今天的再原子切日——不闪骨架、不重置筛选
        void load(clientToday, { silent: true, adoptDate: true }).then((ok) => {
          if (!ok) scheduleRetry();
        });
      } else {
        // 同一天：静默补一次，把 SSR 快照里落后的 LIVE 分钟立刻追上详情页
        void load(clientToday, { silent: true });
      }
    }, 0);

    const tick = () => {
      if (document.visibilityState !== "visible") return;
      if (followClientToday()) return; // 刚跨零点，正在切“今天”
      // 今天视图恒轮询；「昨天」视图在该桶仍有未完赛场次时也要轮询（Round 34）。
      if (!shouldPollView()) return;
      if (inflightRef.current > 0) return;
      void load(isTodayView() ? todayRef.current : dateRef.current, { silent: true });
    };

    const startTimer = () => {
      if (pollTimerRef.current !== null) return;
      pollTimerRef.current = setInterval(tick, POLL_MS);
    };
    const stopTimer = () => {
      if (pollTimerRef.current !== null) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        startTimer();
        if (followClientToday()) return;
        refreshIfStale();
      } else {
        // 后台标签页：暂停轮询（回到前台再按 8s 闸门补一次，不会整段漏更）
        stopTimer();
      }
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (document.visibilityState !== "visible") return;
      startTimer();
      // 首次加载的 pageshow 交给上面的水合校正；这里覆盖 bfcache 恢复（persisted true/false 都处理）
      if (!event.persisted && !bootRef.current) return;
      if (followClientToday()) return;
      refreshIfStale();
    };

    if (document.visibilityState === "visible") startTimer();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", onPageShow);

    return () => {
      clearTimeout(bootTimer);
      if (retryTimerRef.current !== null) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      stopTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [load, initialData, initialDate]);

  const hasLive = useMemo(
    () =>
      (data?.leagues ?? []).some((lg) =>
        lg.matches.some((m) => m.status?.started && !m.status?.finished),
      ),
    [data],
  );

  useEffect(() => {
    liveRef.current = hasLive;
  }, [hasLive]);

  const isToday = date === todayStr;

  useEffect(() => {
    void (async () => {
      await Promise.resolve();
      const saved = window.localStorage.getItem(TV_REGION_KEY);
      if (saved && TV_REGIONS.some((r) => r.code === saved)) setTvCountry(saved);
    })();
  }, []);

  useEffect(() => {
    window.localStorage.setItem(TV_REGION_KEY, tvCountry);
    void (async () => {
      await Promise.resolve();
      setTvById(null);
    })();
  }, [tvCountry]);

  // 「电视播出」用 fotmob 的 tvguide（按地区列出有转播的比赛 + 频道名）
  useEffect(() => {
    if (!tvOnly || tvById) return;
    let dead = false;
    fetch(`/api/fm/data/tvguide?country=${tvCountry}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          json: Record<
            string,
            { matches: { id: number; channels?: { name?: string }[] }[] }[]
          > | null,
        ) => {
          if (dead) return;
          const map = new Map<number, string[]>();
          for (const day of Object.values(json ?? {}))
            for (const lg of day)
              for (const m of lg.matches) {
                const names = (m.channels ?? [])
                  .map((c) => zhChannel(c.name, lang))
                  .filter(Boolean);
                if (names.length) map.set(m.id, names);
                else if (!map.has(m.id)) map.set(m.id, []);
              }
          setTvById(map);
        },
      )
      .catch(() => setTvById(new Map()));
    return () => {
      dead = true;
    };
  }, [tvOnly, tvById, lang, tvCountry]);

  // 切换筛选（含「电视播出」）时各组重新挂载：LeagueSection 的展开状态是组件本地 state，
  // 不重置的话筛完只剩一组、而那组原本排在第 12 位之后时会是收起状态——只剩一个组头、没有比赛行。
  // 注意这里**不掺入每组场次数/比分**：静默轮询会更新这些内容，掺进去会让 30s 一次的刷新
  // 把 LeagueSection 全部重挂载，用户展开/收起状态被重置、页面也会跳动。
  const tvReady = tvOnly ? (tvById ? "tv1" : "tv0") : "tvoff";
  const filterKey = `${date}|${tvOnly}|${onlyFav}|${liveOnly}|${slot}|${tvCountry}|${tvReady}|${phase}|${leagueFilter ?? ""}`;

  // Round 38：全局「全部展开 / 全部收起」。
  // - `foldOverrides` 记录每个联赛组的显式开合（键含 filterKey，切视图后旧键不命中）；
  // - `foldAll` 是批量信号：key 记下当时的 filterKey，换视图自动失效，seq 严格递增驱动各 LeagueSection；
  // - LeagueSection 的 defaultOpen 也走 isGroupOpen，保证「切走再切回」时视觉与按钮文案一致；
  // - 绝不要把 fold 状态掺进 filterKey 或 LeagueSection 的 key：否则每次点击整列重挂载。
  /** 批量「全部展开/收起」：key 记下当时的 filterKey（换视图自动失效），seq 递增驱动各 LeagueSection */
  const [foldAll, setFoldAll] = useState<{ seq: number; key: string; open: boolean }>({
    seq: 0,
    key: "",
    open: true,
  });
  const [foldOverrides, setFoldOverrides] = useState<Record<string, boolean>>({});

  const favTeamIds = useMemo(
    () => new Set(favs.filter((f) => f.kind === "team").map((f) => f.id)),
    [favs],
  );
  const favLeagueIds = useMemo(
    () => new Set(favs.filter((f) => f.kind === "league").map((f) => f.id)),
    [favs],
  );

  const allGroups: FmLeagueGroup[] = data?.leagues ?? [];

  const groups: FmLeagueGroup[] = useMemo(() => {
    const slotDef = SLOTS.find((x) => x.key === slot) ?? SLOTS[0];
    const inSlot = (m: FmLeagueGroup["matches"][number]) => {
      if (slotDef.key === "all") return true;
      const ts = m.timeTS ?? 0;
      if (!ts) return false;
      const h = new Date(ts * 1000).getHours();
      return h >= slotDef.from && h < slotDef.to;
    };
    const keep = (m: FmLeagueGroup["matches"][number]) => {
      if (liveOnly && !(m.status?.started && !m.status?.finished)) return false;
      if (tvOnly && tvById && !tvById.has(m.id)) return false;
      // 未赛 / 完场：B 控制台的筛选 chip（纯客户端收窄，不发起任何请求）
      if (phase === "upcoming" && m.status?.started) return false;
      if (phase === "finished" && !m.status?.finished) return false;
      if (!inSlot(m)) return false;
      return true;
    };
    // 输入源面板选中的联赛：按 id 或 primaryId 命中
    const scoped =
      leagueFilter === null
        ? allGroups
        : allGroups.filter(
            (lg) => lg.id === leagueFilter || (lg.primaryId ?? lg.id) === leagueFilter,
          );
    const base = onlyFav ? scoped.flatMap((lg) => {
      const leagueFav =
        favLeagueIds.has(lg.id) || favLeagueIds.has(lg.primaryId ?? lg.id);
      const matches = leagueFav
        ? lg.matches
        : lg.matches.filter(
            (m) => favTeamIds.has(m.home.id) || favTeamIds.has(m.away.id),
          );
      return matches.length ? [{ ...lg, matches }] : [];
    }) : allGroups;
    return base.flatMap((lg) => {
      const matches = lg.matches.filter(keep);
      return matches.length ? [{ ...lg, matches }] : [];
    });
  }, [allGroups, onlyFav, liveOnly, tvOnly, tvById, slot, favTeamIds, favLeagueIds, phase, leagueFilter]);

  const total = groups.reduce((n, g) => n + g.matches.length, 0);
  /** 当天总场次（不受筛选影响）：hero 大标题、「共 N 场」的对照值都用它，保证两处同源。 */
  const totalAll = allGroups.reduce((n, lg) => n + lg.matches.length, 0);
  const filtered =
    onlyFav || liveOnly || tvOnly || slot !== "all" || phase !== "all" || leagueFilter !== null;

  /** 正在进行的具体场次：从**全量**算，与「直播」筛选后的条数一致。 */
  const liveCount = useMemo(
    () =>
      allGroups.reduce(
        (n, lg) => n + lg.matches.filter((m) => m.status?.started && !m.status?.finished).length,
        0,
      ),
    [allGroups],
  );

  /** data 与当前日期不符（切日期后还在等接口）：渲染骨架，不显示旧一天的赛果。 */
  const stale = data !== null && dataDate !== date;
  const hasFavs = favs.length > 0;

  // Round 38：「全部展开 / 全部收起」的派生状态与动作（依赖 groups / stale / loading）。
  const foldKeyOf = (lg: FmLeagueGroup) => `${filterKey}|${lg.id}-${lg.name}`;
  // 批量信号在当前视图内的默认开合；换日期/筛选后失效，回到「前 12 组展开」。
  const foldDefaultOpen = (i: number) =>
    foldAll.key === filterKey ? foldAll.open : i < 12;
  const isGroupOpen = (lg: FmLeagueGroup, i: number) =>
    foldOverrides[foldKeyOf(lg)] ?? foldDefaultOpen(i);
  const collapsedCount = groups.reduce(
    (n, lg, i) => n + (isGroupOpen(lg, i) ? 0 : 1),
    0,
  );
  const showFoldButton =
    !stale && !(loading && !data) && !(err && !data) && groups.length > 0;
  const foldDisabled = tvOnly && !tvById;
  const toggleAllGroups = () => {
    // 还有折叠组 → 全部展开；已经全展开 → 全部收起。
    const nextOpen = collapsedCount > 0;
    setFoldOverrides({});
    setFoldAll((prev) => ({
      seq: prev.seq + 1,
      key: filterKey,
      open: nextOpen,
    }));
  };

  // 数据刷新后重扫一次；展开/收起分组会新增行、比分/分钟文本更新走 characterData，一并监听。
  // （放在 groups 之后：筛选变化会让列表在“空态 ↔ 列表”之间切换，effect 需要跟着重挂观察器）
  useEffect(() => {
    annotateLiveMinutes();
    const root = listRef.current;
    if (!root) return;
    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        annotateLiveMinutes();
      });
    };
    const mo = new MutationObserver(schedule);
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [data, groups, annotateLiveMinutes]);

  const heroDateText = new Date(
    Number(date.slice(0, 4)),
    Number(date.slice(4, 6)) - 1,
    Number(date.slice(6, 8)),
  ).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-GB", {
    month: "long",
    day: "numeric",
    weekday: "long",
  });
  const heroLeagueCount = allGroups.length;

  /* ── B 控制台的派生数据：全部来自**已拿到的**今日赛程，不新增任何请求 ───────── */

  /** 收藏星：lib/favourites 只认 team|league，所以行内星球 = 收藏该场主队 */
  const isFavTeam = useCallback((id: number) => isFav("team", id), [isFav]);
  const toggleTeam = useCallback(
    (id: number, name: string) => toggle({ kind: "team", id, name }),
    [toggle],
  );

  /** 扁平的今日全部场次（带所属联赛），供焦点卡 / PVW / 预告 / 计数使用 */
  const flatAll = useMemo(
    () =>
      allGroups.flatMap((lg) =>
        lg.matches.map((m) => ({ m, lg, league: zhLeague(lg.name, lang, lg.ccode) })),
      ),
    [allGroups, lang],
  );

  /** 焦点场次：优先「正在进行」，其次最近未赛，最后随便一场（保证首屏不空） */
  const focusPick = useMemo(() => {
    const liveOnes = flatAll.filter((x) => isLive(x.m.status));
    const pool = liveOnes.length ? liveOnes : flatAll.filter((x) => !x.m.status?.finished);
    return pool[0] ?? flatAll[0] ?? null;
  }, [flatAll]);

  const focusStage = useMemo(
    () =>
      focusPick ? stageSummary(focusPick.lg.name, focusPick.lg.matches).stages.join(" · ") : "",
    [focusPick],
  );

  /** PVW：其他直播 / 收藏场次优先，不足时用后面的未赛场次补齐 */
  const pvw = useMemo(() => {
    const others = flatAll.filter((x) => x.m.id !== focusPick?.m.id);
    const live = others.filter((x) => isLive(x.m.status));
    const fav = others.filter(
      (x) => favTeamIds.has(x.m.home.id) || favTeamIds.has(x.m.away.id),
    );
    const rest = others.filter((x) => !x.m.status?.started);
    const out: FmMatch[] = [];
    for (const x of [...live, ...fav, ...rest]) {
      if (out.length >= 2) break;
      if (!out.some((y) => y.id === x.m.id)) out.push(x.m);
    }
    return out;
  }, [flatAll, focusPick, favTeamIds]);

  /** 预告：今天剩下的 3 场未赛（按开赛时间升序） */
  const upcoming = useMemo(
    () =>
      flatAll
        .filter((x) => !x.m.status?.started && !x.m.status?.finished)
        .sort((a, b) => (a.m.timeTS ?? 0) - (b.m.timeTS ?? 0))
        .slice(0, 3)
        .map((x) => ({ match: x.m, league: x.league })),
    [flatAll],
  );

  /* 5 个筛选 chip 的计数：全部 / 直播 / 收藏 / 未赛 / 完场 */
  const scopeCounts = useMemo(
    () => ({
      all: totalAll,
      live: flatAll.filter((x) => isLive(x.m.status)).length,
      fav: flatAll.filter(
        (x) =>
          favTeamIds.has(x.m.home.id) ||
          favTeamIds.has(x.m.away.id) ||
          favLeagueIds.has(x.lg.id),
      ).length,
      upcoming: flatAll.filter((x) => !x.m.status?.started).length,
      finished: flatAll.filter((x) => x.m.status?.finished).length,
    }),
    [flatAll, totalAll, favTeamIds, favLeagueIds],
  );

  /** 当前筛选态 → 5 个 chip 里的哪一个（真状态，不是装饰） */
  const scope: Scope = onlyFav
    ? "fav"
    : liveOnly
      ? "live"
      : phase === "upcoming"
        ? "upcoming"
        : phase === "finished"
          ? "finished"
          : "all";

  /** 点 chip：沿用原有语义（开「直播」时清掉时段/转播），并补齐 phase 收窄 */
  const setScope = (s: Scope) => {
    setOnlyFav(s === "fav");
    setLiveOnly(s === "live");
    setPhase(s === "upcoming" ? "upcoming" : s === "finished" ? "finished" : "all");
    if (s === "live") {
      setSlot("all");
      setTvOnly(false);
    }
  };

  const clearAll = () => {
    setOnlyFav(false);
    setLiveOnly(false);
    setTvOnly(false);
    setSlot("all");
    setPhase("all");
    setLeagueFilter(null);
  };

  const countText =
    lang === "en"
      ? filtered
        ? `${total} of ${totalAll} matches`
        : `${total} matches`
      : filtered
        ? `共 ${total} 场 · 全部 ${totalAll} 场`
        : `共 ${total} 场`;

  return (
    <>
      {/* 实时同步观测钩子：data-home-sync-at 最近成功同步时间戳、data-home-poll-count 成功轮询次数 */}
      <div className="fm-page" data-home-sync-at={syncAt} data-home-poll-count={pollCount}>
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[clamp(200px,20%,248px)_minmax(0,1fr)] lg:gap-4 xl:grid-cols-[clamp(200px,17%,256px)_minmax(0,1fr)_clamp(280px,22%,384px)]">
          {/* 左栏 · 输入源（B 控制台的 SRC 面板：全部赛事 + 各联赛计数 + 筛选 chips + 图例） */}
          <aside
            data-reveal
            style={{ "--i": 1, opacity: 1 } as React.CSSProperties}
            className="hidden min-w-0 lg:sticky lg:top-17 lg:block lg:self-start"
          >
            <div className="flex flex-col gap-3">
              <Tile
                src="SRC"
                title={lang === "zh" ? t("inputSource") : "Sources"}
                meta={liveCount > 0 ? `LIVE ${liveCount}` : `${totalAll} 场`}
              >
                <SourceList
                  lang={lang}
                  groups={allGroups}
                  total={totalAll}
                  liveTotal={liveCount}
                  value={leagueFilter}
                  onChange={setLeagueFilter}
                />
                <div className="border-t border-line px-3 py-2">
                  <ScopeChips
                    lang={lang}
                    scope={scope}
                    onScope={setScope}
                    counts={scopeCounts}
                    hasFavs={hasFavs}
                  />
                </div>
              </Tile>
              <Tile src="KEY" title={lang === "zh" ? t("stateLegend") : "Legend"}>
                <StatusLegend lang={lang} />
              </Tile>
              {/* 收藏球队 / 联赛 + 顶级联赛入口（沿用既有 LeftRail 的数据与请求） */}
              <LeftRail />
            </div>
          </aside>

          {/* 中栏 · SEL 日期条 → PGM 焦点卡 → RUN 赛程分组 */}
          <div className="flex min-w-0 flex-col gap-3">
            <div
              ref={stickyRef}
              data-stuck={stuck}
              className="fm-sticky-bar sticky top-14 z-30"
            >
              <DateBar
                date={date}
                onDate={selectDate}
                lang={lang}
                todayText={heroDateText}
                countText={countText}
                liveCount={liveCount}
                hasLive={hasLive}
                hasFavs={hasFavs}
                onlyFav={onlyFav}
                onToggleFav={() => setOnlyFav((v) => !v)}
              />
            </div>

            <FocusCard
              match={focusPick?.m ?? null}
              leagueName={focusPick?.league ?? ""}
              stage={focusStage}
              lang={lang}
              pvw={pvw}
            />

            {/* 移动端：5 个筛选 chip（桌面在左侧 SRC 面板里） */}
            <div className="lg:hidden">
              <ScopeChips
                lang={lang}
                scope={scope}
                onScope={setScope}
                counts={scopeCounts}
                hasFavs={hasFavs}
              />
            </div>

            {/* 二级筛选工具条：电视播出 / 转播地区 / 开赛时段 / 清除 / 全部展开 */}
            <div className="flex items-center gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-0.5">
                <Chip active={tvOnly} onClick={() => setTvOnly((v) => !v)}>
                  {t("tvBroadcast")}
                </Chip>
                {tvOnly ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        data-chip=""
                        type="button"
                        title={t("tvRegion")}
                        className={`t-tab ${CHIP_BASE} gap-1 px-3 ${CHIP_IDLE}`}
                      >
                        {tvRegionName(tvCountry, lang)}
                        <ChevronDown className="size-2.5 opacity-70" aria-hidden />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="start"
                      sideOffset={6}
                      className={`max-h-[70vh] min-w-42 overflow-y-auto ${MENU_CLASS}`}
                    >
                      {TV_QUICK_CODES.map((c) => (
                        <DropdownMenuItem
                          key={c}
                          onSelect={() => setTvCountry(c)}
                          aria-current={c === tvCountry ? "true" : undefined}
                          className={MENU_ITEM_CLASS}
                        >
                          <span aria-hidden className="w-3 shrink-0 fs-14 text-brand-text">
                            {c === tvCountry ? "✓" : ""}
                          </span>
                          {tvRegionName(c, lang)}
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator className="bg-line" />
                      {TV_REGIONS.filter((r) => !TV_QUICK_CODES.includes(r.code)).map((r) => (
                        <DropdownMenuItem
                          key={r.code}
                          onSelect={() => setTvCountry(r.code)}
                          aria-current={r.code === tvCountry ? "true" : undefined}
                          className={MENU_ITEM_CLASS}
                        >
                          <span aria-hidden className="w-3 shrink-0 fs-14 text-brand-text">
                            {r.code === tvCountry ? "✓" : ""}
                          </span>
                          {lang === "zh" ? r.zh : r.en}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      title={t("filterByTime")}
                      className={`${CHIP_BASE} gap-1 px-3 fs-14 font-semibold ${
                        slot === "all" ? CHIP_IDLE : CHIP_ACTIVE
                      }`}
                    >
                      {t(SLOTS.find((x) => x.key === slot)?.i18n ?? "kickoff")}
                      <ChevronDown className="size-2.5 opacity-70" aria-hidden />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    sideOffset={6}
                    className={`min-w-32 ${MENU_CLASS}`}
                  >
                    {SLOTS.map((x) => (
                      <DropdownMenuItem
                        key={x.key}
                        onSelect={() => setSlot(x.key)}
                        aria-current={x.key === slot ? "true" : undefined}
                        className={MENU_ITEM_CLASS}
                      >
                        <span aria-hidden className="w-3 shrink-0 fs-14 text-brand-text">
                          {x.key === slot ? "✓" : ""}
                        </span>
                        {t(x.i18n)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                {liveOnly || tvOnly || slot !== "all" || phase !== "all" || leagueFilter !== null ? (
                  <button
                    type="button"
                    onClick={clearAll}
                    className={`${CHIP_BASE} px-2 fs-14 font-semibold ${CHIP_IDLE}`}
                  >
                    {t("clear")}
                  </button>
                ) : null}
              </div>
              {showFoldButton ? (
                <button
                  type="button"
                  onClick={toggleAllGroups}
                  disabled={foldDisabled}
                  aria-label={collapsedCount > 0 ? t("expandAll") : t("collapseAll")}
                  className={`${CHIP_BASE} shrink-0 px-2 fs-14 font-semibold ${CHIP_IDLE} hover:bg-line-soft disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  {collapsedCount > 0 ? t("expandAll") : t("collapseAll")}
                </button>
              ) : null}
            </div>

            <Tile
              src="RUN"
              title={
                lang === "zh"
                  ? `赛程分组 · ${isToday ? "今日" : t("thatDay")} ${total} 场`
                  : `Rundown · ${total}`
              }
              meta={
                liveCount > 0 ? (
                  <span className="text-[var(--b-live)]">LIVE {liveCount}</span>
                ) : `${allGroups.length} 项赛事`}
              action={
                <span className="pr-1 fs-10 font-bold text-[var(--b-text-4)]">
                  {filtered ? `${total}/${totalAll}` : `${total}`}
                </span>
              }
            >
              {stale || (loading && !data) ? (
                <HomeSkeleton />
              ) : err && !data ? (
                // 原始错误串留在 data-home-error 上便于排查，界面只给「请检查网络后重试」
                <div data-home-error={err}>
                  <ErrorState title={t("error")} onRetry={() => load(date)} retryLabel={t("retry")} />
                </div>
              ) : groups.length === 0 && filtered ? (
                <EmptyState
                  icon="☆"
                  title={
                    liveOnly
                      ? t("noLiveNow")
                      : tvOnly
                        ? t("noTvToday")
                        : onlyFav
                          ? t("noFavToday")
                          : phase === "upcoming"
                            ? t("noUpcomingSlot")
                            : phase === "finished"
                              ? t("noFinishedYet")
                              : t("noMatchesSlot")
                  }
                  action={
                    <button
                      type="button"
                      onClick={clearAll}
                      className="fm-press fm-hit-y inline-flex h-control items-center rounded-md bg-brand px-4 fs-14 font-semibold text-[var(--fm-on-accent)]"
                    >
                      看全部比赛
                    </button>
                  }
                />
              ) : groups.length === 0 ? (
                <EmptyState
                  icon="⚽"
                  title={t("noMatches")}
                  action={
                    <button
                      type="button"
                      onClick={() => selectDate(shiftDate(date, 1))}
                      className="fm-press fm-hit-y inline-flex h-control items-center rounded-md bg-brand px-4 fs-14 font-semibold text-[var(--fm-on-accent)]"
                    >
                      {lang === "en"
                        ? isToday
                          ? "See tomorrow's matches"
                          : "See the next day"
                        : isToday
                          ? t("tomorrowHint")
                          : t("nextDayHint")}
                    </button>
                  }
                />
              ) : (
                <div className="fm-fade" ref={listRef}>
                  {groups.map((lg, i) => (
                    <RunGroup
                      key={`${lg.id}-${lg.name}-${filterKey}`}
                      league={lg}
                      index={i}
                      lang={lang}
                      listDate={date}
                      defaultOpen={isGroupOpen(lg, i)}
                      foldSeq={foldAll.seq}
                      foldOpen={foldAll.open}
                      onOpenChange={(open) => {
                        setFoldOverrides((prev) => ({ ...prev, [foldKeyOf(lg)]: open }));
                      }}
                      tvById={tvOnly ? (tvById ?? undefined) : undefined}
                      isFavTeam={isFavTeam}
                      onToggleTeam={toggleTeam}
                    />
                  ))}
                  <p className="px-3 py-2 fs-10 text-[var(--b-text-4)]">
                    {lang === "zh"
                      ? t("groupsHint")
                      : "4 rows per group · live first · click header to fold"}
                  </p>
                </div>
              )}
            </Tile>
          </div>

          {/* 右栏 · SIDE（计数 / 要闻 / 转会 / 预告）：移动端自然下沉到列表之后 */}
          <aside
            data-reveal
            style={{ "--i": 3, opacity: 1 } as React.CSSProperties}
            className="order-3 min-w-0 xl:sticky xl:top-17 xl:self-start"
          >
            <SideRail
              lang={lang}
              liveCount={liveCount}
              comps={heroLeagueCount}
              todayTotal={totalAll}
              upcoming={upcoming}
            />
          </aside>
        </div>
      </div>
    </>
  );
}

/* 筛选 chip 共用样式：视觉 32px（h-chip），fm-hit 把命中区补到 44（视觉不放大）。
   未选：hover 底 + ink-3（hover 底上不能用 ink-4）；暗色加一圈发丝线，chip 在深色卡上才有轮廓。
   选中：主蓝实底 + on-accent 实色字。横向内边距 8px：390 宽下「直播 / 电视播出 / 开赛时间 + 全部展开」一行放得下。 */
const CHIP_BASE =
  "fm-hit inline-flex h-chip shrink-0 items-center rounded-full transition-colors";
const CHIP_IDLE =
  "bg-hover text-ink-3 dark:ring-1 dark:ring-inset dark:ring-line";
const CHIP_ACTIVE = "bg-brand text-[var(--fm-on-accent)]";
/** 筛选下拉菜单：卡片底 + 发丝线 + 弹层阴影（菜单 → rounded-lg / shadow-elev-3） */
const MENU_CLASS = "rounded-lg border-line bg-card shadow-elev-3";
/**
 * 菜单项：浅底元素自己写按下底色（全局按下态只认 a/button/role=button 等，不含 menuitem）。
 * 选中项用 aria-current 告诉读屏「当前项」，可见的 ✓ 只是装饰。
 */
const MENU_ITEM_CLASS = "gap-2 fs-14 font-semibold active:bg-[var(--fm-press)]";

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      data-chip=""
      aria-pressed={active}
      onClick={onClick}
      className={`t-tab ${CHIP_BASE} px-2 ${active ? CHIP_ACTIVE : CHIP_IDLE}`}
    >
      {children}
    </button>
  );
}

/** 首屏骨架：组头 44px（同 LeagueSection 的 min-h-row）+ 比赛行；读屏只播一句「加载赛程」 */
function HomeSkeleton() {
  return (
    <div role="status" aria-busy="true" className="px-3 pb-4">
      <span className="sr-only">加载赛程</span>
      {[0, 1, 2].map((s) => (
        <div key={s} className="mb-2">
          <div className="flex h-11 items-center gap-2">
            <Skeleton shape="circle" className="size-4" />
            <Skeleton className="h-4 w-28" />
          </div>
          {[0, 1, 2].map((r) => (
            <div key={r} className="flex items-center gap-3 py-3">
              <Skeleton className="h-3 w-8" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-4 w-1/2" />
              </div>
              <Skeleton className="h-3 w-4" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
