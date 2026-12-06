import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Notice, PageShell } from "@/components/extra/Shell";
import { RightRail } from "@/components/layout/b2/RightRail";
import { EmptyState } from "@/components/ui/States";
import { zhCountryOrCode } from "@/lib/zhCountries";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhReferee } from "@/lib/zhPlaces";
import {
  getReferee,
  listRefereeMatches,
  refereeStatsSummary,
  type VenueMatchRow,
} from "@/lib/venueDb";
import "../b-referee.css";

/**
 * 裁判独立页：`/referee/{id}`。
 *
 * 数据来自比赛详情的 `infoBox.Referee`（上游裁判 id 是稳定的数字主键），档案由
 * 比赛页与 `scripts/seed-venues.mjs` 写入本地库（见 lib/venueDb.ts）。
 * 「场均出牌」由 `stats_json` 里的 matches / yellowCards / redCards 现场换算，
 * 上游缺项时整格隐藏，不用 0 冒充。
 *
 * 视觉是 B「控制台」皮肤：外壳来自 `components/extra/Shell.tsx`（`PageShell`），
 * 本页专属样式在 `b-referee.css`（前缀 `b2-ref-`）；取数、跳转地址与 aria 不变。
 */

const FINISHED_STATUS = new Set(["FT", "AET", "PEN"]);

function isFinished(row: VenueMatchRow): boolean {
  return FINISHED_STATUS.has((row.status ?? "").toUpperCase());
}

