import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageShell } from "@/components/extra/Shell";
import { RightRail } from "@/components/layout/b2/RightRail";
import { EmptyState } from "@/components/ui/States";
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
import "../b-coach.css";

/**
 * 教练独立页：`/coach/[id]`。
 *
 * 数据全部来自本地镜像（`lib/coachDb.ts`）——球队页拿到 `overview.coachHistory`
 * 之后顺手落库，冷门教练由 `scripts/seed-coaches.mjs` 批量补齐；页面本身不再
 * 访问上游，所以上游抖动 / 改版时教练页不受影响。
 *
 * 服务端页面没有读取用户语言（i18n 是纯客户端的 `fm-lang`），因此固定按中文
 * 渲染，与其它 server 页面（球队 / 球员页）的约定一致。
 *
 * 视觉是 B「控制台」皮肤：外壳 / 页头类来自 `components/extra/Shell.tsx`
 * （`PageShell`），本页专属样式在 `b-coach.css`（前缀 `b2-coach-`），
 * 只做 JSX 结构与 class 的替换，取数与跳转地址保持不变。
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
  const firstSeason = seasons.length > 0 ? seasons[seasons.length - 1].season : null;

  // 4 格 KPI：执教场次 / 胜率 / 场均积分 / 最近执教（队名是唯一一格非数字）
  const kpis: { label: string; value: string; text?: boolean }[] = [
    { label: "执教场次", value: String(totals.games) },
    { label: "胜率", value: totals.winPct === null ? dash : `${totals.winPct}%` },
    { label: "场均积分", value: totals.ppg === null ? dash : totals.ppg.toFixed(2) },
    {
      label: "最近执教",
      value: currentTeam ? zhTeam(currentTeam.name, LANG) : dash,
      text: true,
    },
  ];

  // 战绩条：胜 / 平 / 负三段，宽度按合计场次占比铺开（没有合计就不画）
  const tally =
    totals.games > 0
      ? [
          { key: "w", label: "胜", value: totals.win },
          { key: "d", label: "平", value: totals.draw },
          { key: "l", label: "负", value: totals.loss },
        ]
      : [];

  // 侧轨「档案」：只用已有字段，不和 KPI 条重复
  const kvRows: { k: string; v: string }[] = [];
  if (country) kvRows.push({ k: "国家 / 地区", v: zhCountryOrCode(country, LANG) });
  if (firstSeason) kvRows.push({ k: "最早赛季", v: firstSeason });
  if (teams.length > 0) kvRows.push({ k: "执教球队", v: `${teams.length} 支` });
  if (seasons.length > 0) kvRows.push({ k: "执教赛季", v: `${seasons.length} 季` });

  return (
    <PageShell wide rail={
        <RightRail
          title="相关入口"
          code="REL"
          src="EDGE · 导览"
          items={[
            { label: "全部联赛", href: "/all-leagues" },
            { label: "世界新闻", href: "/news" },
            { label: "转会与传闻", href: "/transfers" },
            { label: "今日赛程", href: "/" },
          ]}
        />
      }>
      <div className="b2-coach">
        {/* 频道头：方块首字 + kicker + 姓名 + 最近执教（队徽/链接）+ KPI 计数行 */}
        <header className="b2-coach-chan" data-p8="coach-hero">
          <div aria-hidden className="b2-coach-id">
            {name.slice(0, 1)}
          </div>

          <div className="b2-coach-chan-main">
            <p className="b2-coach-kick">
              <b>CH 07</b>
              <span>教练档案</span>
              {country ? <span>{zhCountryOrCode(country, LANG)}</span> : null}
            </p>
            <h1 className="b2-coach-h1" title={name}>
              {name}
            </h1>
            <p className="b2-coach-sub">
              {currentTeam ? (
                <>
                  <span className="b2-coach-sub-k">最近执教</span>
                  <img
                    src={teamLogo(currentTeam.id)}
                    alt=""
                    width={16}
                    height={16}
                    className="b2-coach-sub-logo"
                  />
                  {/* 命中区靠 fm-hit 补到 44；截断放内层，免得 overflow 裁掉伪元素 */}
                  <Link
                    href={`/teams/${currentTeam.id}/overview`}
                    className="fm-hit b2-coach-link"
                  >
                    {zhTeam(currentTeam.name, LANG)}
                  </Link>
                  <span className="b2-coach-sub-meta">{currentTeam.season} 赛季</span>
                </>
              ) : (
                <span className="b2-coach-sub-meta">暂无执教记录</span>
              )}
            </p>
          </div>

          <div className="b2-coach-kpis">
            {kpis.map((cell) => (
              <div key={cell.label} className="b2-coach-kpi">
                <small>{cell.label}</small>
                <strong className={cell.text ? "b2-coach-kpi-txt" : undefined} title={cell.value}>
                  {cell.value}
                </strong>
              </div>
            ))}
          </div>
        </header>

        <div className="b2-coach-grid">
          {/* 主列：赛季战绩表（行式表格 + 胜平负战绩条） */}
          <div className="b2-coach-col">
            <section className="b2-coach-panel" data-p8="coach-seasons">
              <div className="b2-coach-ph">
                <span className="b2-coach-src">SEA</span>
                <h2>赛季战绩</h2>
                <span className="b2-coach-ph-meta">{seasons.length} 季</span>
              </div>

              {tally.length > 0 ? (
                <div className="b2-coach-tally">
                  {/* 战绩条：纯装饰，数字在右侧 dl 里念出来 */}
                  <div className="b2-coach-tally-bar" aria-hidden>
                    {tally.map((t) => (
                      <i
                        key={t.key}
                        className={`is-${t.key}`}
                        style={{ flexGrow: t.value }}
                      />
                    ))}
                  </div>
                  <dl className="b2-coach-tally-n">
                    {tally.map((t) => (
                      <div key={t.key}>
                        <dt>{t.label}</dt>
                        <dd>{t.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : null}

              {seasons.length === 0 ? (
                <EmptyState compact title="暂无该教练的详细记录" />
              ) : (
                // 滚动容器可聚焦，键盘方向键可滚（与积分榜同一写法）；390 宽度下不触发横滑
                <div role="region" aria-label="执教赛季" tabIndex={0} className="b2-coach-scroll">
                  <table className="b2-coach-tbl">
                    <thead>
                      <tr>
                        <th scope="col">赛季</th>
                        <th scope="col">球队</th>
                        <th scope="col" className="b2-coach-hide-sm">
                          联赛
                        </th>
                        <th scope="col" className="is-num">
                          场次
                        </th>
                        <th scope="col" className="is-num">
                          胜
                        </th>
                        <th scope="col" className="is-num">
                          平
                        </th>
                        <th scope="col" className="is-num">
                          负
                        </th>
                        <th scope="col" className="is-num b2-coach-hide-sm">
                          场均积分
                        </th>
                        <th scope="col" className="is-num">
                          胜率
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {seasons.map((s, i) => {
                        const games =
                          s.win !== null && s.draw !== null && s.loss !== null
                            ? s.win + s.draw + s.loss
                            : null;
                        return (
                          <tr key={`${s.season}-${s.team_id}`} className={i === 0 ? "is-latest" : undefined}>
                            <td className="b2-coach-td-season">{s.season}</td>
                            <td className="b2-coach-td-team">
                              {/* 球队链接撑到行高（触屏 ≥44）；表格在横滑容器里，焦点环内描 */}
                              <Link
                                href={`/teams/${s.team_id}/overview`}
                                className="fm-focus-inset b2-coach-tlink"
                              >
                                <img src={teamLogo(s.team_id)} alt="" width={16} height={16} />
                                <span>{s.team_name ? zhTeam(s.team_name, LANG) : String(s.team_id)}</span>
                              </Link>
                            </td>
                            <td className="b2-coach-td-league b2-coach-hide-sm">
                              {s.league_name ? zhLeague(s.league_name, LANG) : dash}
                            </td>
                            <td className="is-num">{games === null ? dash : String(games)}</td>
                            <td className="is-num">{s.win ?? dash}</td>
                            <td className="is-num">{s.draw ?? dash}</td>
                            <td className="is-num">{s.loss ?? dash}</td>
                            <td className="is-num is-dim b2-coach-hide-sm">
                              {s.ppg === null ? dash : s.ppg.toFixed(2)}
                            </td>
                            <td className="is-num is-strong">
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

          {/* 侧轨：执教球队 + 档案 kv */}
          <aside className="b2-coach-col b2-coach-side">
            {/* 只有一支球队时不重复展示（页头里已经有） */}
            {teams.length > 1 ? (
              <section className="b2-coach-panel" data-p8="coach-teams">
                <div className="b2-coach-ph">
                  <span className="b2-coach-src">TMS</span>
                  <h2>执教球队</h2>
                  <span className="b2-coach-ph-meta">{teams.length} 支</span>
                </div>
                <ul className="b2-coach-list">
                  {teams.map((t) => (
                    <li key={t.team_id} className="b2-coach-trow">
                      <img
                        src={teamLogo(t.team_id)}
                        alt=""
                        width={20}
                        height={20}
                        className="b2-coach-tlogo"
                      />
                      {/* 链接撑满行高；文字截断放内层 */}
                      <Link
                        href={`/teams/${t.team_id}/overview`}
                        className="fm-focus-inset b2-coach-tname"
                      >
                        {t.team_name ? zhTeam(t.team_name, LANG) : String(t.team_id)}
                      </Link>
                      <span className="b2-coach-tmeta">
                        {t.first_season}–{t.last_season}
                        <i aria-hidden>·</i>
                        {t.seasons} 季
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {kvRows.length > 0 ? (
              <section className="b2-coach-panel">
                <div className="b2-coach-ph">
                  <span className="b2-coach-src">DAT</span>
                  <h2>档案</h2>
                </div>
                <dl className="b2-coach-kv">
                  {kvRows.map((r) => (
                    <div key={r.k} className="b2-coach-kv-row">
                      <dt>{r.k}</dt>
                      <dd>{r.v}</dd>
                    </div>
                  ))}
                </dl>
                <p className="b2-coach-note">数据源 · 本地镜像（教练履历由球队页回填）</p>
              </section>
            ) : null}
          </aside>
        </div>
      </div>
    </PageShell>
  );
}
