import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Notice, PageShell } from "@/components/extra/Shell";
import { RightRail } from "@/components/layout/b2/RightRail";
import { EmptyState } from "@/components/ui/States";
import { zhCountryOrCode } from "@/lib/zhCountries";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhCity, zhStadium } from "@/lib/zhPlaces";
import {
  getVenue,
  listVenueMatches,
  listVenueTeams,
  type VenueMatchRow,
} from "@/lib/venueDb";
import "../b-stadium.css";

/**
 * 球场独立页：`/stadium/{id}`。
 *
 * 上游没有球场接口，档案来自各场比赛详情的 `infoBox.Stadium`（见 lib/venueDb.ts），
 * 由比赛页与 `scripts/seed-venues.mjs` 回填。比赛列表严格按 `status` 分「已完赛 /
 * 未开始」，不在渲染期用 `Date.now()` 判断时间，避免 react-hooks/purity 与 SSG 抖动。
 *
 * 视觉是 B「控制台」皮肤：外壳来自 `components/extra/Shell.tsx`（`PageShell`），
 * 页头沿用 b-console.css 的 `.b2-ph` 结构并补一条 KPI 计数行；本页专属样式在
 * `b-stadium.css`（前缀 `b2-std-`）。取数、跳转地址与 aria 不变。
 */

const SURFACE_ZH: Record<string, string> = {
  grass: "天然草",
  artificial: "人造草",
  hybrid: "混合草",
  turf: "人造草",
};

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
    <Link href={`/match/${row.id}`} className="b2-std-match">
      <span className="b2-std-when">
        <b>{kickoffText(row.utc_time)}</b>
        {league ? <small>{league}</small> : null}
      </span>
      <span className="b2-std-line">
        <span className="b2-std-side is-home">{home}</span>
        <span className={`b2-std-score${finished ? " is-final" : ""}`}>{scoreText(row)}</span>
        <span className="b2-std-side is-away">{away}</span>
      </span>
    </Link>
  );
}

function EmptyRow({ text }: { text: string }) {
  return <EmptyState compact title={text} />;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const venueId = Number(id);
  const venue =
    Number.isInteger(venueId) && venueId > 0 ? getVenue(venueId) : null;
  if (!venue) return { title: "球场" };

  const name = zhStadium(venue.name);
  const city = venue.city ? zhCity(venue.city) : "";
  return {
    title: `${name} — 球场信息、容量与比赛记录`,
    description: `${name}${city ? `（${city}）` : ""}的容量、草皮与近期比赛记录，数据来自 FotMob 比赛详情。`,
  };
}