/** 固定 +8（北京时间）格式化，服务端渲染结果稳定。 */
function kickoffText(iso: string | null): string {
  if (!iso) return "时间待定";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso.slice(0, 10);
  const d = new Date(ms + 8 * 3600_000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${hh}:${mm}`;
}

function teamName(zhName: string | null, name: string | null): string {
  return zhTeam(zhName ?? name ?? undefined) || name || "待定";
}

function scoreText(row: VenueMatchRow): string {
  // 未完赛的行（status=NS）在库里比分是 0-0 占位，显示成 0 - 0 会误导，
  // 机读框里统一写 vs；已完赛但没有比分的行才退成破折号。
  if (!isFinished(row)) return "vs";
  if (typeof row.home_score === "number" && typeof row.away_score === "number") {
    return `${row.home_score} - ${row.away_score}`;
  }
  return "—";
}

/** 比赛行：左侧等宽「时间 / 联赛」竖排，右侧主-比分-客，比分做成机读框。 */
function MatchRow({ row }: { row: VenueMatchRow }) {
  const home = teamName(row.home_zh_name, row.home_name);
  const away = teamName(row.away_zh_name, row.away_name);
  const league = row.league_name
    ? zhLeague(row.league_name, "zh", row.league_ccode ?? undefined)
    : "";
  const finished = isFinished(row);

  return (
    <Link href={`/match/${row.id}`} className="b2-ref-match">
      <span className="b2-ref-when">
        <b>{kickoffText(row.utc_time)}</b>
        {league ? <small>{league}</small> : null}
      </span>
      <span className="b2-ref-line">
        <span className="b2-ref-side is-home">{home}</span>
        <span className={`b2-ref-score${finished ? " is-final" : ""}`}>{scoreText(row)}</span>
        <span className="b2-ref-side is-away">{away}</span>
      </span>
    </Link>
  );
}

function EmptyRow({ text }: { text: string }) {
  return <EmptyState compact title={text} />;
}

function perMatchText(value: number | null): string {
  return value === null ? "" : value.toFixed(2);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const refereeId = Number(id);
  const referee =
    Number.isInteger(refereeId) && refereeId > 0 ? getReferee(refereeId) : null;
  if (!referee) return { title: "裁判" };

  const name = zhReferee(referee.name);
  return {
    title: `${name} — 裁判执法记录与场均出牌`,
    description: `${name}的联赛执法场次、场均黄/红牌等数据，来自 FotMob 比赛详情。`,
  };
}

export default async function RefereePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const refereeId = Number(id);
  if (!Number.isInteger(refereeId) || refereeId <= 0) notFound();

  const referee = getReferee(refereeId);
  if (!referee) notFound();

  const all = listRefereeMatches(refereeId, 200);
  const finished = all.filter(isFinished).slice(0, 12);
  const upcoming = all
    .filter((row) => !isFinished(row))
    .sort((a, b) => (a.utc_time ?? "").localeCompare(b.utc_time ?? ""))
    .slice(0, 8);

  const stats = refereeStatsSummary(referee);
  const name = zhReferee(referee.name) || referee.name;
  const country = referee.country
    ? zhCountryOrCode(referee.country)
    : zhCountryOrCode(referee.country_code ?? undefined);
  const leagueHref =
    referee.league_name && referee.league_id !== null && referee.league_id > 0
      ? `/leagues/${referee.league_id}`
      : null;

  // KPI 计数行：只放上游真的给了的指标（缺项整格不出现，不用 0 冒充）
  const kpis: { label: string; value: string }[] = [];
  if (stats.matches !== null) {
    kpis.push({ label: "执法场次", value: `${stats.matches.toLocaleString("en-US")} 场` });
  }
  if (stats.cardsPerMatch !== null) {
    kpis.push({ label: "场均出牌", value: `${perMatchText(stats.cardsPerMatch)} 张` });
  }
  if (stats.yellowPerMatch !== null) {
    kpis.push({ label: "场均黄牌", value: `${perMatchText(stats.yellowPerMatch)} 张` });
  }
  if (stats.redPerMatch !== null) {
    kpis.push({ label: "场均红牌", value: `${perMatchText(stats.redPerMatch)} 张` });
  }

  // 侧轨「档案」：国家 / 常驻联赛（可跳转）/ 镜像收录场次
  const kvRows: { k: string; v: string; href?: string }[] = [];
  if (country) kvRows.push({ k: "国家 / 地区", v: country });
  if (referee.league_name) {
    kvRows.push({
      k: "常驻联赛",
      v: zhLeague(referee.league_name),
      href: leagueHref ?? undefined,
    });
  }
  kvRows.push({ k: "收录场次", v: `${all.length} 场` });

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
      <div className="b2-ref">
        {/* 频道头：方块「裁判」+ kicker + 姓名 + 常驻联赛 + KPI 计数行 */}
        <header className="b2-ref-chan">
          <div aria-hidden className="b2-ref-id">
            裁判
          </div>

          <div className="b2-ref-chan-main">
            <p className="b2-ref-kick">
              <b>CH 08</b>
              <span>裁判档案</span>
              {country ? <span>{country}</span> : null}
            </p>
            <h1 className="b2-ref-h1" title={name}>
              {name}
            </h1>
            <p className="b2-ref-sub">
              {referee.league_name ? (
                <>
                  <span className="b2-ref-sub-k">常驻联赛</span>
                  {leagueHref ? (
                    /* 命中区靠 fm-hit 补到 44；文字本身不长，直接 inline-block */
                    <Link href={leagueHref} className="fm-hit b2-ref-link">
                      {zhLeague(referee.league_name)}
                    </Link>
                  ) : (
                    <span className="b2-ref-sub-v">{zhLeague(referee.league_name)}</span>
                  )}
                </>
              ) : (
                <span className="b2-ref-sub-meta">上游未给出常驻联赛</span>
              )}
            </p>
          </div>

          {kpis.length > 0 ? (
            <div className="b2-ref-kpis">
              {kpis.map((cell) => (
                <div key={cell.label} className="b2-ref-kpi">
                  <small>{cell.label}</small>
                  <strong>{cell.value}</strong>
                </div>
              ))}
            </div>
          ) : null}
        </header>

        {kpis.length === 0 ? (
          <Notice title="档案信息有限">
            {referee.league_name
              ? "上游还没有给出这位裁判的出牌统计；比赛详情里出现更多数据后会自动补全。"
              : "上游没有给出这位裁判的联赛与出牌统计；比赛详情里出现更多数据后会自动补全。"}
          </Notice>
        ) : null}

        <div className="b2-ref-grid">
          <div className="b2-ref-col">
            <section className="b2-ref-panel">
              <div className="b2-ref-ph">
                <span className="b2-ref-src">RES</span>
                <h2>最近执法</h2>
                <span className="b2-ref-ph-meta">{finished.length} 场</span>
              </div>
              {finished.length > 0 ? (
                <div className="b2-ref-list">
                  {finished.map((row) => (
                    <MatchRow key={row.id} row={row} />
                  ))}
                </div>
              ) : (
                <EmptyRow text="本地镜像里还没有这位裁判执法的已完赛比赛。" />
              )}
            </section>

            <section className="b2-ref-panel">
              <div className="b2-ref-ph">
                <span className="b2-ref-src">NEXT</span>
                <h2>未开始</h2>
                <span className="b2-ref-ph-meta">{upcoming.length} 场</span>
              </div>
              {upcoming.length > 0 ? (
                <div className="b2-ref-list">
                  {upcoming.map((row) => (
                    <MatchRow key={row.id} row={row} />
                  ))}
                </div>
              ) : (
                <EmptyRow text="暂无已排期的执法任务。" />
              )}
            </section>
          </div>

          <aside className="b2-ref-col">
            <section className="b2-ref-panel">
              <div className="b2-ref-ph">
                <span className="b2-ref-src">DAT</span>
                <h2>档案</h2>
              </div>
              <dl className="b2-ref-kv">
                {kvRows.map((r) => (
                  <div key={r.k} className="b2-ref-kv-row">
                    <dt>{r.k}</dt>
                    <dd>
                      {r.href ? (
                        <Link href={r.href} className="fm-hit b2-ref-link">
                          {r.v}
                        </Link>
                      ) : (
                        r.v
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="b2-ref-note">数据源 · 比赛详情 infoBox（本地镜像）</p>
            </section>
          </aside>
        </div>
      </div>
    </PageShell>
  );
}
