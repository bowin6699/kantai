"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { leagueLogo } from "@/lib/fotmob";
import { zhCountry } from "@/lib/zhCountries";
import { zhLeagueById } from "@/lib/leagueNameById";
import { flagEmoji } from "@/lib/countryFlagEmoji";
import { useI18n } from "@/lib/i18n";
import { SearchInput } from "@/components/ui/SearchInput";
import { EmptyState, SkeletonRows } from "@/components/ui/States";

interface LeagueRef {
  id: number;
  name: string;
  localizedName?: string;
  pageUrl?: string;
  ccode?: string;
}

interface CountryBlock {
  ccode: string;
  name: string;
  localizedName?: string;
  leagues: LeagueRef[];
}

interface AllLeagues {
  popular: LeagueRef[];
  international: LeagueRef[];
  countries: CountryBlock[];
}

export default function AllLeaguesPage() {
  const { t, lang } = useI18n();
  const [data, setData] = useState<AllLeagues | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/fm/data/allLeagues");
      setData(await res.json());
    })();
  }, []);

  const k = q.trim().toLowerCase();

  const countries = useMemo(() => {
    if (!data) return [];
    if (!k) return data.countries;
    return data.countries
      .map((c) => ({
        ...c,
        leagues: c.leagues.filter((l) => {
          const leagueZh = zhLeagueById(l.name, lang, l.ccode, l.id).toLowerCase();
          const countryZh = zhCountry(c.name, lang).toLowerCase();
          return (
            l.name.toLowerCase().includes(k) ||
            leagueZh.includes(k) ||
            (c.name ?? "").toLowerCase().includes(k) ||
            countryZh.includes(k)
          );
        }),
      }))
      .filter((c) => c.leagues.length > 0);
  }, [data, k, lang]);

  const popular = useMemo(
    () =>
      !data
        ? []
        : data.popular.filter(
            (l) =>
              l.name.toLowerCase().includes(k) ||
              zhLeagueById(l.name, lang, l.ccode, l.id).toLowerCase().includes(k),
          ),
    [data, k, lang],
  );

  return (
    <div className="fm-page md:mt-4">
      <div className="fm-glass">
        <div className="px-4 pb-2 pt-3">
          <h1 className="fs-16 font-semibold">{t("allLeagues")}</h1>
          <p className="mt-1 fs-14 text-ink-4">
            {data ? `${data.countries.length} 个国家/地区 · ${data.countries.reduce((n, c) => n + c.leagues.length, 0)} 项赛事` : t("loading")}
          </p>
        </div>

        <div className="px-4 pb-2">
          {/* 占位字颜色交给 SearchInput 自己的令牌；fs-16 沿用改版前（输入字号 ≥16 时 iOS 聚焦不放大） */}
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder="搜索联赛或国家"
            ariaLabel="搜索联赛或国家"
            inputClassName="fs-16"
          />
        </div>

        {!data ? (
          <SkeletonRows rows={6} avatar={false} height={16} className="pb-4" />
        ) : (
          <div className="fm-fade pb-2">
            {popular.length > 0 && !k && (
              <>
                <Head>热门赛事</Head>
                <div className="grid grid-cols-2 gap-2 px-3 py-2">
                  {popular.map((l) => (
                    <Link
                      key={l.id}
                      href={`/leagues/${l.id}/overview`}
                      className="hv-card flex min-h-row items-center gap-2 rounded-sm border border-line px-3"
                    >
                      <span data-zoom-inner className="flex min-w-0 items-center gap-2">
                        <img src={leagueLogo(l.id)} alt="" width={20} height={20} data-league-logo="" className="size-5 shrink-0 object-contain" />
                        <span className="truncate fs-16 font-semibold">{zhLeagueById(l.name, lang, l.ccode, l.id)}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              </>
            )}

            <Head>全部国家 / 地区</Head>
            {k && countries.length === 0 ? (
              <EmptyState compact title="没有匹配的联赛或国家" />
            ) : null}
            <div className="lg:columns-2 lg:gap-x-4 lg:px-3">
            {countries.map((c) => {
              const isOpen = k ? true : open === c.ccode;
              return (
                <div key={c.ccode} className="break-inside-avoid border-b border-line-soft">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen && !k ? null : c.ccode)}
                    className="group fm-focus-inset flex min-h-row w-full items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-hover active:bg-[var(--fm-press)]"
                  >
                    {flagEmoji(c.ccode) ? (
                      <span aria-hidden className="shrink-0 fs-16">
                        {flagEmoji(c.ccode)}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1 truncate fs-16 font-semibold">
                      {zhCountry(c.name, lang)}
                    </span>
                    {/* 悬停底上 ink-4 只有 4.39:1，换 ink-3 */}
                    <span className="fs-14 text-ink-4 group-hover:text-ink-3">
                      {c.leagues.length}
                    </span>
                    <span
                      aria-hidden
                      className={`text-ink-4 transition-transform group-hover:text-ink-3 ${isOpen ? "rotate-180" : ""}`}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                        <path d="M6 9l6 6 6-6" />
                      </svg>
                    </span>
                  </button>
                  {isOpen && (
                    <div className="fm-fade pb-2">
                      {c.leagues.map((l) => (
                        <Link
                          key={l.id}
                          href={`/leagues/${l.id}/overview`}
                          className="hv-line fm-focus-inset flex min-h-row items-center rounded-sm pl-5 pr-3"
                        >
                          <span data-zoom-inner className="flex min-w-0 items-center gap-2">
                            <img src={leagueLogo(l.id)} alt="" width={16} height={16} loading="lazy" data-league-logo="" className="size-4 shrink-0 object-contain" />
                            <span className="truncate fs-16">{zhLeagueById(l.name, lang, l.ccode, l.id)}</span>
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Head({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="border-b border-line px-4 pb-2 pt-3 fs-16 font-semibold uppercase text-ink-3">
      {children}
    </h2>
  );
}
