"use client";

import { RightRail } from "@/components/layout/b2/RightRail";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useId, useState } from "react";
import { teamLogo, leagueLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import { SearchInput } from "@/components/ui/SearchInput";
import { zhTeam } from "@/lib/zhNames";
import { searchLeagueZh } from "@/lib/searchLeagueZh";
import { hasCjk, resolveSearchTerms, zhSearchPlayer } from "@/lib/searchZh";
// 搜索页 B「控制台」皮肤（b2-search- 前缀，只作用于本页；颜色全走 app/b-console.css 的 --b-* 令牌）
import "./b-search.css";

type SearchType = "all" | "team" | "league" | "player" | "match";
const TYPES: SearchType[] = ["all", "team", "league", "player", "match"];

/** 类型筛选的两位编号：视觉上像机柜的功能键，不参与任何逻辑。 */
const TYPE_NO: Record<SearchType, string> = {
  all: "01",
  team: "02",
  league: "03",
  player: "04",
  match: "05",
};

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

const TYPE_LABELS: Record<SearchType, { zh: string; en: string }> = {
  all: { zh: "全部", en: "All" },
  team: { zh: "球队", en: "Teams" },
  league: { zh: "联赛", en: "Leagues" },
  player: { zh: "球员", en: "Players" },
  match: { zh: "比赛", en: "Matches" },
};

/** 结果行左侧的槽位号：只是装饰，不进无障碍树。 */
function RowIdx({ i }: { i: number }) {
  return (
    <span className="b2-search-idx" aria-hidden="true">
      {String(i + 1).padStart(2, "0")}
    </span>
  );
}

function SearchInner() {
  const params = useSearchParams();
  const router = useRouter();
  const { t, lang } = useI18n();
  const resultHeadingId = useId();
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

  const zh = lang !== "en";
  /** 结果面板右上角的话务状态：全部取自现有派生态，不新增请求。 */
  const statusText = loading
    ? zh
      ? "检索中"
      : "SEARCHING"
    : trimmed.length < 2
      ? zh
        ? "待输入"
        : "IDLE"
      : `${items.length}`;

  return (
    <div className="fm-page md:mt-4 b2-page b2-search b2-rail-page">
      <header className="b2-ph">
        <div className="b2-ph-main">
          <p className="b2-ph-kicker">
            <b>CH 11</b>
            <i aria-hidden="true">·</i>
            <span>检索台</span>
            <i className="b2-search-hide-sm" aria-hidden="true">
              ·
            </i>
            <span className="b2-search-hide-sm">SEARCH</span>
          </p>
          <h1>{t("search")}</h1>
          <p className="b2-ph-sub">
            {lang === "en"
              ? "Teams, players, leagues and matches. Chinese names are mapped to English before hitting the upstream index."
              : "球队 / 球员 / 联赛 / 比赛统一入口。中文名先经词典与本地库反查英文，再按英文检索上游索引。"}
          </p>
        </div>
      </header>

      <div className="b2-search-console">
        <form onSubmit={submit} className="b2-search-form">
          <div className="b2-search-ph">
            <span className="b2-search-src">QUERY</span>
            <h2>{zh ? "检索词" : "Query"}</h2>
            <span className="b2-search-meta">
              {trimmed.length > 0 ? `${trimmed.length}` : "—"}
            </span>
          </div>

          <div className="b2-search-inputrow">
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
            <button type="submit" className="b2-search-submit">
              {zh ? "检索" : "GO"}
            </button>
          </div>

          <div
            role="group"
            aria-label={lang === "en" ? "Result type" : "结果类型"}
            className="b2-search-types"
          >
            {TYPES.map((t) => {
              const on = type === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => pickType(t)}
                  aria-pressed={on}
                  className="b2-search-type"
                >
                  <b aria-hidden="true">{TYPE_NO[t]}</b>
                  <span>{TYPE_LABELS[t][lang === "en" ? "en" : "zh"]}</span>
                </button>
              );
            })}
          </div>
        </form>

        <section className="b2-search-panel" aria-labelledby={resultHeadingId}>
          <div className="b2-search-ph">
            <span className="b2-search-src">RESULT</span>
            <h2 id={resultHeadingId}>{zh ? "检索结果" : "Results"}</h2>
            {isChinese && resolved.length > 0 ? (
              <span className="b2-search-meta b2-search-meta-en">EN {resolved.length}</span>
            ) : null}
            <span className="b2-search-meta b2-search-meta-num">{statusText}</span>
          </div>

          {loading ? (
            <div className="b2-search-skel">
              <SkeletonRows rows={5} height={16} label={t("loading")} />
            </div>
          ) : (
            <div className="fm-fade">
              {items.map((s, i) => {
                if (s.type === "team") {
                  return (
                    <Link key={`t-${s.id}-${i}`} href={`/teams/${s.id}/overview`} className="b2-search-row">
                      <RowIdx i={i} />
                      <span className="b2-search-kind" aria-hidden="true">
                        TEAM
                      </span>
                      <img src={teamLogo(s.id)} alt="" width={24} height={24} className="b2-search-logo" />
                      <span className="b2-search-main">{teamLabel(s.name, lang)}</span>
                      <span className="b2-search-tail">{searchLeagueZh(s.leagueName, lang)}</span>
                    </Link>
                  );
                }
                if (s.type === "player") {
                  return (
                    <Link key={`p-${s.id}-${i}`} href={`/players/${s.id}`} className="b2-search-row">
                      <RowIdx i={i} />
                      <span className="b2-search-kind" aria-hidden="true">
                        PLAY
                      </span>
                      <img
                        src={`/api/img?u=${encodeURIComponent(`https://images.fotmob.com/image_resources/playerimages/${s.id}.png`)}`}
                        alt=""
                        width={24}
                        height={24}
                        className="b2-search-face"
                      />
                      <span className="b2-search-main">{zhSearchPlayer(s.name, lang)}</span>
                      <span className="b2-search-tail">{teamLabel(s.teamName, lang)}</span>
                    </Link>
                  );
                }
                if (s.type === "league") {
                  return (
                    <Link key={`l-${s.id}-${i}`} href={`/leagues/${s.id}/overview`} className="b2-search-row">
                      <RowIdx i={i} />
                      <span className="b2-search-kind" aria-hidden="true">
                        LG
                      </span>
                      <img
                        src={leagueLogo(s.id)}
                        alt=""
                        width={24}
                        height={24}
                        data-league-logo=""
                        className="b2-search-logo"
                      />
                      <span className="b2-search-main">{leagueLabel(s, lang)}</span>
                    </Link>
                  );
                }
                return (
                  <Link key={`m-${s.id}-${i}`} href={`/match/${s.id}`} className="b2-search-row b2-search-row-match">
                    <RowIdx i={i} />
                    <span className="b2-search-kind" aria-hidden="true">
                      MATCH
                    </span>
                    <img src={teamLogo(s.homeTeamId ?? 0)} alt="" width={16} height={16} className="b2-search-logo b2-search-logo-sm" />
                    <span className="b2-search-main b2-search-main-match">{teamLabel(s.homeTeamName, lang)}</span>
                    <span className="b2-search-score">{s.status?.scoreStr || "vs"}</span>
                    <span className="b2-search-main b2-search-main-match">{teamLabel(s.awayTeamName, lang)}</span>
                    <img src={teamLogo(s.awayTeamId ?? 0)} alt="" width={16} height={16} className="b2-search-logo b2-search-logo-sm" />
                    <span className="b2-search-tail">{searchLeagueZh(s.leagueName, lang)}</span>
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
                <p className="b2-search-idle">
                  {lang === "en"
                    ? "Type at least 2 characters to search"
                    : "输入至少 2 个字符开始搜索"}
                </p>
              )}
            </div>
          )}
        </section>
      </div>      <RightRail
        title="相关入口"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "全部联赛", href: "/all-leagues" },
          { label: "转会与传闻", href: "/transfers" },
          { label: "FIFA 排名", href: "/fifaranking" },
          { label: "世界新闻", href: "/news" },
        ]}
        more={[{ href: "/", label: "今日赛程" }]}
      />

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
