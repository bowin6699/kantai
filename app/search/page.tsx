"use client";

import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { teamLogo, leagueLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import { SearchInput } from "@/components/ui/SearchInput";
import { zhTeam } from "@/lib/zhNames";
import { searchLeagueZh } from "@/lib/searchLeagueZh";
import { hasCjk, resolveSearchTerms, zhSearchPlayer } from "@/lib/searchZh";

type SearchType = "all" | "team" | "league" | "player" | "match";
const TYPES: SearchType[] = ["all", "team", "league", "player", "match"];

interface Suggestion {
  type: "team" | "player" | "league" | "match";
  id: string;
  name?: string;
  /** 本地库条目的英文原名：纯中文查询命中实体后，用它补查上游 suggest。 */
  nameEn?: string;
  score?: number;
  leagueId?: number;
  leagueName?: string;
  ccode?: string;
  teamId?: number;
  teamName?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  homeTeamNameEn?: string;
  awayTeamNameEn?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  status?: { utcTime: string; started: boolean; finished: boolean; scoreStr?: string };
  local?: boolean;
}

interface Group {
  title: { key: string; value: string };
  suggestions: Suggestion[];
}

/**
 * 上游只吃英文；404 / 空 body / 非数组都当「没有结果」静默降级。
 * 上游偶发 `{"error":"fetch failed"}`（实测同一词重试即恢复），
 * 所以失败时静默重试一次，仍失败才当空结果，避免"暂时性故障"被显示成"没有找到"。
 */
/** 本地库直查（SQLite）；没有库/没数据时返回空数组，不阻塞上游结果。 */
async function fetchLocal(term: string): Promise<Suggestion[]> {
  try {
    const res = await fetch(`/api/search/local?q=${encodeURIComponent(term)}`);
    const json: unknown = res.ok ? await res.json() : null;
    const items = (json as { items?: Suggestion[] } | null)?.items;
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

async function fetchSuggestions(term: string, allowRetry = true): Promise<Suggestion[]> {
  try {
    const res = await fetch(`/api/fm/data/search/suggest?term=${encodeURIComponent(term)}`);
    const json: unknown = res.ok ? await res.json() : null;
    if (!Array.isArray(json)) {
      if (!allowRetry) return [];
      await new Promise((r) => setTimeout(r, 250));
      return fetchSuggestions(term, false);
    }
    const groups = json as Group[];
    const out: Suggestion[] = [];
    for (const group of groups) {
      if (group && Array.isArray(group.suggestions)) out.push(...group.suggestions);
    }
    return out;
  } catch {
    if (!allowRetry) return [];
    await new Promise((r) => setTimeout(r, 250));
    return fetchSuggestions(term, false);
  }
}

const RENDERABLE_TYPES: ReadonlySet<string> = new Set(["team", "player", "league", "match"]);

/**
 * 上游 suggest 同一份结果里会混进 referee 等类型；它们没有主客队名，
 * 落到默认的比赛渲染分支就变成一条空「vs」行。主客队名都缺失的比赛同样过滤。
 */
function isRenderable(item: Suggestion): boolean {
  if (!RENDERABLE_TYPES.has(item.type)) return false;
  if (item.type === "match" && !item.homeTeamName?.trim() && !item.awayTeamName?.trim()) {
    return false;
  }
  return true;
}

/** 多组英文词的结果合并：先丢掉不可渲染的条目，按 type:id 去重取高分，比赛（低分）排在后面。 */
function mergeSuggestions(lists: Suggestion[][]): Suggestion[] {
  const byId = new Map<string, Suggestion>();
  for (const list of lists) {
    for (const item of list) {
      if (!isRenderable(item)) continue;
      const key = `${item.type}:${item.id}`;
      const prev = byId.get(key);
      if (!prev || (item.score ?? 0) > (prev.score ?? 0)) byId.set(key, item);
    }
  }
  const sorted = [...byId.values()].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  // 上游同一实体常有重复条目（同名的两个 "Mohamed Salah"、三国同名的
  // "Premier League"）；按展示名再去重一次，保留分数最高的那条。
  const seen = new Set<string>();
  return sorted.filter((item) => {
    const key = item.name ? `${item.type}:${item.name.toLowerCase()}` : `${item.type}:${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const MAX_UPSTREAM_TERMS = 3;

/** 本地库命中项的英文原名（只取实体，比赛不产生检索词，避免把无关球队的赛程拉进来）。 */
function localEnglishTerms(items: Suggestion[]): string[] {
  const out: string[] = [];
  for (const item of items) {
    if (item.type !== "team" && item.type !== "player" && item.type !== "league") continue;
    const en = (item.nameEn ?? "").trim();
    if (!en || hasCjk(en)) continue;
    out.push(en);
  }
  return out;
}

/** 上游只吃英文：去重（大小写不敏感）、丢弃非英文词，最多 3 个检索词。 */
function dedupeTerms(terms: string[], limit = MAX_UPSTREAM_TERMS): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of terms) {
    const term = raw.trim();
    if (!term || hasCjk(term)) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(term);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 搜索结果里的队名：先走 zhTeam 精确词典；女足/青年队带后缀的
 * （Arsenal (W) / Arsenal U21）词典查不到，就拆出主体再补中文后缀，
 * 避免中文界面里混进 "Arsenal (W)" 这种英文条目。
 */
function teamLabel(name: string | undefined, lang: string): string {
  if (!name || lang === "en") return name ?? "";
  const direct = zhTeam(name, lang);
  if (direct !== name) return direct;

  const women = name.match(/^(.*?)\s+\((?:W|Women|Woman)\)$/i);
  if (women) {
    const base = zhTeam(women[1], lang);
    if (base !== women[1]) return `${base}女足`;
  }
  const youth = name.match(/^(.*?)\s+(U\d{1,2})$/i);
  if (youth) {
    const base = zhTeam(youth[1], lang);
    if (base !== youth[1]) return `${base}${youth[2].toUpperCase()}`;
  }
  return name;
}

/** 联赛名：上游的中国联赛叫 "Super League"（ccode CHN），词典按字面会译成「超级联赛」。 */
function leagueLabel(s: Suggestion, lang: string): string {
  if (lang === "en") return s.name ?? "";
  if (s.ccode === "CHN" && s.name === "Super League") return "中超";
  return searchLeagueZh(s.name, lang, s.ccode);
}

function SearchInner() {
  const params = useSearchParams();
  const router = useRouter();
  const { t, lang } = useI18n();
  const [q, setQ] = useState(params.get("q") ?? "");
  const initialType = params.get("type");
  const [type, setType] = useState<SearchType>(
    TYPES.includes(initialType as SearchType) ? (initialType as SearchType) : "all",
  );
  // 结果连同「它属于哪个查询」一起存：查询变化时直接判定 pending，
  // 不需要在 effect 里同步 setState（也避免旧结果配新输入）。
  const [result, setResult] = useState<{ query: string; items: Suggestion[]; resolved: string[] }>({
    query: "",
    items: [],
    resolved: [],
  });

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;

    let alive = true;
    const timer = setTimeout(async () => {
      // 中文先反查成英文；英文查询原样返回。
      const dictTerms = resolveSearchTerms(term);
      // 静态词典缺项的中文查询不能直接中断：本地库里存着实体的英文原名
      //（卡塞米罗 → Casemiro），先查本地、再用命中的英文名补查上游 suggest。
      const needLocalFirst = hasCjk(term) && dictTerms.length === 0;
      if (needLocalFirst) {
        const local = await fetchLocal(term);
        if (!alive) return;
        const terms = dedupeTerms([...localEnglishTerms(local), ...dictTerms]);
        if (terms.length === 0) {
          // 词典和本地都没有英文名可用：本地若命中就直接展示，不再当成「没有对应条目」中断。
          setResult({ query: term, items: mergeSuggestions([local]), resolved: [] });
          return;
        }
        const lists = await Promise.all(terms.map((t) => fetchSuggestions(t)));
        if (!alive) return;
        // 本地结果排在前面：中文名直查 SQLite 更快，也能覆盖上游没索引的中文名。
        setResult({ query: term, items: mergeSuggestions([local, ...lists]), resolved: terms });
        return;
      }

      const [lists, local] = await Promise.all([
        Promise.all(dictTerms.map((t) => fetchSuggestions(t))),
        fetchLocal(term),
      ]);
      if (!alive) return;
      // 本地结果排在前面：中文名直查 SQLite 更快，也能覆盖上游没索引的中文名。
      const merged = mergeSuggestions([local, ...lists]);
      setResult({ query: term, items: merged, resolved: dictTerms });
    }, 260);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    if (term) router.replace(`/search?q=${encodeURIComponent(term)}${type === "all" ? "" : `&type=${type}`}`);
  };

  const pickType = (next: SearchType) => {
    setType(next);
    const term = q.trim();
    router.replace(`/search?${term ? `q=${encodeURIComponent(term)}&` : ""}${next === "all" ? "" : `type=${next}`}`);
  };

  const trimmed = q.trim();
  const isChinese = hasCjk(trimmed);
  // 派生态：结果属于当前输入才算「已加载完」，否则就是在防抖/请求中。
  const isCurrent = result.query === trimmed;
  const allItems = isCurrent ? result.items : [];
  const items = type === "all" ? allItems : allItems.filter((item) => item.type === type);
  const resolved = isCurrent ? result.resolved : [];
  const loading = trimmed.length >= 2 && !isCurrent;
  const showEmpty = !loading && isCurrent && trimmed.length >= 2 && items.length === 0;

  return (
    <div className="fm-page md:mt-4">
      <div className="fm-glass">
        <form onSubmit={submit} className="px-4 pb-2 pt-3">
          <h1 className="mb-2 fs-16 font-semibold">{t("search")}</h1>
          <SearchInput
            autoFocus
            value={q}
            onChange={setQ}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) submit(e);
            }}
            placeholder={lang === "en" ? "Teams, players, leagues, matches" : "球队、球员、联赛、比赛"}
            ariaLabel={lang === "en" ? "Search" : "搜索"}
            inputClassName="fs-16"
          />
        </form>

        <div
          role="group"
          aria-label={lang === "en" ? "Result type" : "结果类型"}
          className="flex flex-wrap gap-2 px-4 pb-3"
        >
          {TYPES.map((t) => {
            const on = type === t;
            const label =
              lang === "en"
                ? { all: "All", team: "Teams", league: "Leagues", player: "Players", match: "Matches" }[t]
                : { all: "全部", team: "球队", league: "联赛", player: "球员", match: "比赛" }[t];
            return (
              <button
                key={t}
                type="button"
                onClick={() => pickType(t)}
                aria-pressed={on}
                className="fm-press fm-hit inline-flex h-8 items-center rounded-full border px-3 fs-14 font-semibold transition-colors"
                style={{
                  borderColor: on ? "transparent" : "var(--fm-line)",
                  background: on ? "var(--color-brand)" : "transparent",
                  color: on ? "var(--fm-on-accent)" : "var(--fm-ink-3)",
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {loading && <SkeletonRows rows={5} height={16} label={t("loading")} />}

        <div className="fm-fade pb-2">
          {items.map((s, i) => {
            if (s.type === "team") {
              return (
                <Link
                  key={`t-${s.id}-${i}`}
                  href={`/teams/${s.id}/overview`}
                  className="hv fm-focus-inset flex min-h-row items-center gap-3 border-b px-4 py-2 transition-colors last:border-0 hover:bg-hover"
                  style={{ borderColor: "var(--fm-line-soft)" }}
                >
                  <img src={teamLogo(s.id)} alt="" width={24} height={24} className="h-6 w-6 object-contain" />
                  <span className="min-w-0 flex-1 truncate fs-16 font-semibold">{teamLabel(s.name, lang)}</span>
                  <span className="fs-14" style={{ color: "var(--fm-ink-3)" }}>{searchLeagueZh(s.leagueName, lang)}</span>
                </Link>
              );
            }
            if (s.type === "player") {
              return (
                <Link
                  key={`p-${s.id}-${i}`}
                  href={`/players/${s.id}`}
                  className="hv fm-focus-inset flex min-h-row items-center gap-3 border-b px-4 py-2 transition-colors last:border-0 hover:bg-hover"
                  style={{ borderColor: "var(--fm-line-soft)" }}
                >
                  <img
                    src={`/api/img?u=${encodeURIComponent(`https://images.fotmob.com/image_resources/playerimages/${s.id}.png`)}`}
                    alt=""
                    width={24}
                    height={24}
                    className="h-6 w-6 rounded-full object-cover"
                    style={{ background: "var(--fm-hover)" }}
                  />
                  <span className="min-w-0 flex-1 truncate fs-16 font-semibold">{zhSearchPlayer(s.name, lang)}</span>
                  <span className="fs-14" style={{ color: "var(--fm-ink-3)" }}>{teamLabel(s.teamName, lang)}</span>
                </Link>
              );
            }
            if (s.type === "league") {
              return (
                <Link
                  key={`l-${s.id}-${i}`}
                  href={`/leagues/${s.id}/overview`}
                  className="hv fm-focus-inset flex min-h-row items-center gap-3 border-b px-4 py-2 transition-colors last:border-0 hover:bg-hover"
                  style={{ borderColor: "var(--fm-line-soft)" }}
                >
                  <img src={leagueLogo(s.id)} alt="" width={24} height={24} data-league-logo="" className="h-6 w-6 object-contain" />
                  <span className="min-w-0 flex-1 truncate fs-16 font-semibold">{leagueLabel(s, lang)}</span>
                </Link>
              );
            }
            return (
              <Link
                key={`m-${s.id}-${i}`}
                href={`/match/${s.id}`}
                className="hv fm-focus-inset flex min-h-row items-center gap-2 border-b px-4 py-2 transition-colors last:border-0 hover:bg-hover"
                style={{ borderColor: "var(--fm-line-soft)" }}
              >
                <img src={teamLogo(s.homeTeamId ?? 0)} alt="" width={16} height={16} className="h-4 w-4 object-contain" />
                <span className="fs-16 font-semibold">{teamLabel(s.homeTeamName, lang)}</span>
                <span
                  className="inline-flex h-6 items-center rounded-sm px-1 fs-14 font-semibold tabular-nums"
                  style={{ background: "var(--fm-hover)" }}
                >
                  {s.status?.scoreStr || "vs"}
                </span>
                <span className="fs-16 font-semibold">{teamLabel(s.awayTeamName, lang)}</span>
                <img src={teamLogo(s.awayTeamId ?? 0)} alt="" width={16} height={16} className="h-4 w-4 object-contain" />
                <span className="ml-auto fs-14" style={{ color: "var(--fm-ink-3)" }}>
                  {searchLeagueZh(s.leagueName, lang)}
                </span>
              </Link>
            );
          })}

          {showEmpty && (
            <EmptyState
              icon="⌕"
              title={
                lang === "en"
                  ? `No results for “${trimmed}”`
                  : `没有找到「${trimmed}」相关的球队 / 球员 / 联赛 / 比赛`
              }
              hint={
                isChinese && resolved.length > 0
                  ? lang === "en"
                    ? `Searched as: ${resolved.join(", ")}`
                    : `已按英文检索：${resolved.join("、")}`
                  : isChinese
                    ? lang === "en"
                      ? `Try the English name for “${trimmed}”.`
                      : "试试英文名或常用简称（例如 Arsenal、曼城、C罗）。"
                    : undefined
              }
            />
          )}
          {trimmed.length < 2 && (
            <p className="px-4 py-12 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
              {lang === "en" ? "Type at least 2 characters to search" : "输入至少 2 个字符开始搜索"}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={null}>
      <SearchInner />
    </Suspense>
  );
}