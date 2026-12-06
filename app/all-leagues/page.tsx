"use client";

import { RightRail } from "@/components/layout/b2/RightRail";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { leagueLogo } from "@/lib/fotmob";
import { zhCountry } from "@/lib/zhCountries";
import { zhLeagueById } from "@/lib/leagueNameById";
import { flagEmoji } from "@/lib/countryFlagEmoji";
import { useI18n } from "@/lib/i18n";
import { SearchInput } from "@/components/ui/SearchInput";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import "./b-all-leagues.css";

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

  const totalLeagues = data ? data.countries.reduce((n, c) => n + c.leagues.length, 0) : 0;
  const shownLeagues = countries.reduce((n, c) => n + c.leagues.length, 0);

  return (
    <div className="fm-page md:mt-4 b2-page b2-al b2-rail-page">
      <header className="b2-ph">
        <div className="b2-ph-main">
          <p className="b2-ph-kicker">
            <b>CH 04</b>
            <i aria-hidden="true">·</i>
            <span>联赛库</span>
            <i className="b2-al-hide-sm" aria-hidden="true">
              ·
            </i>
            <span className="b2-al-hide-sm">ALL LEAGUES</span>
          </p>
          <h1>{t("allLeagues")}</h1>
          <p className="b2-ph-sub">
            {lang === "zh"
              ? "按国家/地区归档的赛事目录：点国家展开该国的联赛，热门赛事单独置顶。"
              : "League directory by country: expand a country to list its leagues; popular competitions pinned on top."}
          </p>
        </div>

        {data ? (
          <div className="b2-ph-kpis">
            <div className="b2-ph-kpi">
              <small>{lang === "zh" ? "国家/地区" : "Countries"}</small>
              <strong>
                {data.countries.length}
                <em>{lang === "zh" ? "个" : ""}</em>
              </strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{lang === "zh" ? "赛事" : "Leagues"}</small>
              <strong>
                {totalLeagues}
                <em>{lang === "zh" ? "项" : ""}</em>
              </strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{lang === "zh" ? "热门" : "Popular"}</small>
              <strong>
                {data.popular.length}
                <em>{lang === "zh" ? "项" : ""}</em>
              </strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{lang === "zh" ? "国际赛事" : "International"}</small>
              <strong>
                {data.international?.length ?? 0}
                <em>{lang === "zh" ? "项" : ""}</em>
              </strong>
            </div>
          </div>
        ) : null}
      </header>

      <section className="b2-al-panel" aria-labelledby="al-dir-heading">
        <div className="b2-al-th">
          <span className="src">DIR</span>
          <h2 id="al-dir-heading">{lang === "zh" ? "赛事目录 · 国家 / 地区" : "Directory · by country"}</h2>
          <span className="meta">{data ? `${totalLeagues} 项` : t("loading")}</span>
        </div>

        <div className="b2-al-bar">
          {/* 占位字颜色交给 SearchInput 自己的令牌；fs-16 沿用改版前（输入字号 ≥16 时 iOS 聚焦不放大） */}
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder={lang === "zh" ? "搜索联赛或国家" : "Search league or country"}
            ariaLabel={lang === "zh" ? "搜索联赛或国家" : "Search league or country"}
            inputClassName="fs-16"
          />
          <p className="b2-al-count" aria-live="polite" aria-atomic="true">
            {!data ? t("loading") : k ? `${shownLeagues} 项` : `${totalLeagues} 项`}
          </p>
        </div>

        {!data ? (
          <SkeletonRows rows={6} avatar={false} height={16} className="pb-4" />
        ) : (
          <>
            {popular.length > 0 && !k ? (
              <>
                <div className="b2-al-sec">
                  <span className="k">PINNED</span>
                  <h2>{lang === "zh" ? "热门赛事" : "Popular"}</h2>
                  <span className="n">{popular.length}</span>
                </div>
                <div className="b2-al-pop">
                  {popular.map((l) => (
                    <Link
                      key={l.id}
                      href={`/leagues/${l.id}/overview`}
                      className="b2-al-tile fm-focus-inset"
                    >
                      <img src={leagueLogo(l.id)} alt="" width={20} height={20} data-league-logo="" />
                      <span>{zhLeagueById(l.name, lang, l.ccode, l.id)}</span>
                    </Link>
                  ))}
                </div>
              </>
            ) : null}

            <div className="b2-al-sec">
              <span className="k">ALL</span>
              <h2>{lang === "zh" ? "全部国家 / 地区" : "All countries"}</h2>
              <span className="n">{countries.length}</span>
            </div>

            {k && countries.length === 0 ? (
              <EmptyState compact title="没有匹配的联赛或国家" />
            ) : null}

            <div className="b2-al-ctries">
              {countries.map((c) => {
                const isOpen = k ? true : open === c.ccode;
                return (
                  <div key={c.ccode} className="b2-al-ctry">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen && !k ? null : c.ccode)}
                      className="b2-al-head fm-focus-inset"
                    >
                      {flagEmoji(c.ccode) ? (
                        <span aria-hidden className="b2-al-flag">
                          {flagEmoji(c.ccode)}
                        </span>
                      ) : null}
                      <span className="b2-al-name">{zhCountry(c.name, lang)}</span>
                      <span className="b2-al-n">{c.leagues.length}</span>
                      <span aria-hidden className="b2-al-chev">
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                        >
                          <path d="M6 9l6 6 6-6" />
                        </svg>
                      </span>
                    </button>
                    {isOpen && (
                      <div>
                        {c.leagues.map((l) => (
                          <Link
                            key={l.id}
                            href={`/leagues/${l.id}/overview`}
                            className="b2-al-league fm-focus-inset"
                          >
                            <img
                              src={leagueLogo(l.id)}
                              alt=""
                              width={16}
                              height={16}
                              loading="lazy"
                              data-league-logo=""
                            />
                            <span>{zhLeagueById(l.name, lang, l.ccode, l.id)}</span>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>      <RightRail
        title="相关入口"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "今日赛程", href: "/" },
          { label: "全部联赛", href: "/all-leagues" },
          { label: "FIFA 排名", href: "/fifaranking" },
          { label: "世界新闻", href: "/news" },
        ]}
      />

    </div>
  );
}
