"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Loader2, Play } from "lucide-react";
import { useI18n } from "@/lib/i18n";

/**
 * 「比赛集锦」站内播放器（客户端组件）。
 *
 * 默认态（`idle`）只渲染 16:9 封面 + 播放按钮：hls.js 挂在「点击之后的播放 effect」
 * 里用动态 `import("hls.js")` 加载，首屏 / SSR 主包都不包含它，点击前也不会发出
 * 任何视频流请求。
 *
 * 状态机：
 *   idle ──点击──▶ loading ──接口 ok──▶ playing ──致命错误──▶ fallback
 *                            └──接口 ok:false / 未配置代理 / 非原生且 !Hls.isSupported──▶ fallback
 * `fallback` 保留封面作为背景，原位叠一块柔和提示 +「去原站观看」弱链接，绝不黑屏。
 *
 * 播放约束：`<video>` 与外层都不设 `referrerPolicy` —— Cloudflare Worker 白名单按本站
 * Referer / Origin 放行；只有封面图保持 `referrerPolicy="no-referrer"`（hoofoot 图床
 * 按 Referer 防盗链）。接口解析出 `masterUrl` 后：Apple WebKit（Safari/iOS）原生 HLS
 * 直接喂给 `<video>`，其余优先 hls.js（MSE）—— 桌面 Chrome 158+ 也开始原生支持 HLS，
 * 但原生播放拿不到 `levels`、会绕过清晰度胶囊，所以只有 hls.js 不可用时才回退原生；
 * 卸载 / 切换 / 致命错误时一律 `hls.destroy()`。
 *
 * iOS 关键路径：`<video>` 也不设 `crossOrigin` —— AppleCoreMedia 原生 HLS 请求不带
 * Origin/Referer，配上 crossOrigin 反而会触发 CORS 校验、被 Worker 白名单拒绝。组件在
 * 进入视口时静默预取一次接口拿到 `masterUrl`；用户点击时用 `flushSync` 同步挂载
 * `<video>`，再在**同一个 click 手势调用栈内**赋 `src` 并 `play()`——Safari 只认手势内
 * 的 `play()`，异步 effect 里再播会被拒绝（黑屏转圈、时长 `--:--`）。预取未成功时仍走
 * 原异步流程，并由 12s 起播看门狗兜底降级，绝不无限转圈。
 *
 * 清晰度：hls.js 播放态在视频下方渲染一组轻量胶囊（`自动` + 各档高度 / 码率），切换
 * 直接改 `hls.currentLevel`（不中断播放），选择持久化在 `localStorage["of:hl-quality"]`；
 * Apple 原生 HLS / 只有一档 / 尚未拿到 levels 时不渲染（也不留占位）。
 */

/** 播放器状态（同时输出到 `data-hl-state`，供样式与端到端测试定位）。 */
type PlayerState = "idle" | "loading" | "playing" | "fallback";

/** 接口里一个清晰度 / 解说版本（只取 `masterUrl`，其余字段前端不用）。 */
type StreamVariant = {
  label?: unknown;
  videoId?: unknown;
  masterUrl?: unknown;
};

/** `GET /api/highlights/stream` 的返回（成功 / 失败两种形状）。 */
type StreamPayload = {
  ok?: unknown;
  preferred?: StreamVariant | null;
  variants?: StreamVariant[] | null;
};

/** 解析接口最长等待时间：超时按失败降级，避免按钮一直转圈。 */
const REQUEST_TIMEOUT_MS = 15_000;

/** 起播看门狗：进入 playing 后 12s 内仍未拿到可播数据（readyState < 2）则降级。 */
const START_WATCHDOG_MS = 12_000;
/* hls.js（桌面 Chromium）起播通常要等 manifest + 首个分片；跨境链路偶发 10s+，
   用更宽松的 30s 兜底，且首个分片加载成功即解除，避免弱网误降级。 */
const HLS_START_WATCHDOG_MS = 30_000;

/** `HTMLMediaElement.readyState` 的 HAVE_CURRENT_DATA：已有当前帧数据、可出画面。 */
const READY_STATE_HAVE_CURRENT_DATA = 2;

/** 视口预热：播放器进入视口前 260px 即开始静默解析 masterUrl。 */
const PREFETCH_ROOT_MARGIN = "260px 0px";

/** 视口预热解析的缓存条目（只写 ref，不触发渲染、不改变 UI 状态）。 */
type PrefetchEntry = {
  /** 发起请求时的 pageUrl；切场后旧结果直接丢弃。 */
  pageUrl: string;
  /** pending（请求中）/ done（拿到可播地址）/ failed（失败，点击时重新请求）。 */
  status: "pending" | "done" | "failed";
  /** 解析出的 masterUrl；请求中 / 失败时为 null。 */
  url: string | null;
  /** 进行中的请求（切场 / 卸载时 abort）；请求结束后为 null。 */
  controller: AbortController | null;
};

const TEXT = {
  zh: {
    title: "比赛集锦",
    play: "播放比赛集锦",
    loading: "正在准备播放…",
    unavailable: "暂无法站内播放",
    retry: "重试播放",
    quality: "清晰度",
    auto: "自动",
  },
  en: {
    title: "Match highlights",
    play: "Play match highlights",
    loading: "Preparing playback…",
    unavailable: "In-site playback unavailable",
    retry: "Retry",
    quality: "Quality",
    auto: "Auto",
  },
} as const;

/** 无封面 / 封面加载失败时的冷雾渐变兜底（浅色、深色都可读）。 */
const COVER_FALLBACK = {
  backgroundColor: "var(--fm-surface-2)",
  backgroundImage:
    "radial-gradient(120% 130% at 12% 0%, color-mix(in srgb, var(--blue) 26%, transparent) 0%, transparent 58%), " +
    "radial-gradient(120% 140% at 90% 100%, color-mix(in srgb, var(--garnet) 20%, transparent) 0%, transparent 62%)",
} as const;

