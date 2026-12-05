"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { leagueLogo, playerImage, teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhPlayer } from "@/lib/zhPlayers";
import { SearchInput } from "@/components/ui/SearchInput";

type ItemType = "team" | "player" | "league" | "match";

interface RawItem {
  type?: ItemType;
  id?: string | number;
  name?: string | null;
  leagueId?: number | string | null;
  leagueName?: string | null;
  teamId?: number | string | null;
  teamName?: string | null;
  homeTeamId?: number | string | null;
  awayTeamId?: number | string | null;
  homeTeamName?: string | null;
  awayTeamName?: string | null;
  local?: boolean;
}

interface Item {
  type: ItemType;
  id: string;
  name: string;
  sub?: string;
  href: string;
}

const TYPE_ORDER: ItemType[] = ["team", "player", "league", "match"];
const TYPE_ZH: Record<ItemType, string> = {
  team: "球队",
  player: "球员",
  league: "联赛",
  match: "比赛",
};
const TYPE_EN: Record<ItemType, string> = {
  team: "Team",
  player: "Player",
  league: "League",
  match: "Match",
};

/** 与 `/search` 页一致的合并逻辑：本地优先，上游补充，按 type:id 去重。 */
function mergeItems(local: RawItem[], upstream: RawItem[], limit = 9): Item[] {
  const byKey = new Map<string, RawItem>();
  for (const raw of [...local, ...upstream]) {
    if (!raw || !raw.type || raw.id === undefined || raw.id === null) continue;
    const key = `${raw.type}:${raw.id}`;
    if (!byKey.has(key)) byKey.set(key, raw);
  }
  const seenName = new Set<string>();
  const out: Item[] = [];
  for (const raw of byKey.values()) {
    const type = raw.type as ItemType;
    const zh = (value?: string | null) => (value ? zhNameOf(type, value) : "");
    let name = "";
    let href = "";
    if (type === "team") {
      name = zh(raw.name) || "未知球队";
      href = `/teams/${raw.id}/overview`;
    } else if (type === "player") {
      name = raw.name ? zhPlayer(raw.name) : "未知球员";
      href = `/players/${raw.id}/overview`;
    } else if (type === "league") {
      name = zh(raw.name) || "未知赛事";
      href = `/leagues/${raw.id}/overview`;
    } else {
      const home = zh(raw.homeTeamName) || "主队";
      const away = zh(raw.awayTeamName) || "客队";
      name = `${home} vs ${away}`;
      href = `/match/${raw.id}`;
    }
    const dedupe = `${type}:${name}`;
    if (seenName.has(dedupe)) continue;
    seenName.add(dedupe);

    let sub =
      type === "team"
        ? zh(raw.leagueName) || undefined
        : type === "player"
          ? zh(raw.teamName) || undefined
          : type === "league"
            ? name
            : undefined;

    if (type === "match" && raw.leagueName) sub = zh(raw.leagueName) || undefined;

    out.push({ type, id: String(raw.id), name, sub, href });
    if (out.length >= limit) break;
  }
  // 按球队 → 球员 → 联赛 → 比赛排序，同类保持数据源顺序
  return out.sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
}

function zhNameOf(type: ItemType, value: string): string {
  if (type === "team") return zhTeam(value);
  if (type === "player") return zhPlayer(value);
  if (type === "league") return zhLeague(value);
  return value;
}

async function fetchLocal(term: string, signal: AbortSignal): Promise<RawItem[]> {
  const res = await fetch(`/api/search/local?q=${encodeURIComponent(term)}`, { signal });
  if (!res.ok) return [];
  const json: unknown = await res.json();
  const items = (json as { items?: RawItem[] } | null)?.items;
  return Array.isArray(items) ? items : [];
}

