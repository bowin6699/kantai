"use client";

import { useMemo, useState } from "react";
import { formChipStyle } from "@/components/league/LeagueTable";
import Link from "next/link";
import { teamLogo } from "@/lib/fotmob";
import { LeagueLogo } from "@/components/ui/LeagueLogo";
import { useI18n } from "@/lib/i18n";
import { zhTeam } from "@/lib/zhNames";
import { hhmm, monthDay } from "@/lib/format";
import { zhPlayer } from "@/lib/zhPlayers";
import { zhCountryOrCode } from "@/lib/zhCountries";
import { PlayerAvatar } from "./PlayerAvatar";
import type { SquadGroup, SquadMember, TeamFixtureItem } from "./types";

/* ------------------------------- 赛程列表 -------------------------------- */

export function TeamFixtures({
  fixtures,
  teamId,
  folding = false,
}: {
  fixtures: TeamFixtureItem[];
  teamId: number;
  /** 仅 fixtures tab 开启「默认定位当前赛程」；overview 复用旧行为（不折叠、不排序）。 */
  folding?: boolean;
}) {
  const { t, lang } = useI18n();
  const [showAll, setShowAll] = useState(false);

  // 上游 allFixtures 不保证严格时间序，先按 utcTime 升序排（无效时间排末尾），
  // 再定位「当前赛程」。overview 传入的是已切片的 upcoming/past，保持原顺序。
  const ordered = useMemo(() => {
    if (!folding) return fixtures;
    const ts = (f: TeamFixtureItem) => {
      const raw = f.status?.utcTime;
      const v = raw ? new Date(raw).getTime() : Number.NaN;
      return Number.isFinite(v) ? v : Number.POSITIVE_INFINITY;
    };
    return [...fixtures].sort((a, b) => ts(a) - ts(b));
  }, [fixtures, folding]);

  // 第一场未开赛或进行中的比赛；全部完赛则折叠全部历史（currentIdx = length）。
  const currentIdx = useMemo(() => {
    if (!folding) return 0;
    const idx = ordered.findIndex((f) => !f.status?.finished);
    return idx >= 0 ? idx : ordered.length;
  }, [ordered, folding]);

  const startAt = !showAll && currentIdx > 0 ? currentIdx : 0;
  const visible = startAt > 0 ? ordered.slice(startAt) : ordered;

  if (!fixtures.length)
    return (
      <div className="px-4 py-12 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
        {t("noUpcoming")}
      </div>
    );

  return (
    <div className="py-0.5">
      {folding && !showAll && currentIdx > 0 && (
        <div className="px-4 pt-3">
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="w-full rounded-[8px] border px-3 py-2 fs-14 font-medium"
            style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-3)" }}
            data-show-all-matches=""
            data-show-all-rounds=""
          >
            查看前面的赛程（共 {currentIdx} 场）
          </button>
        </div>
      )}
      {folding && showAll && currentIdx > 0 && (
        <div className="px-4 pt-3">
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="w-full rounded-[8px] px-3 py-2 fs-14 font-medium"
            style={{ background: "var(--fm-hover)", color: "var(--fm-ink-3)" }}
            data-back-to-current=""
          >
            回到当前赛程
          </button>
        </div>
      )}
      {visible.map((f, i) => {
        const isHome = String(f.home?.id) === String(teamId);
        const opp = isHome ? f.away : f.home;
        const myScore = isHome ? f.home?.score : f.away?.score;
        const oppScore = isHome ? f.away?.score : f.home?.score;
        const fin = f.status?.finished;
        const live = f.status?.started && !f.status?.finished;
        const res =
          fin && myScore !== undefined && oppScore !== undefined
            ? myScore > oppScore
              ? "W"
              : myScore === oppScore
                ? "D"
                : "L"
            : null;

        return (
          <Link
            key={`${f.id}-${i}`}
            href={`/match/${f.id}`}
            className="hv-line flex items-center gap-2 px-4 py-[7px]"
          >
            <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className="num w-[62px] shrink-0 whitespace-nowrap fs-14 font-semibold"
              style={{ color: live ? "var(--color-live)" : "var(--fm-ink-4)" }}
            >
              {live
                ? "LIVE"
                : monthDay(new Date(f.status?.utcTime ?? 0), lang)}
            </span>

            {f.tournament?.leagueId && (
              <LeagueLogo
                id={f.tournament.leagueId}
                size={14}
                className="hidden h-3.5 w-3.5 object-contain sm:block"
              />
            )}

            <span
              className="w-4 shrink-0 text-center fs-14 font-semibold"
              style={{ color: "var(--fm-ink-4)" }}
            >
              {isHome ? "主" : "客"}
            </span>

            <img
              src={teamLogo(opp?.id ?? 0)}
              alt=""
              width={17}
              height={17}
              className="h-[17px] w-[17px] object-contain"
            />
            <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
              {zhTeam(opp?.name, lang)}
            </span>

            {fin || live ? (
              <span
                className="min-w-[46px] rounded-[4px] px-1 py-0.5 text-center fs-14 font-semibold tabular-nums"
                style={{ background: "var(--fm-hover)" }}
              >
                {myScore ?? 0} - {oppScore ?? 0}
              </span>
            ) : (
              <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
                {hhmm(f.status?.utcTime)}
              </span>
            )}

            {res && (
              <span
                className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[4px] fs-12 font-semibold leading-none text-[var(--fm-on-ink)]"
                style={{
                  background:
                    res === "W"
                      ? "var(--color-brand)"
                      : res === "D"
                        ? "var(--fm-ink-4)"
                        : "var(--color-live)",
                }}
                title={res === "W" ? "胜" : res === "D" ? "平" : "负"}
              >
                {res === "W" ? "胜" : res === "D" ? "平" : "负"}
              </span>
            )}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

/* -------------------------------- 阵容列表 ------------------------------- */

const GROUP_TITLE: Record<string, string> = {
  coach: "教练组",
  keepers: "门将",
  defenders: "后卫",
  midfielders: "中场",
  attackers: "前锋",
};

export function SquadList({ groups }: { groups: SquadGroup[] }) {
  if (!groups?.length)
    return (
      <div className="px-4 py-12 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
        暂无阵容
      </div>
    );

  return (
    <div className="px-3 pb-3 pt-0.5">
      {groups.map((g) => (
        <section
          key={g.title}
          className="mt-2 overflow-hidden rounded-[8px] border"
          style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
        >
          <div
            className="flex items-baseline gap-2 border-b px-2.5 py-[5px]"
            style={{ borderColor: "var(--fm-line-soft)", background: "var(--fm-hover)" }}
          >
            <span
              className="fs-14 font-semibold tracking-wide"
              style={{ color: "var(--fm-ink-3)" }}
            >
              {GROUP_TITLE[g.title] ?? g.title}
            </span>
            <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
              {g.members.length}
            </span>
          </div>
          {g.members.map((m) => (
            <SquadRow key={m.id} m={m} />
          ))}
        </section>
      ))}
    </div>
  );
}

function SquadRow({ m }: { m: SquadMember }) {
  const { lang } = useI18n();
  const staff = m.role?.key === "coach";
  const goals = typeof m.goals === "number" && m.goals > 0 ? m.goals : 0;
  const rating = typeof m.rating === "number" && m.rating > 0 ? m.rating : null;

  return (
    <Link
      href={`/players/${m.id}`}
      className="hv-line flex h-[34px] items-center border-b px-2.5 last:border-0"
      style={{ borderColor: "var(--fm-line-soft)" }}
    >
      <span data-zoom-inner className="flex h-full min-w-0 flex-1 items-center gap-2">
      {/* 球衣号：无号码（教练）留空，不写占位符 */}
      <span
        className="w-[18px] shrink-0 text-right fs-14 font-semibold tabular-nums"
        style={{ color: "var(--fm-ink-4)" }}
      >
        {m.shirtNumber ?? ""}
      </span>

      <PlayerAvatar id={m.id} name={m.name} size={22} />

      <span className="min-w-0 flex-1 truncate fs-14 font-semibold leading-none">
        {zhPlayer(m.name, lang)}
      </span>

      {m.injury ? (
        <span
          className="shrink-0 rounded-[3px] px-1 fs-14 font-semibold leading-[15px] text-[var(--fm-on-ink)]"
          style={{ background: "var(--color-live)" }}
        >
          伤
        </span>
      ) : null}

      {staff ? (
        <span className="shrink-0 fs-14" style={{ color: "var(--fm-ink-4)" }}>
          {zhCountryOrCode(m.cname || m.ccode || "", lang)}
        </span>
      ) : (
        <>
          <span
            className="w-[34px] shrink-0 text-right fs-14 tabular-nums"
            style={{ color: "var(--fm-ink-4)" }}
          >
            {m.age ? `${m.age}岁` : ""}
          </span>
          {/* 固定宽度占位：进球列与评分列宽度恒定，避免右侧徽标左右浮动 */}
          <span
            className="w-[26px] shrink-0 text-right fs-14 font-semibold tabular-nums"
            style={{ color: "var(--color-brand)" }}
          >
            {goals > 0 ? `${goals}球` : ""}
          </span>
          {rating ? (
            <span
              className="grid h-[16px] w-[28px] shrink-0 place-items-center rounded-[3px] fs-14 font-semibold tabular-nums text-[var(--fm-rate-ink)]"
              style={{
                background:
                  rating >= 8
                    ? "var(--fm-rate-8)"
                    : rating >= 7
                      ? "var(--fm-rate-7)"
                      : rating >= 6
                        ? "var(--fm-rate-6)"
                        : "var(--fm-rate-5)",
              }}
            >
              {rating.toFixed(2)}
            </span>
          ) : (
            <span className="h-[16px] w-[28px] shrink-0" aria-hidden />
          )}
        </>
      )}
      </span>
    </Link>
  );
}

/* -------------------------------- 近况条形 ------------------------------- */

export function FormPills({ form }: { form: (string | { resultString?: string })[] }) {
  if (!form?.length) return null;
  const seq = form
    .slice(-5)
    .map((f) => (typeof f === "string" ? f : (f?.resultString ?? "")))
    .filter(Boolean);
  return (
    <span className="flex items-center gap-1">
      {seq.map((f, i) => (
        <span
          key={i}
          className="grid h-[18px] w-[18px] place-items-center rounded-[4px] fs-12 font-semibold leading-none"
          style={formChipStyle(f)}
        >
          {f === "W" ? "胜" : f === "D" ? "平" : "负"}
        </span>
      ))}
    </span>
  );
}
