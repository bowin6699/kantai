"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { teamLogo } from "@/lib/fotmob";
import { LeagueLogo } from "@/components/ui/LeagueLogo";
import { useFavourites } from "@/lib/favourites";
import { useI18n } from "@/lib/i18n";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhTeamShort } from "@/lib/zhTeamShort";
import { relTime } from "@/lib/relTime";
import type { NewsItem } from "@/components/extra/NewsFeed";
import type { LeaguePayload, LeagueTableRow } from "@/lib/leagueTypes";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/* ── 通用卡片壳 ──────────────────────────────────────────────────── */

function RailCard({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card className="fm-glass gap-0 overflow-hidden rounded-[var(--fm-radius)] py-0">
      <CardHeader className="flex h-11 flex-row items-center justify-between gap-2 border-b px-4 py-0 [.border-b]:pb-0">
        <CardTitle className="fs-16 font-semibold tracking-[-0.01em]">{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent className="p-0">{children}</CardContent>
    </Card>
  );
}

function RailRow({
  href,
  logo,
  name,
  right,
}: {
  href: string;
  logo: React.ReactNode;
  name: string;
  right?: React.ReactNode;
}) {
  return (
    <Link href={href} className="hv-row block px-4 py-[10px]">
      <span className="flex items-center gap-2.5" data-zoom-inner="">
        {logo}
        <span className="t-title min-w-0 flex-1 truncate">{name}</span>
        {right}
      </span>
    </Link>
  );
}

/* ── 左栏：收藏 + 顶级联赛 ───────────────────────────────────────── */

interface LeagueRef {
  id: number;
  name: string;
  localizedName?: string;
}

export function LeftRail() {
  const { list } = useFavourites();
  const { lang, t } = useI18n();
  const [popular, setPopular] = useState<LeagueRef[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/fm/data/allLeagues");
        if (!res.ok) return;
        const data = (await res.json()) as { popular?: LeagueRef[] };
        if (!cancelled) setPopular((data.popular ?? []).slice(0, 14));
      } catch {
        /* 左栏是增强项，取不到就少一块，不影响比赛列表 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const favTeams = list.filter((f) => f.kind === "team");
  const favLeagues = list.filter((f) => f.kind === "league");
  const favLeagueIds = new Set(favLeagues.map((f) => f.id));
  const topLeagues = popular.filter((l) => !favLeagueIds.has(l.id));

  return (
    <div className="flex flex-col gap-3">
      {favTeams.length > 0 && (
        <RailCard title={t("followedTeams")}>
          {favTeams.map((f) => (
            <RailRow
              key={`t-${f.id}`}
              href={`/teams/${f.id}/overview`}
              logo={
                <img
                  src={teamLogo(f.id)}
                  alt=""
                  width={18}
                  height={18}
                  className="h-[18px] w-[18px] object-contain"
                />
              }
              name={f.name}
            />
          ))}
        </RailCard>
      )}

      {favLeagues.length > 0 && (
        <RailCard title="已关注联赛">
          {favLeagues.map((f) => (
            <RailRow
              key={`l-${f.id}`}
              href={`/leagues/${f.id}/overview`}
              logo={
                <LeagueLogo
                  id={f.id}
                  name={f.name}
                  size={18}
                  className="h-[18px] w-[18px] object-contain"
                />
              }
              name={f.name}
            />
          ))}
        </RailCard>
      )}

      <RailCard
        title={t("topLeagues")}
        action={
          <Link
            href="/all-leagues"
            className="fs-14 font-semibold transition-opacity hover:opacity-70"
            style={{ color: "var(--link)" }}
          >
            {t("all")} →
          </Link>
        }
      >
        {topLeagues.length === 0
          ? [0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-2 px-3 py-[7px]">
                <div className="fm-skeleton h-[18px] w-[18px] rounded-full" />
                <div className="fm-skeleton h-3 w-24" />
              </div>
            ))
          : topLeagues.map((l) => (
              <RailRow
                key={l.id}
                href={`/leagues/${l.id}/overview`}
                logo={
                  <LeagueLogo
                    id={l.id}
                    name={zhLeague(l.name, lang)}
                    size={18}
                    className="h-[18px] w-[18px] object-contain"
                  />
                }
                name={zhLeague(l.name, lang)}
              />
            ))}
      </RailCard>
    </div>
  );
}

/* ── 右栏：新闻 + 联赛迷你积分榜 ─────────────────────────────────── */


/** 站内阅读页：把原文 URL / 来源 / 标题带过去，不再跳外站。 */
function articleHref(n: NewsItem): string {
  const raw = n.page?.url;
  if (!raw) return "/news";
  const u = /^https?:\/\//i.test(raw)
    ? raw
    : `https://www.fotmob.com${raw.startsWith("/") ? "" : "/"}${raw}`;
  const q = new URLSearchParams({ u, s: n.sourceStr ?? "FotMob", t: n.title });
  return `/article?${q.toString()}`;
}

function RailNews({ lang }: { lang: string }) {
  const { t } = useI18n();
  const [items, setItems] = useState<NewsItem[]>([]);
  const [now, setNow] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/fm/worldnews?lang=${lang}&page=1`);
        if (!res.ok) return;
        const data = (await res.json()) as NewsItem[] | { items?: NewsItem[] };
        const arr = Array.isArray(data) ? data : (data.items ?? []);
        if (cancelled) return;
        setItems(arr.filter((x) => x?.title).slice(0, 5));
        setNow(Date.now());
      } catch {
        /* 新闻取不到时整块隐藏 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [lang]);

  if (items.length === 0) return null;

  return (
    <RailCard
      title={t("news")}
      action={
        <Link
          href="/news"
          className="link-more"
        >
          {t("viewAll")} →
        </Link>
      }
    >
      <div className="flex flex-col gap-2 px-3 pb-3 pt-1">
        {items.map((n) => (
          <Link
            key={n.id}
            href={articleHref(n)}
            className="hv group flex gap-2.5"
          >
            {n.imageUrl ? (
              <img
                src={n.imageUrl}
                alt=""
                referrerPolicy="no-referrer"
                loading="lazy"
                className="h-[66px] w-[98px] shrink-0 rounded-[8px] object-cover transition-opacity group-hover:opacity-85"
              />
            ) : (
              <div
                className="h-[66px] w-[98px] shrink-0 rounded-[8px]"
                style={{ background: "var(--fm-hover)" }}
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 fs-16 font-medium leading-snug">
                {n.title}
              </p>
              <p className="mt-1 fs-14" style={{ color: "var(--fm-ink-4)" }}>
                {n.sourceStr ?? "FotMob"}
                {now > 0 && n.gmtTime ? ` · ${relTime(n.gmtTime, now, lang)}` : ""}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </RailCard>
  );
}

const DEFAULT_LEAGUE = 47; // 英超：未收藏任何联赛时的兜底

/** 右栏积分榜：顶部可切换联赛，整张表全部展开（fotmob 桌面版同样在首页看全表）。 */
function StandingsCard() {
  const { list } = useFavourites();
  const { lang, t } = useI18n();
  const [popular, setPopular] = useState<LeagueRef[]>([]);
  const [leagueId, setLeagueId] = useState(
    () => list.find((f) => f.kind === "league")?.id ?? DEFAULT_LEAGUE,
  );
  const [loaded, setLoaded] = useState<{ id: number; data: LeaguePayload } | null>(null);

  // 常用联赛：收藏的联赛在前，其余取 allLeagues.popular
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/fm/data/allLeagues");
        if (!res.ok) return;
        const json = (await res.json()) as { popular?: LeagueRef[] };
        if (!cancelled) setPopular(json.popular ?? []);
      } catch {
        /* 联赛列表取不到时至少还有当前联赛 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const chips = useMemo(() => {
    const seen = new Set<number>();
    const out: { id: number; name: string }[] = [];
    for (const f of list) {
      if (f.kind !== "league" || seen.has(f.id)) continue;
      seen.add(f.id);
      out.push({ id: f.id, name: f.name });
    }
    for (const l of popular) {
      if (seen.has(l.id)) continue;
      seen.add(l.id);
      out.push({ id: l.id, name: zhLeague(l.localizedName || l.name, lang) });
    }
    if (!seen.has(DEFAULT_LEAGUE)) out.push({ id: DEFAULT_LEAGUE, name: "英超" });
    return out.slice(0, 10);
  }, [list, popular, lang]);

  const activeId = chips.some((c) => c.id === leagueId) ? leagueId : (chips[0]?.id ?? DEFAULT_LEAGUE);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/fm/data/leagues?id=${activeId}`);
        if (!res.ok) return;
        const json = (await res.json()) as LeaguePayload;
        if (!cancelled) setLoaded({ id: activeId, data: json });
      } catch {
        /* 静默失败：右栏少一块不影响主列表 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeId]);

  const data = loaded && loaded.id === activeId ? loaded.data : null;
  const rows: LeagueTableRow[] = data?.table?.[0]?.data?.table?.all ?? [];
  const name = data?.details?.name;

  return (
    <RailCard
      title={zhLeague(name, lang) || "积分榜"}
      action={
        <Link
          href={`/leagues/${activeId}/table`}
          className="link-more"
        >
          {t("viewAll")} →
        </Link>
      }
    >
      <div className="flex flex-wrap gap-1.5 px-3 pb-2 pt-0.5">
        {chips.map((c) => {
          const on = c.id === activeId;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setLeagueId(c.id)}
              data-chip=""
              className="t-tab shrink-0 rounded-full px-3 py-[5px] transition-colors"
              style={{
                background: on ? "var(--color-brand)" : "var(--fm-hover)",
                color: on ? "var(--fm-on-accent)" : "var(--fm-ink-3)",
              }}
            >
              {c.name}
            </button>
          );
        })}
      </div>
      {rows.length === 0 ? (
        <div className="px-3 pb-4 pt-1">
          <div className="fm-skeleton h-4 w-2/3 rounded" />
        </div>
      ) : (
        <div className="max-h-[600px] overflow-y-auto overflow-x-clip">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="t-label w-8 pb-1.5 pl-3 pr-1 text-left font-medium">#</th>
                <th className="t-label pb-1.5 text-left font-medium">{t("teams")}</th>
                <th className="t-label w-8 pb-1.5 text-right font-medium">{t("playedShort")}</th>
                <th className="t-label w-11 pb-1.5 text-right font-medium">{t("goalDiffShort")}</th>
                <th className="t-label w-10 pb-1.5 pr-3 text-right font-medium">{t("pointsShort")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-srow="">
                  <td
                    className="t-num py-[7px] pl-3 pr-1 fs-14"
                    style={{ color: r.idx === 1 ? "var(--gold)" : "var(--fm-ink-4)" }}
                  >
                    {r.idx}
                  </td>
                  <td className="max-w-0 truncate py-[7px] fs-16 font-medium">
                    <Link href={`/teams/${r.id}/overview`} data-srow-pop="" className="truncate">
                      {zhTeamShort(r.name, lang)}
                    </Link>
                  </td>
                  <td
                    className="t-num py-[7px] text-right fs-14"
                    style={{ color: "var(--fm-ink-3)" }}
                  >
                    {r.played}
                  </td>
                  <td
                    className="t-num py-[7px] text-right fs-14"
                    style={{ color: "var(--fm-ink-3)" }}
                  >
                    {r.goalConDiff > 0 ? `+${r.goalConDiff}` : r.goalConDiff}
                  </td>
                  <td className="t-num py-[7px] pr-3 text-right fs-16 font-semibold">{r.pts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="h-1.5" />
    </RailCard>
  );
}

export function RightRail({ lang }: { lang: string }) {
  return (
    <div className="flex flex-col gap-3">
      <RailNews lang={lang} />
      <StandingsCard />
    </div>
  );
}