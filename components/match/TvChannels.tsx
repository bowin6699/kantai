"use client";

import { Check, ChevronDown, Tv } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n";
import { zhChannel } from "@/lib/zhChannels";
import {
  TV_QUICK_CODES,
  TV_REGION_KEY,
  TV_REGIONS,
  tvRegionName,
} from "@/lib/tvRegions";
import { cn } from "@/lib/utils";

/**
 * 比赛页「这场在哪看」。
 *
 * 转播数据来自 BFF `GET /api/fm/data/tvguide?country=<ISO alpha-2>`，一个响应里是
 * 未来 7 天、按 `YYYYMMDD` 分天的联赛分组：`{ [day]: { matches: [{ id, channels: [{ name }] }] }[] }`。
 * 这里按 `matchId` 从中挑出本场，再用 `zhChannel()` 把频道名转成中文。
 *
 * 几点约定：
 * - 地区存在 `localStorage["of:tv-region"]`（与首页「电视播出」、`/tv-guide` 共用），缺省中国大陆；
 *   比赛页就地切换时写回，站内其它页面也跟着变。
 * - 上游只覆盖临近 7 天，不在窗口里的比赛（比如回看历史场次）查不到频道，按「空数据不渲染」处理。
 * - 加载中只画轻量骨架，避免卡片先被撑开再塌回去。
 * - 用户手动切过地区后即使当前地区没数据也保留这条控制条，否则切到空地区就再也切不回来。
 */

interface TvGuideChannel {
  name?: string;
}

interface TvGuideMatch {
  id?: number | string;
  channels?: TvGuideChannel[];
}

interface TvGuideLeague {
  matches?: TvGuideMatch[];
}

type TvGuideData = Record<string, TvGuideLeague[] | null | undefined>;

/**
 * tvguide 一次返回未来 7 天的全部场次（US 盘约 240KB），在比赛页之间来回跳没必要重下载，
 * 所以按地区做一层 5 分钟的内存缓存；请求失败时缓存 null，短时间内也不反复重试。
 */
const GUIDE_TTL_MS = 5 * 60 * 1000;
const guideCache = new Map<
  string,
  { at: number; data: Promise<TvGuideData | null> }
>();

function loadGuide(region: string): Promise<TvGuideData | null> {
  const hit = guideCache.get(region);
  if (hit && Date.now() - hit.at < GUIDE_TTL_MS) return hit.data;
  const data = fetch(
    `/api/fm/data/tvguide?country=${encodeURIComponent(region)}`,
  )
    .then(async (res) => (res.ok ? ((await res.json()) as TvGuideData) : null))
    .catch(() => null);
  guideCache.set(region, { at: Date.now(), data });
  return data;
}

/** 从 tvguide 全量数据里挑出本场频道名（原始名，未翻译）。 */
function collectChannels(json: TvGuideData | null, matchId: string): string[] {
  if (!json || typeof json !== "object" || Array.isArray(json)) return [];
  const out: string[] = [];
  for (const leagues of Object.values(json)) {
    if (!Array.isArray(leagues)) continue;
    for (const league of leagues) {
      const matches = league?.matches;
      if (!Array.isArray(matches)) continue;
      for (const match of matches) {
        if (String(match?.id ?? "") !== matchId) continue;
        for (const channel of match.channels ?? []) {
          const name = (channel?.name ?? "").trim();
          if (name) out.push(name);
        }
      }
    }
  }
  // 同一天多个联赛分组里理论上不会重复，做个兜底去重。
  return Array.from(new Set(out));
}

