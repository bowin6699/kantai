"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { leagueLogo } from "@/lib/fotmob";
import { zhCountry } from "@/lib/zhCountries";
import { zhLeagueById } from "@/lib/leagueNameById";
import { flagEmoji } from "@/lib/countryFlagEmoji";
import { useI18n } from "@/lib/i18n";
import { SearchInput } from "@/components/ui/SearchInput";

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
    <div className="mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5">
      <div
        className="fm-glass md:rounded-[10px]"
      >
        <div className="px-4 pb-2 pt-3.5">
          <h1 className="fs-16 font-semibold">{t("allLeagues")}</h1>
          <p className="mt-0.5 fs-14 text-[var(--fm-ink-4)] dark:text-[#9FB0C7]">
            {data ? `${data.countries.length} 个国家/地区 · ${data.countries.reduce((n, c) => n + c.leagues.length, 0)} 项赛事` : t("loading")}
          </p>
        </div>

        <div className="px-4 pb-2">
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder="搜索联赛或国家"
            ariaLabel="搜索联赛或国家"
            inputClassName="fs-16 dark:placeholder:text-[#9FB0C7] dark:placeholder:opacity-100"
          />
        </div>

        {!data ? (
          <div className="px-4 pb-4">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="fm-skeleton my-2 h-4 w-1/2" />
            ))}
          </div>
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
                      className="hv-card flex items-center gap-2 rounded-[9px] border px-2.5 py-2"
                      style={{ borderColor: "var(--fm-line)" }}
                    >
                      <span data-zoom-inner className="flex min-w-0 items-center gap-2">
                        <img src={leagueLogo(l.id)} alt="" width={20} height={20} data-league-logo="" className="h-5 w-5 shrink-0 rounded-[4px] object-contain" />
                        <span className="truncate fs-16 font-semibold">{zhLeagueById(l.name, lang, l.ccode, l.id)}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              </>
            )}

            <Head>全部国家 / 地区</Head>
            <div className="lg:columns-2 lg:gap-x-4 lg:px-3">
            {countries.map((c) => {
              const isOpen = k ? true : open === c.ccode;
              return (
                <div key={c.ccode} className="break-inside-avoid border-b" style={{ borderColor: "var(--fm-line-soft)" }}>
                  <button
                    onClick={() => setOpen(isOpen && !k ? null : c.ccode)}
                    className="flex w-full items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-[var(--fm-hover)]"
                  >
                    {flagEmoji(c.ccode) ? (
                      <span aria-hidden className="shrink-0 fs-16">
                        {flagEmoji(c.ccode)}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1 truncate fs-16 font-semibold">
                      {zhCountry(c.name, lang)}
                    </span>
                    <span className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
                      {c.leagues.length}
                    </span>
                    <span
                      className="transition-transform"
                      style={{
                        color: "var(--fm-ink-4)",
                        transform: isOpen ? "rotate(180deg)" : "none",
                      }}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                        <path d="M6 9l6 6 6-6" />
                      </svg>
                    </span>
                  </button>
                  {isOpen && (
                    <div className="fm-fade pb-1.5">
                      {c.leagues.map((l) => (
                        <Link
                          key={l.id}
                          href={`/leagues/${l.id}/overview`}
                          className="hv-line flex items-center rounded-[5px] py-[7px] pl-5 pr-3"
                        >
                          <span data-zoom-inner className="flex min-w-0 items-center gap-2">
                            <img src={leagueLogo(l.id)} alt="" width={15} height={15} loading="lazy" data-league-logo="" className="h-[15px] w-[15px] shrink-0 rounded-[3px] object-contain" />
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
    <div
      className="border-b px-4 pb-1.5 pt-3 fs-16 font-semibold text-[var(--fm-ink-4)] uppercase dark:text-[#E2E8F0]"
      style={{ borderColor: "var(--fm-line)" }}
    >
      {children}
    </div>
  );
}
