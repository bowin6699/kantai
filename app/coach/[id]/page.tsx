import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SectionTitle } from "@/components/player/ui";
import {
  getCoach,
  listCoachSeasons,
  listCoachTeams,
  type CoachSeasonRow,
} from "@/lib/coachDb";
import { teamLogo } from "@/lib/fotmob";
import { zhCountryOrCode } from "@/lib/zhCountries";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhPlayer } from "@/lib/zhPlayers";

/**
 * 教练独立页：`/coach/[id]`。
 *
 * 数据全部来自本地镜像（`lib/coachDb.ts`）——球队页拿到 `overview.coachHistory`
 * 之后顺手落库，冷门教练由 `scripts/seed-coaches.mjs` 批量补齐；页面本身不再
 * 访问上游，所以上游抖动 / 改版时教练页不受影响。
 *
 * 服务端页面没有读取用户语言（i18n 是纯客户端的 `fm-lang`），因此固定按中文
 * 渲染，与其它 server 页面（球队 / 球员页）的约定一致。
 */

const LANG = "zh";

/** 教练名：词典 / 音译兜底；极端情况下退回英文原文，保证不出现空标题。 */
function coachName(raw: string): string {
  return zhPlayer(raw, LANG) || raw;
}

/* -------------------------------- 赛季汇总 ------------------------------- */

interface CoachTotals {
  games: number;
  win: number;
  draw: number;
  loss: number;
  winPct: number | null;
  /** 各赛季场均积分的均值（没有赛季数据时为 null）。 */
  ppg: number | null;
}

function aggregate(seasons: readonly CoachSeasonRow[]): CoachTotals {
  let games = 0;
  let win = 0;
  let draw = 0;
  let loss = 0;
  let ppgSum = 0;
  let ppgCount = 0;

  for (const s of seasons) {
    if (s.win !== null && s.draw !== null && s.loss !== null) {
      games += s.win + s.draw + s.loss;
      win += s.win;
      draw += s.draw;
      loss += s.loss;
    }
    if (s.ppg !== null) {
      ppgSum += s.ppg;
      ppgCount += 1;
    }
  }

  return {
    games,
    win,
    draw,
    loss,
    winPct: games > 0 ? Math.round((win / games) * 100) : null,
    ppg: ppgCount > 0 ? ppgSum / ppgCount : null,
  };
}

const dash = "—";

/* --------------------------------- 页面 ---------------------------------- */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const coach = getCoach(Number(id));
  if (!coach) return { title: "教练" };
  const name = coachName(coach.name);
  return {
    title: `${name} — 执教履历与数据 `,
    description: `${name} 执教过的球队、赛季战绩与胜率。`,
  };
}