async function fetchUpstream(term: string, signal: AbortSignal): Promise<RawItem[]> {
  const res = await fetch(`/api/fm/data/search/suggest?term=${encodeURIComponent(term)}`, {
    signal,
  });
  if (!res.ok) return [];
  const json: unknown = await res.json();
  if (!Array.isArray(json)) return [];
  const out: RawItem[] = [];
  for (const group of json as { suggestions?: RawItem[] }[]) {
    if (group && Array.isArray(group.suggestions)) out.push(...group.suggestions);
  }
  return out;
}

function iconFor(item: Item): string {
  if (item.type === "team") return teamLogo(item.id);
  if (item.type === "league") return leagueLogo(item.id);
  if (item.type === "player") return playerImage(item.id);
  return "";
}

/**
 * 顶栏全局搜索：输入即联想（球队/球员/联赛/比赛），键盘 ↑↓ 选择、回车跳转，
 * 带加载态、空状态、一键清空；跳转或路由变化后自动收起并清空。
 */
export function SearchBox() {
  const { lang, t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const reqRef = useRef(0);
  const skipBlurRef = useRef(false);

  // 路由变化：收起下拉并清空输入（用户报告的「切页面后文字残留」）
  useEffect(() => {
    setQ("");
    setOpen(false);
    setItems([]);
    setActive(-1);
  }, [pathname]);

  // 点击外部关闭
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);

  // 输入联想（220ms 防抖；中文走本地，英文再补上游）
  useEffect(() => {
    const term = q.trim();
    if (!term) {
      setItems([]);
      setLoading(false);
      setActive(-1);
      return;
    }
    const id = ++reqRef.current;
    const controller = new AbortController();
    setLoading(true);
    setOpen(true);
    const timer = setTimeout(async () => {
      try {
        const [local, upstream] = await Promise.all([
          fetchLocal(term, controller.signal).catch(() => []),
          /[A-Za-z]/.test(term)
            ? fetchUpstream(term, controller.signal).catch(() => [])
            : Promise.resolve([]),
        ]);
        if (id !== reqRef.current) return;
        setItems(mergeItems(local, upstream));
        setActive(-1);
      } finally {
        if (id === reqRef.current) setLoading(false);
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  const grouped = useMemo(() => {
    const map = new Map<ItemType, Item[]>();
    for (const item of items) {
      const list = map.get(item.type) ?? [];
      list.push(item);
      map.set(item.type, list);
    }
    return TYPE_ORDER.filter((type) => (map.get(type)?.length ?? 0) > 0).map((type) => ({
      type,
      label: lang === "zh" ? TYPE_ZH[type] : TYPE_EN[type],
      list: map.get(type)!,
    }));
  }, [items, lang]);

  const go = (term: string) => {
    const value = term.trim();
    if (!value) return;
    setOpen(false);
    setQ("");
    setItems([]);
    router.push(`/search?q=${encodeURIComponent(value)}`);
  };

  const goItem = (item: Item) => {
    setOpen(false);
    setQ("");
    setItems([]);
    router.push(item.href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // 输入法组合中的回车交给输入法，不当成提交（中文「阿森纳」+ 回车不跳转的根因之一）
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((v) => (items.length ? (v + 1) % items.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((v) => (items.length ? (v <= 0 ? items.length - 1 : v - 1) : -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active >= 0 && items[active]) goItem(items[active]);
      else go(q);
    } else if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  const totalCount = items.length;

  return (
    // 顶栏搜索框只在 ≥1280 展开（768–1279 顶栏用搜索图标进 /search，手机端在底部导航）
    <div ref={boxRef} className="relative hidden xl:block">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (active >= 0 && items[active]) goItem(items[active]);
          else go(q);
        }}
        className="flex items-center"
      >
        <SearchInput
          ref={inputRef}
          size="sm"
          value={q}
          onChange={(value) => {
            setQ(value);
            if (!value.trim()) setItems([]);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            if (skipBlurRef.current) {
              skipBlurRef.current = false;
              return;
            }
            // 等 click 事件先命中下拉项（mousedown 已 preventDefault，这里再加一帧容错）
            window.setTimeout(() => setOpen(false), 120);
          }}
          onKeyDown={onKeyDown}
          placeholder={t("search")}
          ariaLabel={t("search")}
          /* 放大镜与 placeholder 的 ink-4 已是 SearchInput 默认值。
             聚焦加宽：1280 档余量只够 256，≥1440 才放到 288（导航条不被挤压） */
          className="w-52 motion-safe:transition-[width] focus-within:w-64 min-[1440px]:focus-within:w-72"
        />
      </form>

      {open ? (
        <div
          data-search-dropdown=""
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-80 overflow-hidden rounded-lg border border-line bg-card shadow-elev-3"
          onMouseDown={() => {
            skipBlurRef.current = true;
          }}
        >
          {!q.trim() ? (
            <p className="px-3 py-3 fs-14 text-ink-4">
              {lang === "zh" ? "输入球队、球员或联赛名称" : "Search teams, players or leagues"}
            </p>
          ) : loading && totalCount === 0 ? (
            <div
              className="flex items-center gap-2 px-3 py-3 fs-14 text-ink-4"
              role="status"
              aria-live="polite"
              aria-busy="true"
            >
              <span
                aria-hidden
                className="fm-spinner inline-block size-4 rounded-full border-2 border-current border-t-transparent"
              />
              {lang === "zh" ? "搜索中…" : "Searching…"}
            </div>
          ) : totalCount === 0 ? (
            <div className="px-3 py-4 text-center" role="status" aria-live="polite">
              <p className="fs-14 font-semibold text-ink-2">
                {lang === "zh" ? "未找到相关结果" : "No results"}
              </p>
              <p className="mt-1 fs-14 text-ink-4">
                {lang === "zh" ? "换个关键词，或按回车查看完整搜索页" : "Try another keyword or press Enter"}
              </p>
            </div>
          ) : (
            <div className="max-h-[420px] overflow-y-auto py-1">
              {grouped.map((group) => (
                <div key={group.type}>
                  <p className="px-3 pb-1 pt-2 fs-12 font-semibold uppercase tracking-wide text-ink-4">
                    {group.label}
                  </p>
                  {group.list.map((item) => {
                    const idx = items.indexOf(item);
                    const on = idx === active;
                    const icon = iconFor(item);
                    return (
                      <Link
                        key={`${item.type}:${item.id}`}
                        href={item.href}
                        data-search-item=""
                        onClick={() => {
                          setOpen(false);
                          setQ("");
                          setItems([]);
                        }}
                        onMouseEnter={() => setActive(idx)}
                        /* 选中行是 hover 底：副文字统一用 ink-3（hover 底上 ink-4 不达标） */
                        className={`fm-focus-inset flex min-h-row-dense items-center gap-3 px-3 py-2 transition-colors ${
                          on ? "bg-hover" : ""
                        }`}
                      >
                        <span className="grid size-6 shrink-0 place-items-center overflow-hidden rounded-sm bg-hover">
                          {icon ? (
                            <img src={icon} alt="" width={20} height={20} className="size-5 object-contain" />
                          ) : (
                            <span aria-hidden className="fs-12 text-ink-3">
                              {item.type === "match" ? "⚽" : "?"}
                            </span>
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate fs-14 font-semibold text-ink">
                            {item.name}
                          </span>
                          {item.sub && item.sub !== item.name ? (
                            <span className="block truncate fs-14 text-ink-3">
                              {item.sub}
                            </span>
                          ) : null}
                        </span>
                        <span className="shrink-0 fs-12 text-ink-3">
                          {TYPE_ZH[item.type]}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              ))}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(q)}
                className="fm-focus-inset mt-1 flex min-h-row-dense w-full items-center justify-between border-t border-line px-3 py-2 fs-14 font-semibold text-link"
              >
                <span>{lang === "zh" ? `在搜索页查看「${q.trim()}」` : `See all results for “${q.trim()}”`}</span>
                <span aria-hidden>↵</span>
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
