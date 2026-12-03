"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ymd } from "@/lib/fotmob";
import type { FmLeagueGroup, FmMatchesResponse } from "@/lib/fotmob";
import { DateStrip } from "@/components/match/DateStrip";
import { useFavourites } from "@/lib/favourites";
import { LeagueSection } from "@/components/match/LeagueSection";
import { zhChannel } from "@/lib/zhChannels";
// 分钟文案清洗统一走 lib/matchState.ts（与 /match/[id] 同一个出口），本组件不再自定义格式
import { cleanLiveClock } from "@/lib/matchState";
import { TV_QUICK_CODES, TV_REGION_KEY, TV_REGIONS, tvRegionName } from "@/lib/tvRegions";
import { HomeNews } from "@/components/home/HomeNews";
import { LeftRail, RightRail } from "@/components/home/HomeRails";
import { useI18n } from "@/lib/i18n";
import { BRAND } from "@/lib/brand";
import { CalendarDays, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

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
  const { list: favs } = useFavourites();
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
  const filterKey = `${date}|${tvOnly}|${onlyFav}|${liveOnly}|${slot}|${tvCountry}|${tvReady}`;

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
      if (!inSlot(m)) return false;
      return true;
    };
    const base = onlyFav ? allGroups.flatMap((lg) => {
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
  }, [allGroups, onlyFav, liveOnly, tvOnly, tvById, slot, favTeamIds, favLeagueIds]);

  const total = groups.reduce((n, g) => n + g.matches.length, 0);
  /** 当天总场次（不受筛选影响）：hero 大标题、「共 N 场」的对照值都用它，保证两处同源。 */
  const totalAll = allGroups.reduce((n, lg) => n + lg.matches.length, 0);
  const filtered = onlyFav || liveOnly || tvOnly || slot !== "all";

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

  return (
    <>
      {/* Round 31.2：居中圆角 · 深蓝球场头卡（与下方三栏同宽同左缘） */}
      <section
        data-reveal
        className="fm-hero-wrap mx-auto w-full max-w-[1760px] px-3 md:px-5"
      >
        <div className="fm-hero-card">
          <img
            className="fm-hero-img"
            src="/images/hero-stadium-v2.webp"
            alt=""
            aria-hidden
            fetchPriority="high"
            decoding="async"
          />
          <div className="fm-hero-inner">
            <div className="min-w-0">
              <p className="of-hero-title">
                {isToday
                  ? lang === "zh"
                    ? "今日焦点"
                    : "Today"
                  : lang === "zh"
                    ? "赛程"
                    : "Fixtures"}
              </p>
              <p className="of-hero-sub">
                {lang === "zh"
                  ? `${heroDateText} · ${isToday ? "今日共" : "当日共"} ${totalAll} 场赛事 · 覆盖 ${heroLeagueCount} 项联赛`
                  : `${heroDateText} · ${totalAll} ${isToday ? "matches today" : "matches"} · ${heroLeagueCount} competitions`}
              </p>
            </div>
            <div className="fm-hero-stats">
              <div>
                <div className="fm-hero-stat-label">
                  {lang === "zh" ? "正在进行" : "Live now"}
                </div>
                <div className="fm-hero-stat-line">
                  {liveCount > 0 ? (
                    <span className="fm-hero-pulse-dot" aria-hidden />
                  ) : null}
                  <span
                    className={
                      liveCount > 0
                        ? "fm-hero-stat-num fm-hero-stat-num--live"
                        : "fm-hero-stat-num fm-hero-stat-num--idle"
                    }
                  >
                    {liveCount}
                    <span className="fm-hero-stat-unit">
                      {lang === "zh" ? "场" : " games"}
                    </span>
                  </span>
                </div>
              </div>
              <div className="fm-hero-stats-divider" aria-hidden />
              <div>
                <div className="fm-hero-stat-label">
                  {lang === "zh" ? "覆盖赛事" : "Competitions"}
                </div>
                <div className="fm-hero-stat-line">
                  <span className="fm-hero-stat-num fm-hero-stat-num--comps">
                    {heroLeagueCount}
                    <span className="fm-hero-stat-unit">
                      {lang === "zh" ? "项" : " comps"}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 实时同步观测钩子：data-home-sync-at 最近成功同步时间戳、data-home-poll-count 成功轮询次数 */}
      <div
        className="mx-auto mt-4 w-full max-w-[1760px] px-3 md:px-5"
        data-home-sync-at={syncAt}
        data-home-poll-count={pollCount}
      >
      <div className="lg:mt-4 lg:grid lg:grid-cols-[212px_minmax(0,1fr)_clamp(280px,25%,430px)] xl:grid-cols-[212px_minmax(0,1fr)_clamp(368px,25%,430px)] lg:items-start lg:gap-6">
        {/* 左栏：fotmob 桌面版格局 —— 收藏球队/联赛 + 顶级联赛入口 */}
        <aside
          data-reveal
          style={{ "--i": 1 } as React.CSSProperties}
          className="sticky top-[68px] hidden lg:block"
        >
          <LeftRail />
        </aside>

        <div className="mx-auto w-full min-w-0 max-w-[760px] lg:mx-0 lg:max-w-none">
      <div
        data-reveal
        style={{ "--i": 2 } as React.CSSProperties}
        className="fm-glass overflow-clip md:rounded-[10px]"
      >
        {/* overflow-clip 而不是 overflow-hidden：后者会让卡片变成滚动容器，
            `sticky top-[60px]` 便相对卡片顶部下移 60px，永久压住第一场比赛行。 */}
        <div
          ref={stickyRef}
          data-stuck={stuck}
          className="fm-sticky-bar sticky top-[56px] z-30"
        >
          <DateStrip date={date} onDate={selectDate} />
          <div className="flex items-center justify-between px-4 pb-2 fs-14 font-medium text-[var(--fm-ink-4)] dark:text-[#E2E8F0]">
            <span className="flex items-center gap-1.5">
              {new Date(
                Number(date.slice(0, 4)),
                Number(date.slice(4, 6)) - 1,
                Number(date.slice(6, 8)),
              ).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-GB", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
              {/* 轻量日历选择器：跨多天跳转，不挤占 10 天胶囊的布局 */}
              <label
                title={lang === "zh" ? "选择日期" : "Pick a date"}
                className="relative inline-grid h-[22px] w-[22px] cursor-pointer place-items-center rounded-[5px] text-[var(--fm-ink-4)] transition-colors hover:bg-[var(--fm-hover)] dark:text-[#9FB0C7]"
              >
                <CalendarDays size={14} aria-hidden />
                <input
                  type="date"
                  data-date-picker=""
                  aria-label={lang === "zh" ? "选择日期" : "Pick a date"}
                  value={`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v) selectDate(v.replaceAll("-", ""));
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </label>
            </span>
            <span className="flex items-center gap-2">
              {hasFavs && (
                <button
                  onClick={() => setOnlyFav((v) => !v)}
                  className="rounded-full px-2.5 py-[3px] fs-14 font-semibold transition-colors"
                  style={{
                    background: onlyFav ? "var(--color-brand)" : "var(--fm-hover)",
                    color: onlyFav ? "var(--fm-on-ink)" : "var(--fm-ink-3)",
                  }}
                >
                  ★ 只看关注
                </button>
              )}
              {hasLive && (
                <span
                  className="flex items-center gap-1 font-semibold"
                  style={{ color: "var(--color-live)" }}
                >
                  <span
                    className="fm-pulse inline-block h-[5px] w-[5px] rounded-full"
                    style={{ background: "var(--color-live)" }}
                  />
                  LIVE
                </span>
              )}
              {!loading && !stale && (
                <span data-match-count="" className="dark:text-[#9FB0C7]">
                  {lang === "en"
                    ? filtered
                      ? `${total} of ${totalAll} matches`
                      : `${total} matches`
                    : filtered
                      ? `共 ${total} 场 · 全部 ${totalAll} 场`
                      : `共 ${total} 场`}
                </span>
              )}
            </span>
          </div>

          {/* 筛选 chips：对齐 fotmob 的 直播 / 电视播出 / 开赛时间。
              Round 38：外层不滚动、行尾「全部展开/全部收起」恒定可见；
              只有内层 chips 横向滚动，390 宽下按钮不会被滚出屏。 */}
          <div className="flex items-center gap-1.5 px-4 pb-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
            <Chip
              active={liveOnly}
              onClick={() => {
                // 开「直播」时清掉时段/转播筛选，保证列表条数 = hero 的「正在进行 N 场」
                setLiveOnly((v) => {
                  const next = !v;
                  if (next) {
                    setSlot("all");
                    setTvOnly(false);
                  }
                  return next;
                });
              }}
            >
              <span
                className="mr-1 inline-block h-[5px] w-[5px] rounded-full align-middle"
                style={{ background: liveOnly ? "var(--fm-on-ink)" : "var(--color-live)" }}
              />
              {t("liveNow")}
            </Chip>
            <Chip active={tvOnly} onClick={() => setTvOnly((v) => !v)}>
              {t("tvBroadcast")}
            </Chip>
            {tvOnly ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    data-chip=""
                    type="button"
                    title="选择转播地区"
                    className="t-tab inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--fm-hover)] px-2.5 py-[4px] text-[var(--fm-ink-3)] outline-none dark:bg-[#1E2633] dark:text-[#D8E1EE] dark:ring-1 dark:ring-inset dark:ring-[#2E3A4D]"
                  >
                    {tvRegionName(tvCountry, lang)}
                    <ChevronDown className="size-2.5 opacity-70" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  sideOffset={6}
                  className="max-h-[70vh] min-w-[168px] overflow-y-auto rounded-[10px] border-[var(--fm-line)] bg-[var(--fm-card)]"
                >
                  {TV_QUICK_CODES.map((c) => (
                    <DropdownMenuItem
                      key={c}
                      onSelect={() => setTvCountry(c)}
                      className="gap-1.5 fs-14 font-semibold"
                    >
                      <span className="w-3 shrink-0 fs-14" style={{ color: "var(--color-brand)" }}>
                        {c === tvCountry ? "✓" : ""}
                      </span>
                      {tvRegionName(c, lang)}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator className="bg-[var(--fm-line)]" />
                  {TV_REGIONS.filter((r) => !TV_QUICK_CODES.includes(r.code)).map((r) => (
                    <DropdownMenuItem
                      key={r.code}
                      onSelect={() => setTvCountry(r.code)}
                      className="gap-1.5 fs-14 font-semibold"
                    >
                      <span className="w-3 shrink-0 fs-14" style={{ color: "var(--color-brand)" }}>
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
                  title="按开赛时段筛选"
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-[4px] fs-14 font-semibold outline-none ${
                    slot === "all"
                      ? "bg-[var(--fm-hover)] text-[var(--fm-ink-3)] dark:bg-[#1E2633] dark:text-[#D8E1EE] dark:ring-1 dark:ring-inset dark:ring-[#2E3A4D]"
                      : "bg-[var(--color-brand)] text-[var(--fm-on-ink)]"
                  }`}
                >
                  {t(SLOTS.find((x) => x.key === slot)?.i18n ?? "kickoff")}
                  <ChevronDown className="size-2.5 opacity-70" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                sideOffset={6}
                className="min-w-[128px] rounded-[10px] border-[var(--fm-line)] bg-[var(--fm-card)]"
              >
                {SLOTS.map((x) => (
                  <DropdownMenuItem
                    key={x.key}
                    onSelect={() => setSlot(x.key)}
                    className="gap-1.5 fs-14 font-semibold"
                  >
                    <span className="w-3 shrink-0 fs-14" style={{ color: "var(--color-brand)" }}>
                      {x.key === slot ? "✓" : ""}
                    </span>
                    {t(x.i18n)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {(liveOnly || tvOnly || slot !== "all") && (
              <button
                onClick={() => {
                  setLiveOnly(false);
                  setTvOnly(false);
                  setSlot("all");
                }}
                className="shrink-0 rounded-full bg-[var(--fm-hover)] px-2 py-[3px] fs-14 font-semibold text-[var(--fm-ink-3)] dark:bg-[#1E2633] dark:text-[#D8E1EE] dark:ring-1 dark:ring-inset dark:ring-[#2E3A4D]"
              >
                {t("clear")}
              </button>
            )}
            </div>
            {showFoldButton ? (
              <button
                type="button"
                onClick={toggleAllGroups}
                disabled={foldDisabled}
                aria-label={
                  collapsedCount > 0 ? t("expandAll") : t("collapseAll")
                }
                className="h-8 shrink-0 rounded-full bg-[var(--fm-hover)] px-2.5 fs-14 font-semibold text-[var(--fm-ink-3)] transition-colors hover:bg-[var(--fm-line-soft)] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#1E2633] dark:text-[#D8E1EE] dark:ring-1 dark:ring-inset dark:ring-[#2E3A4D]"
              >
                {collapsedCount > 0 ? t("expandAll") : t("collapseAll")}
              </button>
            ) : null}
          </div>
        </div>

        {stale || (loading && !data) ? (
          <HomeSkeleton />
        ) : err && !data ? (
          <div className="flex flex-col items-center gap-3 px-4 py-16">
            <p className="fs-16" style={{ color: "var(--fm-ink-3)" }}>
              {t("error")} · {err}
            </p>
            <button
              onClick={() => load(date)}
              className="rounded-full px-4 py-1.5 fs-14 font-semibold text-[var(--fm-on-ink)]"
              style={{ background: "var(--color-brand)" }}
            >
              {t("retry")}
            </button>
          </div>
        ) : groups.length === 0 && (onlyFav || liveOnly || tvOnly || slot !== "all") ? (
          <div className="flex flex-col items-center gap-2 px-4 py-16">
            <span className="fs-20 opacity-50">☆</span>
            <p className="fs-16 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
              {liveOnly
                ? "此刻没有正在进行的比赛"
                : tvOnly
                  ? "该地区今天没有电视转播场次"
                  : onlyFav
                    ? "关注的球队今天没有比赛"
                    : "这个时段没有比赛"}
            </p>
            <button
              onClick={() => {
                setOnlyFav(false);
                setLiveOnly(false);
                setTvOnly(false);
                setSlot("all");
              }}
              className="rounded-full px-4 py-1.5 fs-14 font-semibold text-[var(--fm-on-ink)]"
              style={{ background: "var(--color-brand)" }}
            >
              看全部比赛
            </button>
          </div>
        ) : groups.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-4 py-20">
            <span className="fs-20">⚽</span>
            <p className="fs-16 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
              {t("noMatches")}
            </p>
          </div>
        ) : (
          <div className="fm-fade" ref={listRef}>
            {groups.map((lg, i) => (
              <LeagueSection
                key={`${lg.id}-${lg.name}-${filterKey}`}
                league={lg}
                index={i}
                defaultOpen={isGroupOpen(lg, i)}
                listDate={date}
                foldSeq={foldAll.seq}
                foldOpen={foldAll.open}
                onOpenChange={(open) => {
                  setFoldOverrides((prev) => ({
                    ...prev,
                    [foldKeyOf(lg)]: open,
                  }));
                }}
                tvById={tvOnly ? (tvById ?? undefined) : undefined}
              />
            ))}
          </div>
        )}
      </div>

      {/* 移动端：新闻下沉到列表尾部；桌面端由右栏承载 */}
      <div className="lg:hidden">
        <HomeNews lang={lang} />
      </div>

        </div>

        {/* 右栏：新闻流 + 联赛迷你积分榜 */}
        <aside
          data-reveal
          style={{ "--i": 3 } as React.CSSProperties}
          className="sticky top-[68px] hidden lg:block"
        >
          <RightRail lang={lang} />
        </aside>
      </div>
      </div>
    </>
  );
}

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
      data-chip=""
      onClick={onClick}
      className={`t-tab shrink-0 rounded-full px-2.5 py-[3px] transition-colors ${
        active
          ? "bg-[var(--color-brand)] text-[var(--fm-on-ink)]"
          : "bg-[var(--fm-hover)] text-[var(--fm-ink-3)] dark:bg-[#1E2633] dark:text-[#D8E1EE] dark:ring-1 dark:ring-inset dark:ring-[#2E3A4D]"
      }`}
    >
      {children}
    </button>
  );
}

function HomeSkeleton() {
  return (
    <div className="px-3 pb-4">
      {[0, 1, 2].map((s) => (
        <div key={s} className="mb-2">
          <div className="flex items-center gap-2 py-3">
            <div className="fm-skeleton h-4 w-4 rounded-full" />
            <div className="fm-skeleton h-3.5 w-28" />
          </div>
          {[0, 1, 2].map((r) => (
            <div key={r} className="flex items-center gap-3 py-2.5">
              <div className="fm-skeleton h-3 w-8" />
              <div className="flex flex-1 flex-col gap-2">
                <div className="fm-skeleton h-3.5 w-[62%]" />
                <div className="fm-skeleton h-3.5 w-[48%]" />
              </div>
              <div className="fm-skeleton h-3 w-4" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