export default async function CoachPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const coachId = Number(id);
  const coach = getCoach(coachId);
  if (!coach) notFound();

  const name = coachName(coach.name);
  const seasons = listCoachSeasons(coachId);
  const teams = listCoachTeams(coachId);
  const totals = aggregate(seasons);

  // “当前球队”取最近一个赛季执教的球队（镜像可能落后于上游，所以文案叫“最近执教”）。
  const latest = seasons[0] ?? null;
  const currentTeam =
    latest && latest.team_name
      ? { id: latest.team_id, name: latest.team_name, season: latest.season }
      : null;
  const country = coach.country_code ?? coach.country;

  const statCells: { label: string; value: string }[] = [
    { label: "场次", value: String(totals.games) },
    { label: "胜", value: String(totals.win) },
    { label: "平", value: String(totals.draw) },
    { label: "负", value: String(totals.loss) },
    { label: "胜率", value: totals.winPct === null ? dash : `${totals.winPct}%` },
    { label: "场均积分", value: totals.ppg === null ? dash : totals.ppg.toFixed(2) },
  ];

  return (
    <div className="mx-auto w-full max-w-[1760px] px-3 md:mt-4 md:px-5">
      {/* hero：头像 + 姓名 + 国籍 / 最近执教的球队 + 生涯汇总 */}
      <section
        className="fm-glass overflow-clip md:rounded-[10px]"
        style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
        data-p8="coach-hero"
      >
        <div className="flex items-center gap-3.5 px-4 py-4">
          <span
            aria-hidden
            className="grid h-16 w-16 shrink-0 place-items-center rounded-full fs-20 font-semibold"
            style={{ background: "var(--fm-hover)", color: "var(--fm-ink-3)" }}
          >
            {name.slice(0, 1)}
          </span>

          <div className="min-w-0 flex-1">
            <h1 className="truncate fs-20 font-semibold leading-tight">{name}</h1>
            <div
              className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 fs-14"
              style={{ color: "var(--fm-ink-3)" }}
            >
              {country ? (
                <span
                  className="rounded-[3px] px-1.5 py-px fs-14 font-semibold"
                  style={{ background: "var(--fm-hover)", color: "var(--fm-ink-2)" }}
                >
                  {zhCountryOrCode(country, LANG)}
                </span>
              ) : null}

              {currentTeam ? (
                <>
                  <img
                    src={teamLogo(currentTeam.id)}
                    alt=""
                    width={15}
                    height={15}
                    className="h-[15px] w-[15px] object-contain"
                  />
                  <Link href={`/teams/${currentTeam.id}/overview`} className="truncate hover:underline">
                    {zhTeam(currentTeam.name, LANG)}
                  </Link>
                  <span className="shrink-0" style={{ color: "var(--fm-ink-4)" }}>
                    · 最近执教 {currentTeam.season}
                  </span>
                </>
              ) : (
                <span style={{ color: "var(--fm-ink-4)" }}>暂无执教记录</span>
              )}
            </div>
          </div>
        </div>

        <div
          className="grid grid-cols-3 gap-px border-t sm:grid-cols-6"
          style={{ background: "var(--fm-line)", borderColor: "var(--fm-line)" }}
        >
          {statCells.map((cell) => (
            <div
              key={cell.label}
              className="py-2 text-center"
              style={{ background: "var(--fm-card)" }}
            >
              <div className="fs-16 font-semibold tabular-nums">{cell.value}</div>
              <div className="mt-0.5 fs-14" style={{ color: "var(--fm-ink-4)" }}>
                {cell.label}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 执教过的球队：只有一支时不重复展示（hero 里已经有） */}
      {teams.length > 1 ? (
        <section
          className="fm-glass mt-3 overflow-clip md:rounded-[10px]"
          style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
          data-p8="coach-teams"
        >
          <SectionTitle
            right={
              <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
                {teams.length} 支
              </span>
            }
          >
            执教球队
          </SectionTitle>
          <ul className="px-3 pb-2">
            {teams.map((t) => (
              <li
                key={t.team_id}
                className="flex items-center gap-2 border-b py-[7px] last:border-0"
                style={{ borderColor: "var(--fm-line-soft)" }}
              >
                <img
                  src={teamLogo(t.team_id)}
                  alt=""
                  width={18}
                  height={18}
                  className="h-[18px] w-[18px] shrink-0 object-contain"
                />
                <Link
                  href={`/teams/${t.team_id}/overview`}
                  className="min-w-0 flex-1 truncate fs-14 font-semibold hover:underline"
                >
                  {t.team_name ? zhTeam(t.team_name, LANG) : String(t.team_id)}
                </Link>
                <span
                  className="shrink-0 fs-14 tabular-nums"
                  style={{ color: "var(--fm-ink-4)" }}
                >
                  {t.first_season} – {t.last_season}
                </span>
                <span
                  className="w-[42px] shrink-0 text-right fs-14 tabular-nums"
                  style={{ color: "var(--fm-ink-3)" }}
                >
                  {t.seasons} 季
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* 赛季明细 */}
      <section
        className="fm-glass mt-3 overflow-clip md:rounded-[10px]"
        style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
        data-p8="coach-seasons"
      >
        <SectionTitle
          right={
            <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
              {seasons.length} 季
            </span>
          }
        >
          执教赛季
        </SectionTitle>

        {seasons.length === 0 ? (
          <p className="px-4 py-8 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
            暂无该教练的详细记录
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse">
              <thead>
                <tr className="fs-14 uppercase" style={{ color: "var(--fm-ink-4)" }}>
                  <th className="whitespace-nowrap px-3 py-1.5 text-left font-normal">赛季</th>
                  <th className="whitespace-nowrap px-3 py-1.5 text-left font-normal">球队</th>
                  <th className="whitespace-nowrap px-3 py-1.5 text-left font-normal">联赛</th>
                  <th className="whitespace-nowrap px-3 py-1.5 text-right font-normal">场次</th>
                  <th className="whitespace-nowrap px-3 py-1.5 text-right font-normal">胜</th>
                  <th className="whitespace-nowrap px-3 py-1.5 text-right font-normal">平</th>
                  <th className="whitespace-nowrap px-3 py-1.5 text-right font-normal">负</th>
                  <th className="whitespace-nowrap px-3 py-1.5 text-right font-normal">
                    场均积分
                  </th>
                  <th className="whitespace-nowrap px-3 py-1.5 text-right font-normal">胜率</th>
                </tr>
              </thead>
              <tbody>
                {seasons.map((s, i) => {
                  const games =
                    s.win !== null && s.draw !== null && s.loss !== null
                      ? s.win + s.draw + s.loss
                      : null;
                  return (
                    <tr
                      key={`${s.season}-${s.team_id}`}
                      className="border-t"
                      style={{ borderColor: "var(--fm-line-soft)" }}
                    >
                      <td
                        className="whitespace-nowrap px-3 py-[7px] fs-14 tabular-nums"
                        style={{ color: "var(--fm-ink-3)" }}
                      >
                        {s.season}
                      </td>
                      <td className="px-3 py-[7px]">
                        <Link
                          href={`/teams/${s.team_id}/overview`}
                          className="inline-flex items-center gap-1.5 fs-14 font-semibold hover:underline"
                        >
                          <img
                            src={teamLogo(s.team_id)}
                            alt=""
                            width={16}
                            height={16}
                            className="h-[16px] w-[16px] object-contain"
                          />
                          <span className="truncate">
                            {s.team_name ? zhTeam(s.team_name, LANG) : String(s.team_id)}
                          </span>
                        </Link>
                      </td>
                      <td
                        className="whitespace-nowrap px-3 py-[7px] fs-14"
                        style={{ color: "var(--fm-ink-3)" }}
                      >
                        {s.league_name ? zhLeague(s.league_name, LANG) : dash}
                      </td>
                      <td className="px-3 py-[7px] text-right fs-14 tabular-nums">
                        {games === null ? dash : String(games)}
                      </td>
                      <td className="px-3 py-[7px] text-right fs-14 tabular-nums">
                        {s.win ?? dash}
                      </td>
                      <td className="px-3 py-[7px] text-right fs-14 tabular-nums">
                        {s.draw ?? dash}
                      </td>
                      <td className="px-3 py-[7px] text-right fs-14 tabular-nums">
                        {s.loss ?? dash}
                      </td>
                      <td
                        className="px-3 py-[7px] text-right fs-14 tabular-nums"
                        style={{ color: "var(--fm-ink-3)" }}
                      >
                        {s.ppg === null ? dash : s.ppg.toFixed(2)}
                      </td>
                      <td
                        className="px-3 py-[7px] text-right fs-14 font-semibold tabular-nums"
                        style={{ color: i === 0 ? "var(--color-brand)" : "var(--fm-ink-2)" }}
                      >
                        {s.win_pct === null ? dash : `${Math.round(s.win_pct * 100)}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