/** 封面压暗渐变：保证左上标题、居中播放按钮在任意缩略图上都可读。 */
const COVER_SCRIM =
  "linear-gradient(180deg, rgba(8, 12, 20, 0.54) 0%, rgba(8, 12, 20, 0.16) 30%, rgba(8, 12, 20, 0.14) 58%, rgba(8, 12, 20, 0.64) 100%)";

/** 只接受 http(s) 绝对地址，避免脏数据变成 javascript: 外链。 */
function httpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = value.trim();
  return /^https?:\/\//i.test(raw) ? raw : null;
}

/** 接口返回的 `masterUrl` → 可播放地址：http(s) 或同源相对路径，其余协议丢弃。 */
function playableUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw, window.location.origin);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

/** 从接口返回里取第一条可播放的 master URL（preferred 优先，variants 兜底）。 */
function pickMasterUrl(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const { ok, preferred, variants } = payload as StreamPayload;
  if (ok !== true) return null;

  const candidates: unknown[] = [];
  if (preferred && typeof preferred === "object") {
    candidates.push(preferred.masterUrl);
  }
  if (Array.isArray(variants)) {
    for (const variant of variants) {
      if (variant && typeof variant === "object") {
        candidates.push(variant.masterUrl);
      }
    }
  }

  for (const candidate of candidates) {
    const url = playableUrl(candidate);
    if (url) return url;
  }
  return null;
}

