"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { MvChart } from "./MvChart";
import { SEG, SEG_GROUP, SectionTitle, Stack, segStyle } from "./ui";
import { EmptyState } from "@/components/ui/States";
import { transferZh, trophyRows, yearRange } from "./labels";
import type { MarketValue, SeasonEntry, TeamEntry } from "./types";
import type { TrophyTeam } from "@/components/team/types";

type Scope = "senior" | "national";

const COLS = "grid grid-cols-[80px_minmax(0,1fr)_34px_30px_30px_40px_12px] items-center gap-1";

function ratingText(e: SeasonEntry): string {
  const r = e.rating?.rating;
  return r && r !== "undefined" ? r : "—";
}

function SeasonTable({
  senior,
  national,
}: {
  senior: SeasonEntry[];
  national: SeasonEntry[];
}) {
  const scopes: { key: Scope; label: string }[] = [
    ...(senior.length > 0 ? [{ key: "senior" as Scope, label: "俱乐部" }] : []),
    ...(national.length > 0 ? [{ key: "national" as Scope, label: "国家队" }] : []),
  ];
  const { lang } = useI18n();
  const [scope, setScope] = useState<Scope>(scopes[0]?.key ?? "senior");
  const [open, setOpen] = useState<string | null>(null);

  if (scopes.length === 0) {
    return (
      <div data-p8="season-table">
        <SectionTitle src="SEA">赛季数据</SectionTitle>
        <EmptyState compact title="暂无赛季数据" />
      </div>
    );
  }

  const rows = (scope === "senior" ? senior : national)
    .slice()
    .sort((a, b) => (b.seasonName ?? "").localeCompare(a.seasonName ?? ""));
  const rowKey = (e: SeasonEntry, i: number) => `${e.seasonName ?? "-"}-${e.teamId ?? i}-${i}`;

  return (
    <div data-p8="season-table">
      <SectionTitle
        src="SEA"
        right={
          scopes.length > 1 ? (
            <div
              data-p8="season-scope"
              role="group"
              aria-label="赛季范围"
              className={SEG_GROUP}
            >
              {scopes.map((s) => {
                const on = s.key === scope;
                return (
                  <button
                    key={s.key}
                    type="button"
                    data-p8-item
                    aria-pressed={on}
                    onClick={() => {
                      setScope(s.key);
                      setOpen(null);
                    }}
                    className={SEG}
                    style={segStyle(on)}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          ) : null
        }
      >
        赛季数据
      </SectionTitle>

      <div className={`${COLS} px-4 pb-1 fs-14 text-ink-4`}>
        <span>赛季</span>
        <span>球队</span>
        <span className="text-right">出场</span>
        <span className="text-right">进球</span>
        <span className="text-right">助攻</span>
        <span className="text-right">评分</span>
        <span aria-hidden />
      </div>

      <div className="pb-2">
        {rows.map((e, i) => {
          const key = rowKey(e, i);
          const isOpen = open === key;
          const tours = e.tournamentStats ?? [];
          return (
            // ≥1024 多列表格隔行加 surface-2 底（HIG lists-and-tables）；悬停仍由按钮自己的 hover 底覆盖
            <div key={key} className="lg:even:bg-surface-2">
              <button
                type="button"
                data-p8="season-row"
                onClick={() => setOpen(isOpen ? null : key)}
                aria-expanded={isOpen}
                title={tours.length > 0 ? (isOpen ? "收起赛事明细" : "展开赛事明细") : undefined}
                className={`${COLS} fm-focus-inset min-h-row-dense w-full border-t border-line-soft px-4 text-left fs-14 transition-colors hover:bg-hover`}
              >
                <span className="truncate fs-14 font-semibold tabular-nums">{e.seasonName ?? "—"}</span>
                <span className="flex min-w-0 items-center gap-1">
                  {e.teamId ? (
                    <img
                      src={teamLogo(e.teamId)}
                      alt=""
                      width={16}
                      height={16}
                      className="size-4 shrink-0 object-contain"
                    />
                  ) : null}
                  <span className="truncate">{e.team ? zhTeam(e.team, lang) : "—"}</span>
                </span>
                <span className="text-right tabular-nums">{e.appearances ?? "—"}</span>
                <span className="text-right tabular-nums">{e.goals ?? "—"}</span>
                <span className="text-right tabular-nums">{e.assists ?? "—"}</span>
                <span className="text-right font-semibold tabular-nums">{ratingText(e)}</span>
                <span aria-hidden className="flex justify-center text-ink-4">
                  {tours.length > 0 ? (
                    <ChevronDown
                      className={`size-3 motion-safe:transition-transform ${isOpen ? "rotate-180" : ""}`}
                      strokeWidth={2.5}
                    />
                  ) : null}
                </span>
              </button>

              {isOpen
                ? tours.map((t, ti) => (
                    <div
                      key={`${key}-tour-${ti}`}
                      data-p8="tour-row"
                      className="flex items-center gap-2 bg-hover py-1 pl-7 pr-4 fs-14"
                    >
                      <span className="min-w-0 flex-1 truncate text-ink-2">
                        {zhLeague(t.leagueName ?? "") || "赛事"}
                      </span>
                      <span className="shrink-0 tabular-nums text-ink-3">
                        {t.appearances ?? "—"} 场 · {t.goals ?? "0"} 球 · {t.assists ?? "0"} 助 ·{" "}
                        {t.rating?.rating && t.rating.rating !== "undefined"
                          ? t.rating.rating
                          : "—"}
                      </span>
                    </div>
                  ))
                : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function History({ teams, title = "球队履历" }: { teams: TeamEntry[]; title?: string }) {
  const { lang } = useI18n();
  if (teams.length === 0) return null;
  return (
    <section>
      <SectionTitle src={title === "执教履历" ? "CCH" : "TRF"}>{title}</SectionTitle>
      <div className="px-4 pb-2">
        {teams.map((c, i) => {
          const tag = transferZh(c.transferType?.text);
          return (
            <div
              // 同一球队可能有两段经历（如租借回归），key 带上序号避免重复
              key={`${c.teamId ?? c.team ?? "team"}-${i}`}
              className="flex min-h-8 items-center gap-2 border-b border-line-soft last:border-0"
            >
              <span className="w-19 shrink-0 fs-14 tabular-nums text-ink-4">
                {yearRange(c.startDate, c.endDate, c.active)}
              </span>
              {c.teamId ? (
                <img
                  src={teamLogo(c.teamId)}
                  alt=""
                  width={16}
                  height={16}
                  className="size-4 shrink-0 object-contain"
                />
              ) : null}
              <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                {c.team ? zhTeam(c.team, lang) : "—"}
              </span>
              {tag ? (
                <span className="shrink-0 rounded-sm bg-hover px-1 fs-14 font-semibold text-ink-3">
                  {tag}
                </span>
              ) : null}
              <span className="w-22 shrink-0 text-right fs-14 tabular-nums text-ink-4">
                {c.appearances ? `${c.appearances} 场` : ""}
                {c.goals && Number(c.goals) > 0 ? ` · ${c.goals} 球` : ""}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Trophies({ rows }: { rows: ReturnType<typeof trophyRows> }) {
  const { lang } = useI18n();
  if (rows.length === 0) return null;
  return (
    <section>
      <SectionTitle src="TRO">奖杯</SectionTitle>
      <div className="px-4 pb-2">
        {rows.map((t) => (
          <div
            key={t.name}
            className="flex min-h-8 items-center gap-2 border-b border-line-soft last:border-0"
          >
            <span className="min-w-0 flex-1 truncate fs-14 font-semibold">{zhLeague(t.name, lang)}</span>
            <span className="max-w-38 shrink truncate fs-14 tabular-nums text-ink-4">
              {t.seasons.join(" · ")}
            </span>
            <span className="w-8 shrink-0 text-right fs-14 font-semibold tabular-nums text-brand-text">
              ×{t.count}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function CareerPanel({
  senior,
  national,
  teams,
  coach,
  trophies,
  values,
}: {
  senior: SeasonEntry[];
  national: SeasonEntry[];
  teams: TeamEntry[];
  coach: TeamEntry[];
  trophies: TrophyTeam[];
  values: MarketValue[];
}) {
  const hasSeasons = senior.length > 0 || national.length > 0;
  const hasMv = values.length >= 2;
  const hasHistory = teams.length > 0;
  const hasCoach = coach.length > 0;
  // trophyRows 只算一次（判空 + 渲染共用），避免同一份数据两套聚合口径
  const tRows = trophyRows(trophies).slice(0, 8);

  if (!hasSeasons && !hasMv && !hasHistory && !hasCoach && tRows.length === 0) {
    return (
      <div data-p8="career">
        <EmptyState compact title="暂无生涯数据" />
      </div>
    );
  }

  return (
    <div data-p8="career">
      <Stack>
        {/* seasonEntries 为空时 SeasonTable 自己渲染「暂无赛季数据」空态 */}
        <SeasonTable senior={senior} national={national} />
        {hasMv ? (
          <section>
            <SectionTitle src="MV">身价走势</SectionTitle>
            <MvChart values={values} />
          </section>
        ) : null}
        <History teams={teams} />
        <History teams={coach} title="执教履历" />
        <Trophies rows={tRows} />
      </Stack>
    </div>
  );
}