export default async function StadiumPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const venueId = Number(id);
  if (!Number.isInteger(venueId) || venueId <= 0) notFound();

  const venue = getVenue(venueId);
  if (!venue) notFound();

  const all = listVenueMatches(venueId, 200);
  const finished = all.filter(isFinished).slice(0, 12);
  const upcoming = all
    .filter((row) => !isFinished(row))
    .sort((a, b) => (a.utc_time ?? "").localeCompare(b.utc_time ?? ""))
    .slice(0, 8);
  const teams = listVenueTeams(venueId, 6);

  const name = zhStadium(venue.name) || venue.name;
  const city = venue.city ? zhCity(venue.city) : "";
  const country = venue.country ? zhCountryOrCode(venue.country) : "";
  const surface = venue.surface
    ? SURFACE_ZH[venue.surface.toLowerCase()] ?? ""
    : "";
  const capacityText =
    typeof venue.capacity === "number" && venue.capacity > 0
      ? `${venue.capacity.toLocaleString("en-US")} 人`
      : "";
  const mainTeam = teams.length > 0 ? zhTeam(teams[0].zh_name ?? teams[0].name) || teams[0].name : "";

  // KPI 计数行：容量 / 主队 / 城市 / 草皮（缺项的格子不出现，不用 0 冒充）
  const kpis: { label: string; value: string; text?: boolean }[] = [];
  if (capacityText) kpis.push({ label: "容量", value: capacityText });
  if (mainTeam) kpis.push({ label: "主队", value: mainTeam, text: true });
  if (city) kpis.push({ label: "城市", value: city, text: true });
  if (surface) kpis.push({ label: "草皮", value: surface, text: true });

  // 侧轨 kv：不和 KPI 条重复，只补「位置」与「收录」
  const kvRows: { k: string; v: string }[] = [];
  if (country) kvRows.push({ k: "国家 / 地区", v: country });
  if (venue.lat !== null && venue.long !== null) {
    kvRows.push({ k: "坐标", v: `${venue.lat.toFixed(4)}, ${venue.long.toFixed(4)}` });
  }
  kvRows.push({ k: "收录比赛", v: `${all.length} 场` });
  if (teams.length > 0) kvRows.push({ k: "常驻主队", v: `${teams.length} 支` });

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
      <div className="b2-std">
        {/* 文档式页头：kicker + 球场名 + 城市/国家 + KPI 计数行 */}
        <header className="b2-ph">
          <div className="b2-ph-main">
            <div className="b2-ph-kicker">
              <b>CH 08</b>
              <span aria-hidden>·</span>
              <i>球场档案</i>
            </div>
            <h1>{name}</h1>
            <p className="b2-ph-sub">
              {[city, country].filter(Boolean).join(" · ") || "球场档案"}
            </p>
          </div>

          {kpis.length > 0 ? (
            <div className="b2-std-kpis">
              {kpis.map((cell) => (
                <div key={cell.label} className="b2-std-kpi">
                  <small>{cell.label}</small>
                  <strong className={cell.text ? "b2-std-kpi-txt" : undefined} title={cell.value}>
                    {cell.value}
                  </strong>
                </div>
              ))}
            </div>
          ) : null}
        </header>

        {kpis.length === 0 ? (
          <Notice title="档案信息有限">
            上游这份球场档案没有容量、草皮等信息；比赛详情里出现更多数据后会自动补全。
          </Notice>
        ) : null}

        <div className="b2-std-grid">
          <div className="b2-std-col">
            <section className="b2-std-panel">
              <div className="b2-std-ph">
                <span className="b2-std-src">RES</span>
                <h2>已完赛</h2>
                <span className="b2-std-ph-meta">{finished.length} 场</span>
              </div>
              {finished.length > 0 ? (
                <div className="b2-std-list">
                  {finished.map((row) => (
                    <MatchRow key={row.id} row={row} />
                  ))}
                </div>
              ) : (
                <EmptyRow text="本地镜像里还没有在这座球场结束的比赛。" />
              )}
            </section>

            <section className="b2-std-panel">
              <div className="b2-std-ph">
                <span className="b2-std-src">NEXT</span>
                <h2>未开始</h2>
                <span className="b2-std-ph-meta">{upcoming.length} 场</span>
              </div>
              {upcoming.length > 0 ? (
                <div className="b2-std-list">
                  {upcoming.map((row) => (
                    <MatchRow key={row.id} row={row} />
                  ))}
                </div>
              ) : (
                <EmptyRow text="暂无已排期的比赛。" />
              )}
            </section>
          </div>

          <aside className="b2-std-col">
            {teams.length > 0 ? (
              <section className="b2-std-panel">
                <div className="b2-std-ph">
                  <span className="b2-std-src">TMS</span>
                  <h2>常驻主队</h2>
                  <span className="b2-std-ph-meta">{teams.length} 支</span>
                </div>
                <div className="b2-std-teams">
                  {teams.map((team) => (
                    <Link
                      key={team.id}
                      href={`/teams/${team.id}`}
                      className="fm-focus-inset b2-std-team"
                    >
                      <span className="b2-std-team-n">
                        {zhTeam(team.zh_name ?? team.name) || team.name}
                      </span>
                      <span className="b2-std-team-g">{team.games} 场</span>
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}

            {kvRows.length > 0 ? (
              <section className="b2-std-panel">
                <div className="b2-std-ph">
                  <span className="b2-std-src">DAT</span>
                  <h2>档案</h2>
                </div>
                {venue.lat !== null && venue.long !== null ? (
                  // 位置示意：纯装饰的等距网格 + 中心点，真实坐标在下方 kv 里
                  <div className="b2-std-geo" aria-hidden>
                    <i />
                  </div>
                ) : null}
                <dl className="b2-std-kv">
                  {kvRows.map((r) => (
                    <div key={r.k} className="b2-std-kv-row">
                      <dt>{r.k}</dt>
                      <dd>{r.v}</dd>
                    </div>
                  ))}
                </dl>
                <p className="b2-std-note">数据源 · 比赛详情 infoBox（本地镜像）</p>
              </section>
            ) : null}
          </aside>
        </div>
      </div>
    </PageShell>
  );
}