/** 请求站内播放解析接口；`fresh` 带 `refresh=1` 绕过 30 天 SQLite 缓存（视频 id 轮换后取新一批）。 */
async function requestStreamPayload(
  pageUrl: string,
  opts: { fresh?: boolean; signal?: AbortSignal } = {},
): Promise<unknown> {
  const query = `/api/highlights/stream?pageUrl=${encodeURIComponent(pageUrl)}${
    opts.fresh ? "&refresh=1" : ""
  }`;
  const response = await fetch(query, {
    method: "GET",
    headers: { accept: "application/json" },
    cache: "no-store",
    signal: opts.signal,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** 自动播放被浏览器拦截时静默忽略：控件仍在，用户可手动播。 */
function safePlay(video: HTMLVideoElement): void {
  const retryMuted = (): void => {
    if (video.muted) return;
    /* 自动播放策略（NotAllowedError）拦下带声音的 play() 时，静音再试一次：
       画面先动起来，用户仍可用原生控制条恢复音量；否则视频会停在首帧黑屏。 */
    video.muted = true;
    try {
      void video.play().catch(() => {});
    } catch {
      /* ignored */
    }
  };
  try {
    const played = video.play();
    if (played && typeof played.catch === "function") {
      void played.catch((error: unknown) => {
        const name = error instanceof Error ? error.name : "";
        if (name === "NotAllowedError") retryMuted();
      });
    }
  } catch {
    retryMuted();
  }
}

/**
 * 原生 HLS 同步起播（iOS 关键）：必须在用户手势调用栈内调用，赋 `src` 后立刻 `play()`。
 *
 * 单独抽成模块级函数有两个原因：
 * 1. 手势链要求「挂载 `<video>` → 赋 src → play()」全部同步执行，不能落到 effect 里；
 * 2. React Compiler 的 `react-hooks/immutability` 会把组件体内对播放器 DOM 的 src
 *    赋值误判为「修改 effect 用到的值」，放到组件外就是对真实 DOM 节点的直接操作。
 *
 * `src` 赋值若同步抛错会向上抛给调用方降级；`play()` 的 rejection 由 `safePlay` 吞掉
 * （自动播放被拦截时保留原生控件，源错误交给 12s 看门狗）。
 */
function startNativePlaybackNow(video: HTMLVideoElement, url: string): void {
  video.src = url;
  safePlay(video);
}

/**
 * 是否走 Apple 原生 HLS（Safari / iOS / iPadOS）。
 *
 * 和播放 effect 里的判断保持一致：桌面 Chromium 158+ 的
 * `canPlayType("application/vnd.apple.mpegurl")` 也返回 "maybe"，但原生播放拿不到
 * `levels`、清晰度胶囊会消失，所以只有 Apple WebKit 才走原生分支。
 */
function prefersNativeHls(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (!/Apple/i.test(window.navigator.vendor || "")) return false;
    const probe = document.createElement("video");
    return Boolean(probe.canPlayType("application/vnd.apple.mpegurl"));
  } catch {
    return false;
  }
}

/** 12s 起播看门狗的句柄：`dispose()` 幂等，必须在 effect cleanup / 切场 / 卸载时调用。 */
type PlaybackGuard = {
  dispose: () => void;
};

/**
 * 挂「起播超时守卫」：
 * - `playing` / `loadeddata` / `canplay` 且 `readyState >= 2` → 播放成功，解除计时器；
 * - `<video>` 触发 `error` → 立即 `onFail()`；
 * - 12s 到点仍 `readyState < 2`（HAVE_CURRENT_DATA）→ `onFail()`。
 *
 * 这样即使踩到 Worker 鉴权 / 网络挂起 / 原生解码失败，也只会短暂转圈后原位降级，
 * 不会无限黑屏。返回的 guard 由调用方负责 dispose。
 */
function armPlaybackGuard(
  video: HTMLVideoElement,
  onFail: () => void,
  timeoutMs: number = START_WATCHDOG_MS,
): PlaybackGuard {
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function clearTimer(): void {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  }

  function handleError(): void {
    if (disposed) return;
    dispose();
    onFail();
  }

  function handleReady(): void {
    if (disposed) return;
    if (video.readyState >= READY_STATE_HAVE_CURRENT_DATA) clearTimer();
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    clearTimer();
    video.removeEventListener("error", handleError);
    video.removeEventListener("playing", handleReady);
    video.removeEventListener("loadeddata", handleReady);
    video.removeEventListener("canplay", handleReady);
  }

  video.addEventListener("error", handleError);
  video.addEventListener("playing", handleReady);
  video.addEventListener("loadeddata", handleReady);
  video.addEventListener("canplay", handleReady);

  timer = setTimeout(() => {
    timer = null;
    if (disposed) return;
    if (video.readyState < READY_STATE_HAVE_CURRENT_DATA) handleError();
  }, timeoutMs);

  return { dispose };
}

/**
 * 清晰度选项（胶囊里的一项）。
 *
 * `key` 是 React 列表 / 选中态的唯一标识，按 hls.js `levels` 下标生成
 * （`level-3`）：同高度的多档也不会撞 key。
 *
 * `q` 是写进 `data-q` 与 `localStorage["of:hl-quality"]` 的稳定标识：
 * - `auto`：自动档（`hls.currentLevel = -1`，由 hls.js 自行挑档）；
 * - 高度字符串（如 `"720"`）：该高度的首档；
 * - `"720-3"`：同高度的后续档位（追加 levels 下标消歧）；
 * - `level-N`：`height` 缺失 / 为 0 的档位，显示为码率（无码率时 `Level N`）。
 */
type QualityOption = {
  /** React key / 选中态标识：`auto` 或 `level-${levelIndex}`。 */
  key: string;
  /** `data-q` 与偏好存储标识：`auto`、`"720"`、`"720-3"`、`level-2`。 */
  q: string;
  /** 真实高度；自动档 / 未知高度为 0。 */
  height: number;
  /** 码率（bps）；未知为 0。 */
  bitrate: number;
  /** 该档在 hls.js `levels` 里的下标；自动档为 -1。 */
  levelIndex: number;
  /** 胶囊文案；自动档为空字符串（渲染时用 i18n 文案）。 */
  label: string;
  /** 悬停提示（高度 + 码率）；自动档为空字符串。 */
  title: string;
};

/** hls.js 实例里清晰度切换用得到的最小结构（hls.js 是动态 import，不静态引它的类型）。 */
type HlsQualityControl = {
  readonly levels: ReadonlyArray<{ height?: number; bitrate?: number }>;
  currentLevel: number;
};

/** 清晰度偏好的 localStorage 键：值为 `"auto"`、高度字符串（如 `"720"`）或 `level-N`。 */
const QUALITY_STORAGE_KEY = "of:hl-quality";

/** 自动档的标识（`hls.currentLevel = -1`，由 hls.js 自行挑档）。 */
const AUTO_QUALITY_KEY = "auto";

/** 码率 → 胶囊兜底文案：`10.6M`；未知码率返回空串。 */
function formatBitrate(bitrate: number): string {
  if (!Number.isFinite(bitrate) || bitrate <= 0) return "";
  return `${(bitrate / 1e6).toFixed(1)}M`;
}

/**
 * hls.js `levels` → 胶囊选项：
 * - `auto` 恒在首位（`levelIndex = -1`）；
 * - **每个 level 都保留**（不按高度去重），按高度从高到低、同高度按码率从高到低；
 * - 同高度第二档起在 label 追加码率消歧（`1080p·8.0M`），`title` 里始终带码率；
 * - 高度缺失 / 为 0 的档用码率兜底 label（如 `8.0M`），排在真实高度之后。
 */
function buildQualityOptions(
  levels: ReadonlyArray<{ height?: number; bitrate?: number }>,
): QualityOption[] {
  const parsed = levels.map((level, levelIndex) => {
    const height =
      typeof level.height === "number" && Number.isFinite(level.height)
        ? Math.round(level.height)
        : 0;
    const bitrate =
      typeof level.bitrate === "number" && Number.isFinite(level.bitrate)
        ? level.bitrate
        : 0;
    return { levelIndex, height: height > 0 ? height : 0, bitrate };
  });

  const known = parsed
    .filter((level) => level.height > 0)
    .sort(
      (a, b) =>
        b.height - a.height ||
        b.bitrate - a.bitrate ||
        a.levelIndex - b.levelIndex,
    );
  const unknown = parsed
    .filter((level) => level.height <= 0)
    .sort((a, b) => b.bitrate - a.bitrate || a.levelIndex - b.levelIndex);

  const options: QualityOption[] = [
    {
      key: AUTO_QUALITY_KEY,
      q: AUTO_QUALITY_KEY,
      height: 0,
      bitrate: 0,
      levelIndex: -1,
      label: "",
      title: "",
    },
  ];

  const heightCounts = new Map<number, number>();
  for (const level of known) {
    const ordinal = (heightCounts.get(level.height) ?? 0) + 1;
    heightCounts.set(level.height, ordinal);
    const bitrateLabel = formatBitrate(level.bitrate);
    options.push({
      key: `level-${level.levelIndex}`,
      q:
        ordinal === 1
          ? String(level.height)
          : `${level.height}-${level.levelIndex}`,
      height: level.height,
      bitrate: level.bitrate,
      levelIndex: level.levelIndex,
      label:
        ordinal === 1 || !bitrateLabel
          ? `${level.height}p`
          : `${level.height}p·${bitrateLabel}`,
      title: bitrateLabel
        ? `${level.height}p · ${bitrateLabel}bps`
        : `${level.height}p`,
    });
  }

  for (const level of unknown) {
    const bitrateLabel = formatBitrate(level.bitrate);
    options.push({
      key: `level-${level.levelIndex}`,
      q: `level-${level.levelIndex}`,
      height: 0,
      bitrate: level.bitrate,
      levelIndex: level.levelIndex,
      label: bitrateLabel || `Level ${level.levelIndex}`,
      title: bitrateLabel ? `${bitrateLabel}bps` : `Level ${level.levelIndex}`,
    });
  }

  return options;
}

/** 读取清晰度偏好；无痕模式 / 存储被禁用时静默返回 `null`（回落到 auto）。 */
function readQualityPreference(): string | null {
  try {
    const raw = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

/** 写入清晰度偏好；无痕模式 / 配额满 / 存储被禁用时静默忽略。 */
function writeQualityPreference(key: string): void {
  try {
    window.localStorage.setItem(QUALITY_STORAGE_KEY, key);
  } catch {
    /* 忽略：隐私模式或存储被禁用 */
  }
}

/** 在选项里找与已存偏好匹配的一档：优先稳定标识 `q`，兼容旧版本存下的 `key`。 */
function findPreferredOption(
  options: QualityOption[],
  preference: string | null,
): QualityOption | null {
  if (!preference || preference === AUTO_QUALITY_KEY) return null;
  return (
    options.find(
      (option) => option.q === preference || option.key === preference,
    ) ?? null
  );
}

/** 胶囊显示名：自动档用当前语言文案，其余用选项自带的 label（高度 / 码率兜底）。 */
function qualityLabel(option: QualityOption, autoLabel: string): string {
  return option.key === AUTO_QUALITY_KEY ? autoLabel : option.label;
}

export function HighlightPlayer({
  pageUrl,
  thumbnailUrl,
  title,
  streamEnabled,
  sourceLabel,
}: {
  /** hoofoot 详情页绝对地址，作为接口入参与降级外链。 */
  pageUrl: string;
  /** 16:9 封面（http(s) 绝对地址）；为空或加载失败时显示冷雾渐变兜底。 */
  thumbnailUrl?: string | null;
  /** 集锦标题，仅用于播放按钮的无障碍标签。 */
  title?: string | null;
  /**
   * 是否允许站内播放（服务端按运行时 `NEXT_PUBLIC_HL_PROXY_BASE` 判定后传入）；
   * 未配置时直接进入降级态，不发播放请求。
   */
  streamEnabled?: boolean;
  /** 右下角来源标注（如「来源：Hoofoot」），与清晰度胶囊同一行、右对齐；不传则不渲染。 */
  sourceLabel?: string;
}) {
  const { lang } = useI18n();
  const t = TEXT[lang];

  /**
   * 是否允许站内播放：由服务端 `HighlightSection` 读取 `NEXT_PUBLIC_HL_PROXY_BASE`
   * 后以纯布尔传入。客户端不再自己读公共环境变量 —— 未命中降级路径时客户端 bundle
   * 可能根本没有内联该变量，读 `process.env` 会有运行期风险；缺省按 true 处理，
   * 真请求失败时接口会返回 `ok:false`，仍会原地降级，不会黑屏。
   */
  const enabled = streamEnabled ?? true;
  const [state, setState] = useState<PlayerState>(
    enabled ? "idle" : "fallback",
  );
  const [masterUrl, setMasterUrl] = useState<string | null>(null);
  const [brokenThumb, setBrokenThumb] = useState<string | null>(null);
  /* 清晰度：`qualityOptions` 在 hls.js 的 MANIFEST_PARSED / LEVELS_UPDATED / LEVEL_LOADED
     后统一刷新（同一套 `syncQualityOptions`）；`levelCount` 记录原始 `hls.levels.length`。 */
  const [qualityOptions, setQualityOptions] = useState<QualityOption[]>([]);
  const [levelCount, setLevelCount] = useState(0);
  const [selectedQuality, setSelectedQuality] = useState(AUTO_QUALITY_KEY);
  const [nativeHls, setNativeHls] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<HlsQualityControl | null>(null);
  /* 事件回调里读实时值，避免拿到旧的渲染闭包（levels 刷新 / 用户点选都写这两个 ref）。 */
  const qualityOptionsRef = useRef<QualityOption[]>([]);
  const selectedQualityRef = useRef(AUTO_QUALITY_KEY);
  const lastPageUrlRef = useRef(pageUrl);
  /* 播放器舞台：IntersectionObserver 的观察目标（进入视口附近即静默预热解析）。 */
  const stageRef = useRef<HTMLDivElement | null>(null);
  /* 视口预热结果：只写 ref、不改 UI 状态；点击时同步读取（iOS 手势内起播用）。 */
  const prefetchRef = useRef<PrefetchEntry | null>(null);
  /* 12s 起播看门狗句柄：原生 / hls.js 共用，切场 / 卸载时 dispose。 */
  const playbackGuardRef = useRef<PlaybackGuard | null>(null);
  /* 点击手势内已同步起播的 masterUrl：playing effect 看到它就不再重复赋 src（会打断起播）。 */
  const syncNativeStartRef = useRef<string | null>(null);
  /** 「重试播放」或致命错误时跳过 30 天缓存，换一批新视频 id（视频 id 会随 Worker 侧轮换失效）。 */
  const forceFreshRef = useRef(false);
  /** 已经为哪个 masterUrl 做过一次自动 fresh 重试，避免循环。 */
  const freshRetryRef = useRef<string | null>(null);

  /** 同一组件实例被换成另一场集锦时从头开始（兜底；调用方通常会给 key 强制重挂）。 */
  useEffect(() => {
    if (lastPageUrlRef.current === pageUrl) return;
    lastPageUrlRef.current = pageUrl;
    syncNativeStartRef.current = null;
    playbackGuardRef.current?.dispose();
    playbackGuardRef.current = null;
    setState(enabled ? "idle" : "fallback");
    setMasterUrl(null);
    setBrokenThumb(null);
    setNativeHls(false);
    qualityOptionsRef.current = [];
    setQualityOptions([]);
    setLevelCount(0);
    selectedQualityRef.current = AUTO_QUALITY_KEY;
    setSelectedQuality(AUTO_QUALITY_KEY);
  }, [enabled, pageUrl]);

  /**
   * 视口预热解析：播放器舞台进入视口附近（rootMargin 260px）且允许站内播放时，静默请求
   * 一次 `/api/highlights/stream`，把 `masterUrl` 提前放进 ref —— 不改变 UI 状态、不显示
   * loading、失败也不提示（用户点击时还会按原异步流程重新请求一次）。
   *
   * 目的：iOS/Safari 只认用户手势内的 `play()`。预取完成后点击播放时，就能在同一个
   * click 调用栈里完成「挂载 `<video>` → 赋 src → play()」（见 `handlePlay`），
   * 避免异步 fetch 之后 `play()` 脱离手势被拒（黑屏转圈、时长 `--:--`）。
   *
   * 切场 / 卸载：disconnect observer 并 abort 进行中的请求，清空预取结果。
   */
  useEffect(() => {
    if (!enabled) return;
    const stage = stageRef.current;
    if (!stage || typeof IntersectionObserver === "undefined") return;

    let disposed = false;

    const prefetch = async (): Promise<void> => {
      const existing = prefetchRef.current;
      if (
        existing &&
        existing.pageUrl === pageUrl &&
        (existing.status === "pending" || existing.status === "done")
      ) {
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      prefetchRef.current = {
        pageUrl,
        status: "pending",
        url: null,
        controller,
      };

      /** 只有仍属于同一个 pageUrl 的请求才能写结果（切场后旧结果直接丢弃）。 */
      const settle = (url: string | null): void => {
        if (disposed) return;
        const current = prefetchRef.current;
        if (!current || current.pageUrl !== pageUrl) return;
        prefetchRef.current = {
          pageUrl,
          status: url ? "done" : "failed",
          url,
          controller: null,
        };
      };

      try {
        const response = await fetch(
          `/api/highlights/stream?pageUrl=${encodeURIComponent(pageUrl)}`,
          {
            method: "GET",
            headers: { accept: "application/json" },
            cache: "no-store",
            signal: controller.signal,
          },
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload: unknown = await response.json();
        settle(pickMasterUrl(payload));
      } catch {
        /* 预热失败静默忽略：点击时走原异步流程，失败再降级。 */
        settle(null);
      } finally {
        clearTimeout(timer);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (disposed) return;
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void prefetch();
      },
      { rootMargin: PREFETCH_ROOT_MARGIN, threshold: 0 },
    );
    observer.observe(stage);

    return () => {
      disposed = true;
      observer.disconnect();
      const entry = prefetchRef.current;
      if (entry && entry.pageUrl === pageUrl) {
        entry.controller?.abort();
        prefetchRef.current = null;
      }
    };
  }, [enabled, pageUrl]);

  /** loading：请求站内播放解析接口；未返回可播地址或请求失败一律降级，不重试。 */
  useEffect(() => {
    if (state !== "loading") return;

    const controller = new AbortController();
    let cancelled = false;

    const fresh = forceFreshRef.current;
    forceFreshRef.current = false;
    /* refresh=1 时服务端可能拉起 headless 解析器（约 30s），给足时间，避免被 15s 超时打断。 */
    const timer = setTimeout(
      () => controller.abort(),
      fresh ? 90_000 : REQUEST_TIMEOUT_MS,
    );

    const load = async () => {
      try {
        const payload = await requestStreamPayload(pageUrl, {
          fresh,
          signal: controller.signal,
        });
        const url = pickMasterUrl(payload);
        if (cancelled) return;
        if (url) {
          setMasterUrl(url);
          setState("playing");
        } else {
          setState("fallback");
        }
      } catch {
        if (!cancelled) setState("fallback");
      } finally {
        clearTimeout(timer);
      }
    };

    void load();

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [pageUrl, state]);

  /**
   * playing：Apple WebKit（Safari/iOS）走原生 HLS，其余优先 hls.js（MSE）；致命错误 → 降级并销毁实例。
   *
   * 注意：桌面 Chrome 158+ 的 `canPlayType("application/vnd.apple.mpegurl")` 也返回 "maybe"，
   * 但原生播放拿不到 `hls.levels`，清晰度胶囊就永远无法出现；所以只在 hls.js 不可用
   * （没有 MSE）且平台原生支持时才回退原生播放。
   *
   * 「已起播」有两种来源：
   * - 点击手势内同步起播（`handlePlay` 里 flushSync + src + play，见 `syncNativeStartRef`）：
   *   本 effect 只接管 12s 看门狗，不再重复赋 src，避免打断手势起播；
   * - 原异步流程（loading → 接口 → playing）：由本 effect 设置 src / 初始化 hls.js。
   */
  useEffect(() => {
    if (state !== "playing" || !masterUrl) return;
    const video = videoRef.current;
    if (!video) return;

    let disposed = false;
    /** 只保留 `destroy` 的最小结构类型即可，hls.js 本身是动态 import 的。 */
    let hls: { destroy(): void } | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let usingNative = false;

    /** 播放失败：交给 effect cleanup 销毁本次会话，状态切到降级（保留封面 + 外链）。 */
    const failPlayback = (): void => {
      if (disposed) return;
      setState("fallback");
    };

    /** 挂起播看门狗：readyState 到 2 或 playing 事件即解除；超时 / error 则降级。 */
    const armGuard = (timeoutMs?: number): void => {
      playbackGuardRef.current?.dispose();
      playbackGuardRef.current = armPlaybackGuard(video, failPlayback, timeoutMs);
    };

    /** 原生 HLS 直接喂 `<video>`：档位由系统接管，没有可控的 levels → 胶囊隐藏。 */
    const startNativePlayback = (): void => {
      usingNative = true;
      setNativeHls(true);
      armGuard();
      video.src = masterUrl;
      safePlay(video);
    };

    /* 点击手势内已经同步起播过（仅「预取成功 + Apple 原生 HLS」路径）：不再碰 src。 */
    const syncStartedUrl = syncNativeStartRef.current;
    syncNativeStartRef.current = null;
    const startedInGesture = Boolean(
      syncStartedUrl && syncStartedUrl === masterUrl,
    );

    const nativeSupport = Boolean(
      video.canPlayType("application/vnd.apple.mpegurl"),
    );
    /* Apple WebKit（Safari/iOS）保留原生 HLS；桌面 Chromium 虽有原生 HLS 也走 hls.js。 */
    const appleWebKit = /Apple/i.test(navigator.vendor || "");
    if (startedInGesture) {
      usingNative = true;
      setNativeHls(true);
      /* 点击处理器已挂好 guard；极端情况下补挂一次，保证仍有 12s 兜底。 */
      if (!playbackGuardRef.current) armGuard();
      if (video.error) failPlayback();
    } else if (nativeSupport && appleWebKit) {
      startNativePlayback();
    } else {
      void (async () => {
        try {
          /* 只在这里（点击后、真正播放时）加载 hls.js：首屏与 SSR 主包不含它。 */
          const { default: Hls } = await import("hls.js");
          if (disposed) return;
          if (!Hls.isSupported()) {
            /* 没有 MSE：平台原生 HLS 还能播就用原生（胶囊隐藏），否则降级。 */
            if (nativeSupport) {
              startNativePlayback();
              return;
            }
            setState("fallback");
            return;
          }

          const hlsInstance = new Hls({ maxBufferLength: 30 });
          hls = hlsInstance;
          hlsRef.current = hlsInstance;
          /* hls.js 路径：30s 兜底 + 首个分片加载成功即解除（跨境弱网起播可能超过 12s）。 */
          armGuard(HLS_START_WATCHDOG_MS);
          hlsInstance.on(Hls.Events.FRAG_LOADED, () => {
            playbackGuardRef.current?.dispose();
            playbackGuardRef.current = null;
          });

          /** 用实例实时 `levels` 重建胶囊（不在回调里读渲染闭包，避免拿到旧 options）。 */
          const syncQualityOptions = (): QualityOption[] => {
            const levels = hlsInstance.levels;
            const options = buildQualityOptions(levels);
            qualityOptionsRef.current = options;
            setQualityOptions(options);
            setLevelCount(levels.length);
            return options;
          };
          const setSelection = (key: string): void => {
            selectedQualityRef.current = key;
            setSelectedQuality(key);
          };
          /* 偏好只在首个 MANIFEST_PARSED 应用一次；后续刷新只保证选中项仍存在。 */
          let preferenceApplied = false;
          const applyPreference = (options: QualityOption[]): void => {
            if (preferenceApplied) return;
            preferenceApplied = true;
            const preferred = findPreferredOption(
              options,
              readQualityPreference(),
            );
            if (preferred) {
              hlsInstance.currentLevel = preferred.levelIndex;
              setSelection(preferred.key);
            } else {
              hlsInstance.currentLevel = -1;
              setSelection(AUTO_QUALITY_KEY);
            }
          };
          const keepSelectionValid = (options: QualityOption[]): void => {
            const selected = selectedQualityRef.current;
            if (selected === AUTO_QUALITY_KEY) return;
            if (options.some((option) => option.key === selected)) return;
            hlsInstance.currentLevel = -1;
            setSelection(AUTO_QUALITY_KEY);
          };
          const refresh = (applyStoredPreference: boolean): void => {
            const options = syncQualityOptions();
            if (applyStoredPreference) applyPreference(options);
            else keepSelectionValid(options);
          };

          /* 三个事件都刷新同一套选项：master 解析、levels 增量更新、变体 playlist 加载完成。 */
          hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
            if (disposed) return;
            refresh(true);
            safePlay(video);
          });
          hlsInstance.on(Hls.Events.LEVELS_UPDATED, () => {
            if (disposed) return;
            refresh(false);
          });
          hlsInstance.on(Hls.Events.LEVEL_LOADED, () => {
            if (disposed) return;
            refresh(false);
          });
          hlsInstance.on(Hls.Events.ERROR, (_event, data) => {
            if (!data.fatal) return;
            if (hls) {
              try {
                hls.destroy();
              } catch {
                /* 销毁失败也继续降级 */
              }
              hls = null;
            }
            hlsRef.current = null;
            if (disposed) return;
            /*
             * 403/404 最常见的原因是 Worker 侧视频 id 轮换：SQLite 里 30 天的旧 id 已失效。
             * 每个 masterUrl 只自动换一次新 id（refresh=1），拿到新地址后 effect 会重启播放；
             * 再失败才真正降级，避免无限重试。
             */
            if (freshRetryRef.current === masterUrl) {
              setState("fallback");
              return;
            }
            freshRetryRef.current = masterUrl;
            void (async () => {
              try {
                const payload = await requestStreamPayload(pageUrl, { fresh: true });
                const next = pickMasterUrl(payload);
                if (!disposed && next && next !== masterUrl) setMasterUrl(next);
                else if (!disposed) setState("fallback");
              } catch {
                if (!disposed) setState("fallback");
              }
            })();
          });

          hlsInstance.loadSource(masterUrl);
          hlsInstance.attachMedia(video);

          /* 极端情况下 levels 在 MANIFEST_PARSED 之后才补齐：800ms 后再读一次兜底。 */
          retryTimer = setTimeout(() => {
            if (disposed || !hlsRef.current) return;
            if (qualityOptionsRef.current.length > 1) return;
            refresh(false);
          }, 800);
        } catch {
          hlsRef.current = null;
          if (!disposed) setState("fallback");
        }
      })();
    }

    return () => {
      disposed = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      hlsRef.current = null;
      if (hls) {
        try {
          hls.destroy();
        } catch {
          /* 忽略重复销毁 */
        }
        hls = null;
      }
      /* 看门狗（12s 计时器 + video error/ready 监听）统一在这里解除。 */
      playbackGuardRef.current?.dispose();
      playbackGuardRef.current = null;
      if (usingNative) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
    };
  }, [masterUrl, state]);

  /* 封面图仅用于打开舞台（idle/loading）与异常降级（fallback）：
     进入 playing 后从 DOM 彻底卸载，否则绝对定位的封面会盖住 <video> 与原生控制条。 */
  const coverImage =
    thumbnailUrl && brokenThumb !== thumbnailUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={thumbnailUrl}
        alt=""
        loading="lazy"
        decoding="async"
        /* hoofoot 图床按 Referer 防盗链：封面必须不带 Referer，否则 403 只剩兜底渐变。
           （视频链路相反：绝不能加 no-referrer，Worker 白名单要校验本站 Referer/Origin。） */
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover"
        onError={() => setBrokenThumb(thumbnailUrl)}
      />
    ) : null;

  const playLabel = title ? `${t.play}：${title}` : t.play;

  /** 切换清晰度：立即更新选中态（hls.js 会无中断地切轨）并持久化；auto 对应 currentLevel = -1。 */
  const selectQuality = (option: QualityOption): void => {
    selectedQualityRef.current = option.key;
    setSelectedQuality(option.key);
    writeQualityPreference(option.q);
    const hls = hlsRef.current;
    if (!hls) return;
    try {
      hls.currentLevel = option.levelIndex;
    } catch {
      /* 实例已销毁（降级 / 切场中）：忽略；选中态按用户点击保留 */
    }
  };

  /* 清晰度胶囊仅在「hls.js 播放 + 至少一档」时出现（含自动档即 ≥2 项）；Apple 原生 HLS、
     单档流、以及还没拿到 levels 时都不渲染，也不预留空白占位。 */
  const qualityBarVisible =
    state === "playing" && !nativeHls && qualityOptions.length >= 2;

  /** 读取视口预热结果：只接受仍属于当前 pageUrl 且已成功的 masterUrl。 */
  const prefetchedMasterUrl = (): string | null => {
    const entry = prefetchRef.current;
    if (!entry || entry.pageUrl !== pageUrl || entry.status !== "done") {
      return null;
    }
    return entry.url;
  };

  /**
   * 点击播放。iOS/Safari 关键路径：视口预热已拿到 masterUrl 且走原生 HLS 时，用
   * `flushSync` 先把 `<video>` 同步挂到 DOM，再在**同一个 click 手势调用栈内**赋 src 并
   * `play()` —— Safari 只认手势内的 `play()`；放到异步 effect 里再播会被拒绝，表现就是
   * 黑屏转圈、时长 `--:--`。
   *
   * 其余情况（桌面 hls.js / 未预取 / 预取失败）保持原异步流程：loading → 接口 → playing，
   * 并由 12s 起播看门狗兜底降级。
   */
  const handlePlay = (): void => {
    if (!enabled) {
      setState("fallback");
      return;
    }

    const fresh = state === "fallback";
    if (fresh) freshRetryRef.current = null;
    const prefetched = fresh ? null : prefetchedMasterUrl();
    if (prefetched && prefersNativeHls()) {
      let video: HTMLVideoElement | null = null;
      /*
       * 先落「手势内起播」标记，再 flushSync：flushSync 会同步 flush 被动 effect，
       * playing effect 会先于本函数下面的赋值运行。若那时 ref 还是空，effect 的
       * startedInGesture 为 false，会自己再 `video.src = masterUrl; play()` 一次，
       * 同一次手势内重复 load 可能打断首次起播。预置 ref 后 effect 只补挂看门狗，
       * 不会碰 src / 不再 play()，真正的起播由下面的 startNativePlaybackNow 完成。
       */
      syncNativeStartRef.current = prefetched;
      try {
        flushSync(() => {
          setMasterUrl(prefetched);
          setNativeHls(true);
          setState("playing");
        });
        video = videoRef.current;
      } catch {
        /* flushSync 极端失败（不在事件上下文等）：回落到原异步流程。 */
        syncNativeStartRef.current = null;
        video = null;
      }

      if (video) {
        playbackGuardRef.current?.dispose();
        playbackGuardRef.current = armPlaybackGuard(video, () =>
          setState("fallback"),
        );
        try {
          startNativePlaybackNow(video, prefetched);
        } catch {
          playbackGuardRef.current?.dispose();
          playbackGuardRef.current = null;
          syncNativeStartRef.current = null;
          setState("fallback");
        }
        return;
      }
      syncNativeStartRef.current = null;
    }

    /* 原异步流程：loading 态 effect 负责请求；顺手中止还在路上的预取，避免重复解析。 */
    if (fresh) forceFreshRef.current = true;
    const pending = prefetchRef.current;
    if (pending && pending.pageUrl === pageUrl && pending.status === "pending") {
      pending.controller?.abort();
      prefetchRef.current = null;
    }
    setState("loading");
  };

  return (
    <div
      data-hl-stage="1"
      data-hl-state={state}
      data-hl-levels={levelCount}
      aria-busy={state === "loading" || undefined}
      className="w-full"
    >
      {/* 16:9 舞台：封面 / 播放按钮 / 视频 / 降级提示都在这一层里，底部信息行放在舞台外，
          这样清晰度胶囊不会压缩视频画面，也不会覆盖原生控制条。
          视觉只走令牌：舞台上的文字 --hero-ink*、玻璃底 --hero-glass、阴影 --sh-3；
          封面压暗渐变 COVER_SCRIM / 加载遮罩是照片蒙版，保留字面量。 */}
      <div
        ref={stageRef}
        className="relative aspect-[16/9] w-full overflow-hidden rounded-md border border-[var(--fm-line)] bg-[var(--fm-card)]"
        style={COVER_FALLBACK}
      >
      {state === "playing" ? null : coverImage}

      {state !== "playing" ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ background: COVER_SCRIM }}
        />
      ) : null}

      {state !== "playing" ? (
        <span
          className="pointer-events-none absolute left-3 top-3 z-[2] fs-13 font-semibold"
          style={{ color: "var(--hero-ink)", textShadow: "var(--hero-text-shadow)" }}
        >
          {t.title}
        </span>
      ) : null}

      {state === "idle" ? (
        /* 播放按钮铺满整个 16:9 区域（点击目标），视觉上仍是居中的品牌蓝圆钮：
           悬停放大交给 globals.css 里现有的 `button:not(:disabled):hover { scale: 1.05 }`，
           独立 scale 属性不会覆盖任何 transform / translate 定位。 */
        <button
          type="button"
          onClick={handlePlay}
          data-hl-play="1"
          aria-label={playLabel}
          // 舞台 overflow-hidden 会裁掉外扩的焦点环 → fm-focus-inset 改为内描边
          className="fm-focus-inset absolute inset-0 z-10 grid cursor-pointer place-items-center rounded-md"
        >
          <span
            aria-hidden="true"
            className="grid size-12 place-items-center rounded-full sm:size-14"
            style={{
              background: "var(--blue)",
              color: "var(--fm-on-accent)",
              boxShadow: "var(--sh-3)",
            }}
          >
            <Play size={22} strokeWidth={0} fill="currentColor" />
          </span>
        </button>
      ) : null}

      {state === "loading" ? (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 z-10 grid place-items-center"
          style={{ background: "rgba(8, 12, 20, 0.3)" }}
        >
          <div className="flex flex-col items-center gap-2">
            <span
              className="grid size-11 place-items-center rounded-full"
              style={{
                background: "var(--blue)",
                color: "var(--fm-on-accent)",
                boxShadow: "var(--sh-3)",
              }}
            >
              <Loader2
                size={20}
                className="animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            </span>
            <span
              className="fs-12 font-medium"
              style={{
                color: "var(--hero-ink)",
                textShadow: "var(--hero-text-shadow)",
              }}
            >
              {t.loading}
            </span>
          </div>
        </div>
      ) : null}

      {state === "fallback" ? (
        <div
          role="status"
          className="absolute inset-0 z-10 grid place-items-center px-4"
        >
          <div
            data-hl-fallback="1"
            className="w-full max-w-[340px] rounded-md border px-4 py-3 text-center"
            style={{
              background: "var(--hero-glass)",
              borderColor: "var(--hero-hairline)",
              backdropFilter: "blur(8px)",
              WebkitBackdropFilter: "blur(8px)",
              boxShadow: "var(--sh-3)",
            }}
          >
            <div
              className="fs-13 font-semibold"
              style={{ color: "var(--hero-ink)" }}
            >
              {t.unavailable}
            </div>
            <div className="mt-1">
              <button
                type="button"
                data-no-hover=""
                onClick={handlePlay}
                className="fm-hit fs-12 underline underline-offset-2"
                style={{ color: "var(--hero-ink-2)" }}
              >
                {t.retry}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {state === "playing" ? (
        /* 注意：video / 外层都不加 referrerPolicy —— 视频流请求要带本站 Referer 过 Worker 白名单。
           播放态结构 =「视频区 flex-1 + 底部清晰度行」：视频绝对定位填满自己的区域，
           胶囊行在 `<video>` 下方（不压在原生控制条上，控制条位于视频底部约 40px），
           16:9 舞台尺寸 / 圆角 / 边框保持不变，来源行（HighlightCard）不受影响。 */
        <video
          ref={videoRef}
          data-hl-video="1"
          controls
          playsInline
          preload="metadata"
          className="absolute inset-0 z-10 block h-full w-full bg-black"
        />
      ) : null}
      </div>

      {/* 底部信息行：左侧清晰度胶囊（仅 hls.js 播放态），右侧来源标注。
          这一行不压在视频里，原生控制条始终完整可见。 */}
      {/* mt-3：清晰度胶囊的 44px 命中区向上外扩 10px，不能压到舞台底部的原生控制条 */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {qualityBarVisible ? (
            <div
              data-hl-quality-bar="1"
              data-hl-levels={levelCount}
              role="group"
              aria-label={t.quality}
              className="flex flex-wrap items-center gap-x-2 gap-y-5"
            >
              {qualityOptions.map((option) => {
                const active = option.key === selectedQuality;
                return (
                  <button
                    key={option.key}
                    type="button"
                    data-hl-quality-item="1"
                    data-q={option.q}
                    data-hl-quality-active={active ? "1" : undefined}
                    aria-pressed={active}
                    title={option.title || undefined}
                    onClick={() => selectQuality(option)}
                    className="fm-hit fs-12 inline-flex h-6 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full px-2 active:bg-[var(--fm-press)]"
                    style={{
                      border: active
                        ? "1px solid transparent"
                        : "1px solid var(--fm-line)",
                      background: active ? "var(--blue)" : "var(--fm-card)",
                      /* --fm-on-accent 在浅色模式即白色，深色模式自动翻成深色保证 --blue 底对比度。 */
                      color: active ? "var(--fm-on-accent)" : "var(--fm-ink-3)",
                    }}
                  >
                    {qualityLabel(option, t.auto)}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
        {sourceLabel ? (
          <span
            data-hl-source="1"
            className="fs-12 shrink-0 text-right"
            style={{ color: "var(--fm-ink-3)" }}
          >
            {sourceLabel}
          </span>
        ) : null}
      </div>
    </div>
  );
}
