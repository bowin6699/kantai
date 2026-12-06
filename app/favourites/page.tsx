"use client";

import { RightRail } from "@/components/layout/b2/RightRail";
import Link from "next/link";
import { teamLogo, leagueLogo } from "@/lib/fotmob";
import { monthDay, hhmm } from "@/lib/format";
import { zhTeam, zhLeague } from "@/lib/zhNames";
import { useEffect, useId, useMemo, useState } from "react";
import { ScorePill } from "@/components/match/ScorePill";
import { useFavourites } from "@/lib/favourites";
import { useI18n } from "@/lib/i18n";
import { EmptyState } from "@/components/ui/States";
// 收藏页 B「控制台」皮肤（b2-fav- 前缀，只作用于本页；颜色全走 app/b-console.css 的 --b-* 令牌）
import "./b-fav.css";

interface FixtureRow {
  id: number;
  leagueId: number;
  utcTime: string;
  started: boolean;
  finished: boolean;
  scoreStr: string;
  home: { id?: number; name?: string; score?: number };
  away: { id?: number; name?: string; score?: number };
}

export default function FavouritesPage() {
  const { t } = useI18n();
  const headingId = useId();
  const { list, remove } = useFavourites();
  const [cloud, setCloud] = useState(false);
  const [fixtures, setFixtures] = useState<FixtureRow[]>([]);

  // 已登录时关注会同步到云端，副标题要如实说明（免得用户以为只存在本地）
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        const data = (await res.json()) as { user: unknown };
        if (!cancelled) setCloud(Boolean(data.user));
      } catch {
        /* 未登录或网络异常都按本地处理 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const teams = useMemo(() => list.filter((f) => f.kind === "team"), [list]);
  const leagues = useMemo(() => list.filter((f) => f.kind === "league"), [list]);

  // 关注球队的近期赛程：聚合到一张卡片，避免用户自己一场场找。
  // （与上面的云端探测一样先让出微任务再 setState：react-hooks/set-state-in-effect
  //  不允许在 effect 体里同步 setState，行为不变。）
  useEffect(() => {
    const ids = teams.map((f) => f.id).filter((id) => Number.isInteger(id) && id > 0).slice(0, 12);
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      if (ids.length === 0) {
        setFixtures([]);
        return;
      }
      try {
        const res = await fetch(`/api/favourites/fixtures?ids=${ids.join(",")}&days=10`, {
          cache: "no-store",
        });
        const data = (await res.json()) as { matches?: FixtureRow[] };
        if (!cancelled) setFixtures(data.matches ?? []);
      } catch {
        if (!cancelled) setFixtures([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [teams]);

  const groups = [
    { key: "team", title: "球队", items: teams },
    { key: "league", title: "联赛", items: leagues },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="mx-auto w-full max-w-[1180px] px-gutter md:mt-4 b2-page b2-fav b2-rail-page">
      <header className="b2-ph">
        <div className="b2-ph-main">
          <p className="b2-ph-kicker">
            <b>CH 10</b>
            <i aria-hidden="true">·</i>
            <span>收藏台</span>
            <i className="b2-fav-hide-sm" aria-hidden="true">
              ·
            </i>
            <span className="b2-fav-hide-sm">FAVOURITES</span>
          </p>
          <h1>{t("favourites")}</h1>
          <p className="b2-ph-sub" aria-live="polite" aria-atomic="true">
            {list.length} 个关注 · {cloud ? "已同步到云端" : "保存在本地"}
          </p>
        </div>

        {list.length > 0 ? (
          <div className="b2-ph-kpis">
            <div className="b2-ph-kpi">
              <small>球队</small>
              <strong>{teams.length}</strong>
            </div>
            <div className="b2-ph-kpi">
              <small>联赛</small>
              <strong>{leagues.length}</strong>
            </div>
            <div className="b2-ph-kpi">
              <small>近期赛程</small>
              <strong>{fixtures.length}</strong>
            </div>
            <div className="b2-ph-kpi">
              <small>存储</small>
              <strong className="b2-fav-kpi-text">{cloud ? "云端" : "本机"}</strong>
            </div>
          </div>
        ) : null}
      </header>

      {list.length === 0 ? (
        <div className="b2-fav-panel b2-fav-panel-empty">
          <div className="b2-fav-ph">
            <span className="b2-fav-src">EMPTY</span>
            <h2>待加入</h2>
            <span className="b2-fav-meta">00</span>
          </div>
          <EmptyState
            icon="☆"
            className="py-16"
            title="还没有关注任何球队或联赛"
            hint="在球队页或联赛页点右上角的星标即可关注。"
            action={
              /* globals.css 里的 `a { color: inherit }` 是未分层规则，优先级高于 @layer utilities 的
                 文字色；这里用内联 style 定底色与字色。--fm-on-accent 在浅/深色下都与 --fm-accent 底对比达标。 */
              <Link
                href="/all-leagues"
                className="fm-press fm-hit-y inline-flex rounded-md px-4 py-2 fs-14 font-semibold b2-fav-cta"
                style={{ background: "var(--fm-accent)", color: "var(--fm-on-accent)" }}
              >
                去挑几个联赛
              </Link>
            }
          />
        </div>
      ) : (
        <div className="b2-fav-grid fm-fade">
          {groups.map((g, gi) => (
            <section
              key={g.key}
              className="b2-fav-panel"
              aria-labelledby={`${headingId}-g${gi}`}
            >
              <div className="b2-fav-ph">
                <span className="b2-fav-src">{g.key === "team" ? "TEAM" : "LEAGUE"}</span>
                <h2 id={`${headingId}-g${gi}`}>{g.title}</h2>
                <span className="b2-fav-meta">{String(g.items.length).padStart(2, "0")}</span>
              </div>

              <div className="b2-fav-list">
                {g.items.map((f, i) => {
                  const name = f.kind === "team" ? zhTeam(f.name) : zhLeague(f.name);
                  return (
                    <div key={`${f.kind}-${f.id}`} className="b2-fav-row">
                      <span data-zoom-inner className="b2-fav-inner">
                        <span className="b2-fav-idx" aria-hidden="true">
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <Link
                          href={
                            f.kind === "team"
                              ? `/teams/${f.id}/overview`
                              : `/leagues/${f.id}/overview`
                          }
                          className="fm-focus-inset b2-fav-link"
                        >
                          <img
                            src={f.kind === "team" ? teamLogo(f.id) : leagueLogo(f.id)}
                            alt=""
                            width={20}
                            height={20}
                            className="b2-fav-logo"
                          />
                          <span className="b2-fav-name">{name}</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => remove(f.kind, f.id)}
                          aria-label={`移除 ${name}`}
                          className="fm-hit b2-fav-remove"
                        >
                          移除
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          {teams.length > 0 && fixtures.length > 0 && (
            <section className="b2-fav-panel b2-fav-panel-wide" aria-labelledby={`${headingId}-fx`}>
              <div className="b2-fav-ph">
                <span className="b2-fav-src">FIX</span>
                <h2 id={`${headingId}-fx`}>关注球队的近期赛程</h2>
                <span className="b2-fav-meta">
                  {String(fixtures.length).padStart(2, "0")} · 10D
                </span>
              </div>

              <div className="b2-fav-list">
                {fixtures.map((m) => (
                  <Link
                    key={m.id}
                    href={`/match/${m.id}/summary`}
                    className="fm-focus-inset b2-fav-row b2-fav-fix"
                  >
                    <span data-zoom-inner className="b2-fav-inner">
                      <span className="b2-fav-date">{monthDay(new Date(m.utcTime), "zh")}</span>
                      <span className="b2-fav-fixname">
                        {zhTeam(m.home?.name)} <span className="b2-fav-vs">vs</span>{" "}
                        {zhTeam(m.away?.name)}
                      </span>
                      {m.finished || m.started ? (
                        <ScorePill
                          home={m.home?.score ?? 0}
                          away={m.away?.score ?? 0}
                          show
                          live={m.started && !m.finished}
                        />
                      ) : (
                        <span className="b2-fav-time">{hhmm(m.utcTime)}</span>
                      )}
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      )}      <RightRail
        title="相关入口"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "今日赛程", href: "/" },
          { label: "世界新闻", href: "/news" },
          { label: "设置", href: "/settings" },
          { label: "全部联赛", href: "/all-leagues" },
        ]}
      />

    </div>
  );
}
