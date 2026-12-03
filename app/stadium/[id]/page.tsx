import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Notice,
  PageHead,
  PageShell,
  SectionLabel,
} from "@/components/extra/Shell";
import { zhCountryOrCode } from "@/lib/zhCountries";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhCity, zhStadium } from "@/lib/zhPlaces";
import {
  getVenue,
  listVenueMatches,
  listVenueTeams,
  type VenueMatchRow,
} from "@/lib/venueDb";

/**
 * 球场独立页：`/stadium/{id}`。
 *
 * 上游没有球场接口，档案来自各场比赛详情的 `infoBox.Stadium`（见 lib/venueDb.ts），
 * 由比赛页与 `scripts/seed-venues.mjs` 回填。比赛列表严格按 `status` 分「已完赛 /
 * 未开始」，不在渲染期用 `Date.now()` 判断时间，避免 react-hooks/purity 与 SSG 抖动。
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
  if (typeof row.home_score === "number" && typeof row.away_score === "number") {
    return `${row.home_score} - ${row.away_score}`;
  }
  return isFinished(row) ? "—" : "vs";
}

function MatchRow({ row }: { row: VenueMatchRow }) {
  const home = teamName(row.home_zh_name, row.home_name);
  const away = teamName(row.away_zh_name, row.away_name);
  const league = row.league_name
    ? zhLeague(row.league_name, "zh", row.league_ccode ?? undefined)
    : "";

  return (
    <Link
      href={`/match/${row.id}`}
      className="block px-4 py-[7px] transition-colors hover:bg-[var(--fm-hover)] hv"
    >
      <div
        className="flex items-center gap-2 fs-14 tabular-nums"
        style={{ color: "var(--fm-ink-4)" }}
      >
        <span className="w-[86px] shrink-0 font-semibold">{kickoffText(row.utc_time)}</span>
        <span className="truncate">{league || "—"}</span>
      </div>
      <div className="mt-0.5 flex items-center gap-2">
        <span
          className="min-w-0 flex-1 truncate fs-14 font-semibold"
          style={{ color: "var(--fm-ink-2)" }}
        >
          {home}
        </span>
        <span
          className="shrink-0 fs-14 font-semibold tabular-nums"
          style={{
            color: isFinished(row) ? "var(--fm-ink)" : "var(--fm-ink-4)",
            fontSize: isFinished(row) ? undefined : "var(--fs-12)",
          }}
        >
          {scoreText(row)}
        </span>
        <span
          className="min-w-0 flex-1 truncate text-right fs-14 font-semibold"
          style={{ color: "var(--fm-ink-2)" }}
        >
          {away}
        </span>
      </div>
    </Link>
  );
}

function EmptyRow({ text }: { text: string }) {
  return (
    <p className="px-4 py-3 fs-14" style={{ color: "var(--fm-ink-4)" }}>
      {text}
    </p>
  );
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

  const infoCells: { label: string; value: string }[] = [];
  if (typeof venue.capacity === "number" && venue.capacity > 0) {
    infoCells.push({ label: "容量", value: `${venue.capacity.toLocaleString("en-US")} 人` });
  }
  const surface = venue.surface ? SURFACE_ZH[venue.surface.toLowerCase()] ?? "—" : "";
  if (surface) infoCells.push({ label: "草皮", value: surface });
  if (city) infoCells.push({ label: "城市", value: city });
  if (country) infoCells.push({ label: "国家 / 地区", value: country });

  return (
    <PageShell wide>
      <PageHead
        title={name}
        sub={[city, country].filter(Boolean).join(" · ") || "球场档案"}
        aside={
          typeof venue.capacity === "number" && venue.capacity > 0 ? (
            <span
              className="fs-14 font-semibold tabular-nums"
              style={{ color: "var(--fm-ink-4)" }}
            >
              {venue.capacity.toLocaleString("en-US")} 人
            </span>
          ) : undefined
        }
      />

      {infoCells.length > 0 ? (
        <div className="grid grid-cols-2 gap-1.5 px-4 pb-3 sm:grid-cols-4">
          {infoCells.map((cell) => (
            <div
              key={cell.label}
              className="min-w-0 rounded-[8px] px-3 py-2"
              style={{ background: "var(--fm-hover)" }}
            >
              <div
                className="fs-14 font-semibold uppercase tracking-wide"
                style={{ color: "var(--fm-ink-4)" }}
              >
                {cell.label}
              </div>
              <div
                className="mt-0.5 fs-14 font-semibold leading-snug"
                style={{ color: "var(--fm-ink-2)" }}
              >
                {cell.value}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Notice title="档案信息有限">
          上游这份球场档案没有容量、草皮等信息；比赛详情里出现更多数据后会自动补全。
        </Notice>
      )}

      {teams.length > 0 ? (
        <>
          <SectionLabel>常驻主队</SectionLabel>
          <div>
            {teams.map((team) => (
              <Link
                key={team.id}
                href={`/teams/${team.id}`}
                className="flex items-center justify-between gap-2 px-4 py-[7px] transition-colors hover:bg-[var(--fm-hover)] hv"
              >
                <span
                  className="min-w-0 truncate fs-14 font-semibold"
                  style={{ color: "var(--fm-ink-2)" }}
                >
                  {zhTeam(team.zh_name ?? team.name) || team.name}
                </span>
                <span
                  className="shrink-0 fs-14 font-semibold tabular-nums"
                  style={{ color: "var(--fm-ink-4)" }}
                >
                  {team.games} 场
                </span>
              </Link>
            ))}
          </div>
        </>
      ) : null}

      <SectionLabel>已完赛</SectionLabel>
      <div>
        {finished.length > 0 ? (
          finished.map((row) => <MatchRow key={row.id} row={row} />)
        ) : (
          <EmptyRow text="本地镜像里还没有在这座球场结束的比赛。" />
        )}
      </div>

      <SectionLabel>未开始</SectionLabel>
      <div>
        {upcoming.length > 0 ? (
          upcoming.map((row) => <MatchRow key={row.id} row={row} />)
        ) : (
          <EmptyRow text="暂无已排期的比赛。" />
        )}
      </div>

    </PageShell>
  );
}
