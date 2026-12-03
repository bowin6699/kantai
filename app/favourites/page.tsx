"use client";

import Link from "next/link";
import { teamLogo, leagueLogo } from "@/lib/fotmob";
import { monthDay, hhmm } from "@/lib/format";
import { zhTeam, zhLeague } from "@/lib/zhNames";
import { useEffect, useMemo, useState } from "react";
import { ScorePill } from "@/components/match/ScorePill";
import { useFavourites } from "@/lib/favourites";
import { useI18n } from "@/lib/i18n";

export default function FavouritesPage() {
  const { t } = useI18n();
  const { list, remove } = useFavourites();
  const [cloud, setCloud] = useState(false);
  const [fixtures, setFixtures] = useState<
    {
      id: number;
      leagueId: number;
      utcTime: string;
      started: boolean;
      finished: boolean;
      scoreStr: string;
      home: { id?: number; name?: string; score?: number };
      away: { id?: number; name?: string; score?: number };
    }[]
  >([]);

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
  useEffect(() => {
    const ids = teams.map((f) => f.id).filter((id) => Number.isInteger(id) && id > 0).slice(0, 12);
    if (ids.length === 0) {
      setFixtures([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/favourites/fixtures?ids=${ids.join(",")}&days=10`, {
          cache: "no-store",
        });
        const data = (await res.json()) as { matches?: typeof fixtures };
        if (!cancelled) setFixtures(data.matches ?? []);
      } catch {
        if (!cancelled) setFixtures([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [teams]);

  return (
    <div className="mx-auto w-full max-w-[860px] px-3 md:mt-4 md:px-5">
      <div
        className="fm-glass md:rounded-[10px]"
      >
        <div className="px-4 pb-2 pt-3.5">
          <h1 className="fs-16 font-semibold">{t("favourites")}</h1>
          <p className="mt-0.5 fs-14 text-[var(--fm-ink-4)] dark:text-[#9FB0C7]">
            {list.length} 个关注 · {cloud ? "已同步到云端" : "保存在本地"}
          </p>
        </div>

        {list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-16">
            <span className="fs-20 opacity-50">☆</span>
            <p className="fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
              还没有关注任何球队或联赛
            </p>
            <p className="max-w-[280px] text-center fs-14 leading-relaxed text-[var(--fm-ink-4)] dark:text-[#9FB0C7]">
              在球队页或联赛页点右上角的星标即可关注。
            </p>
            {/* globals.css 里的 `a { color: inherit }` 是未分层规则，优先级高于 @layer utilities 的
                text-white，文字会继承 --fm-ink 变深黑；这里用内联 color 压死，保证浅/深色与
                hover/focus/active 各态都是纯白（内联样式只有 !important 能覆盖，页面无此类规则）。 */}
            <Link
              href="/all-leagues"
              className="mt-2 rounded-full px-4 py-1.5 fs-14 font-semibold text-white"
              style={{ background: "var(--blue)", color: "#FFFFFF" }}
            >
              去挑几个联赛
            </Link>
          </div>
        ) : (
          <div className="fm-fade pb-2">
            {[
              { title: "球队", items: teams },
              { title: "联赛", items: leagues },
            ]
              .filter((g) => g.items.length > 0)
              .map((g) => (
                <div key={g.title}>
                  <div
                    className="border-b px-4 pb-1 pt-3 fs-14 font-semibold uppercase"
                    style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-4)" }}
                  >
                    {g.title}
                  </div>
                  {g.items.map((f) => (
                    <div
                      key={`${f.kind}-${f.id}`}
                      className="hv-line mx-2 my-0.5 flex items-center gap-2.5 rounded-[6px] px-2 py-1.5"
                    >
                      <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2.5">
                        <Link
                          href={
                            f.kind === "team"
                              ? `/teams/${f.id}/overview`
                              : `/leagues/${f.id}/overview`
                          }
                          className="flex min-w-0 flex-1 items-center gap-2.5"
                        >
                          <img
                            src={f.kind === "team" ? teamLogo(f.id) : leagueLogo(f.id)}
                            alt=""
                            width={20}
                            height={20}
                            className="h-5 w-5 shrink-0 rounded-[4px] object-contain"
                          />
                          <span className="truncate fs-14 font-semibold">
                            {f.kind === "team" ? zhTeam(f.name) : zhLeague(f.name)}
                          </span>
                        </Link>
                        <button
                          onClick={() => remove(f.kind, f.id)}
                          className="shrink-0 rounded-full px-2 py-1 fs-14 font-semibold transition-colors hover:text-[var(--fm-red-text)]"
                          style={{ color: "var(--fm-ink-4)" }}
                        >
                          移除
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              ))}

            {teams.length > 0 && fixtures.length > 0 && (
              <div className="mt-1">
                <div
                  className="border-b px-4 pb-1 pt-3 fs-14 font-semibold uppercase"
                  style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-4)" }}
                >
                  关注球队的近期赛程
                </div>
                <div className="py-1">
                  {fixtures.map((m) => (
                    <Link
                      key={m.id}
                      href={`/match/${m.id}/summary`}
                      className="hv-line mx-2 my-0.5 flex items-center gap-2 rounded-[6px] px-2 py-1.5"
                    >
                      <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="w-[68px] shrink-0 fs-14" style={{ color: "var(--fm-ink-4)" }}>
                          {monthDay(new Date(m.utcTime), "zh")}
                        </span>
                        <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                          {zhTeam(m.home?.name)} <span style={{ color: "var(--fm-ink-4)" }}>vs</span>{" "}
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
                          <span className="shrink-0 fs-14 tabular-nums" style={{ color: "var(--fm-ink-3)" }}>
                            {hhmm(m.utcTime)}
                          </span>
                        )}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
