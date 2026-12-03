import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Notice,
  PageShell,
  SectionLabel,
} from "@/components/extra/Shell";
import { zhCountryOrCode } from "@/lib/zhCountries";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhReferee } from "@/lib/zhPlaces";
import {
  getReferee,
  listRefereeMatches,
  refereeStatsSummary,
  type VenueMatchRow,
} from "@/lib/venueDb";

/**
 * 裁判独立页：`/referee/{id}`。
 *
 * 数据来自比赛详情的 `infoBox.Referee`（上游裁判 id 是稳定的数字主键），档案由
 * 比赛页与 `scripts/seed-venues.mjs` 写入本地库（见 lib/venueDb.ts）。
 * 「场均出牌」由 `stats_json` 里的 matches / yellowCards / redCards 现场换算，
 * 上游缺项时整格隐藏，不用 0 冒充。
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
          style={{ color: isFinished(row) ? "var(--fm-ink)" : "var(--fm-ink-4)" }}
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

  const infoCells: { label: string; value: string; href?: string }[] = [];
  if (country) infoCells.push({ label: "国家 / 地区", value: country });
  if (referee.league_name) {
    infoCells.push({
      label: "常驻联赛",
      value: zhLeague(referee.league_name),
      href:
        referee.league_id !== null && referee.league_id > 0
          ? `/leagues/${referee.league_id}`
          : undefined,
    });
  }
  if (stats.matches !== null) {
    infoCells.push({ label: "执法场次", value: `${stats.matches.toLocaleString("en-US")} 场` });
  }
  if (stats.cardsPerMatch !== null) {
    infoCells.push({ label: "场均出牌", value: `${perMatchText(stats.cardsPerMatch)} 张` });
  }
  if (stats.yellowPerMatch !== null) {
    infoCells.push({ label: "场均黄牌", value: `${perMatchText(stats.yellowPerMatch)} 张` });
  }
  if (stats.redPerMatch !== null) {
    infoCells.push({ label: "场均红牌", value: `${perMatchText(stats.redPerMatch)} 张` });
  }

  return (
    <PageShell wide>
      <div className="flex items-center gap-3 px-4 py-3.5">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full fs-14 font-semibold"
          style={{ background: "var(--fm-hover)", color: "var(--fm-ink-3)" }}
          aria-hidden
        >
          裁判
        </span>
        <div className="min-w-0">
          <h1 className="truncate fs-20 font-semibold leading-tight">{name}</h1>
          <p className="mt-1 fs-14" style={{ color: "var(--fm-ink-4)" }}>
            {[country, referee.league_name ? zhLeague(referee.league_name) : ""]
              .filter(Boolean)
              .join(" · ") || "裁判档案"}
          </p>
        </div>
      </div>

      {infoCells.length > 0 ? (
        <div className="grid grid-cols-2 gap-1.5 px-4 pb-3 sm:grid-cols-3">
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
                {cell.href ? (
                  <Link href={cell.href} className="hover:underline">
                    {cell.value}
                  </Link>
                ) : (
                  cell.value
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Notice title="档案信息有限">
          上游没有给出这位裁判的联赛与出牌统计；比赛详情里出现更多数据后会自动补全。
        </Notice>
      )}

      <SectionLabel>最近执法</SectionLabel>
      <div>
        {finished.length > 0 ? (
          finished.map((row) => <MatchRow key={row.id} row={row} />)
        ) : (
          <EmptyRow text="本地镜像里还没有这位裁判执法的已完赛比赛。" />
        )}
      </div>

      <SectionLabel>未开始</SectionLabel>
      <div>
        {upcoming.length > 0 ? (
          upcoming.map((row) => <MatchRow key={row.id} row={row} />)
        ) : (
          <EmptyRow text="暂无已排期的执法任务。" />
        )}
      </div>

    </PageShell>
  );
}