export function TvChannels({
  matchId,
  className,
}: {
  matchId: string;
  className?: string;
}) {
  const { lang } = useI18n();
  // "" 表示还没从 localStorage 恢复（首屏 SSR/水合阶段），避免闪一下默认地区的频道。
  const [region, setRegion] = useState("");
  // 存下 region + matchId，App Router 复用同一个组件实例切场次时才能识别出数据已过期。
  const [data, setData] = useState<{
    region: string;
    matchId: string;
    names: string[];
  } | null>(null);
  // 用户是否手动切过地区：切过之后即使空数据也保留这条控制条。
  const [picked, setPicked] = useState(false);

  useEffect(() => {
    // 首帧先画骨架，等一个微任务再从 localStorage 恢复地区，避免水合前后地区不一致。
    // （同步 setState 会被 react-hooks/set-state-in-effect 拦下，/tv-guide 也是同样处理。）
    let alive = true;
    (async () => {
      await Promise.resolve();
      if (!alive) return;
      let saved = "";
      try {
        saved = window.localStorage.getItem(TV_REGION_KEY) ?? "";
      } catch {
        /* 无痕模式 / 禁用存储：忽略，用默认地区 */
      }
      setRegion(TV_REGIONS.some((r) => r.code === saved) ? saved : "CN");
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!region) return;
    let alive = true;
    (async () => {
      const json = await loadGuide(region);
      if (!alive) return;
      setData({ region, matchId, names: collectChannels(json, matchId) });
    })();
    return () => {
      alive = false;
    };
  }, [region, matchId]);

  // region/matchId 都可能是旧的（切地区、切场次），对不上就继续画骨架。
  const loading =
    region === "" || data?.region !== region || data?.matchId !== matchId;

  // 原始频道名 → 按当前界面语言中文化，去重后的展示名。
  const names = useMemo(() => {
    if (!data || data.region !== region || data.matchId !== matchId) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of data.names) {
      const name = zhChannel(raw, lang);
      if (name && !seen.has(name)) {
        seen.add(name);
        out.push(name);
      }
    }
    return out;
  }, [data, region, matchId, lang]);

  const pickRegion = (code: string) => {
    setPicked(true);
    setRegion(code);
    try {
      window.localStorage.setItem(TV_REGION_KEY, code);
    } catch {
      /* 存储不可用时只影响记忆，不影响本次展示 */
    }
  };

  // 空数据不渲染；手动切过地区后保留控制条，方便切回来。
  if (!loading && names.length === 0 && !picked) return null;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 px-4 pb-3 lg:px-8",
        className,
      )}
    >
      <span
        className="inline-flex shrink-0 items-center gap-1 fs-14 font-semibold"
        style={{ color: "var(--fm-ink-3)" }}
      >
        <Tv className="size-3.5" />
        {lang === "zh" ? "转播" : "TV"}
      </span>

      {loading ? (
        <>
          <span className="fm-skeleton h-[18px] w-[68px] rounded-full" />
          <span className="fm-skeleton h-[18px] w-[88px] rounded-full" />
        </>
      ) : names.length > 0 ? (
        names.map((name, i) => (
          <span
            key={`${name}-${i}`}
            title={name}
            className="of-blue-chip inline-flex max-w-full items-center rounded-full px-2 py-[2px] fs-14 font-semibold leading-[1.25]"
          >
            {name}
          </span>
        ))
      ) : (
        <span
          className="fs-14 font-medium"
          style={{ color: "var(--fm-ink-3)" }}
        >
          {lang === "zh" ? "该地区暂无转播" : "No broadcast for this region"}
        </span>
      )}

      {!loading && (
        <DropdownMenu>
          <DropdownMenuTrigger
            type="button"
            aria-label={
              lang === "zh" ? "切换转播地区" : "Change broadcast region"
            }
            className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-[2px] fs-14 font-semibold outline-none transition-opacity hover:opacity-75 focus-visible:opacity-75"
            style={{
              background: "var(--fm-surface-2)",
              color: "var(--fm-ink-3)",
            }}
          >
            {tvRegionName(region, lang)}
            <ChevronDown className="size-3" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" className="min-w-[8.25rem]">
            <DropdownMenuLabel
              className="fs-14 font-semibold"
              style={{ color: "var(--fm-ink-3)" }}
            >
              {lang === "zh" ? "转播地区" : "Broadcast region"}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {TV_QUICK_CODES.map((code) => (
              <DropdownMenuItem
                key={code}
                onSelect={() => pickRegion(code)}
                className="gap-2 fs-14"
              >
                <Check
                  className={
                    code === region
                      ? "size-3.5 text-[var(--color-brand)]"
                      : "size-3.5 opacity-0"
                  }
                />
                <span className="flex-1">{tvRegionName(code, lang)}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
