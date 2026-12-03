import Link from "next/link";
import { PlayerAvatar } from "@/components/team/PlayerAvatar";
import { Notice } from "@/components/extra/Shell";
import { teamLogo } from "@/lib/fotmob";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhPlayer } from "@/lib/zhPlayers";
import { groupLabel, posZh, statLabel, statValueText } from "./labels";
import type { PlayerDataExt, StatGroup, StatItem } from "./types";
import { formatStat } from "@/lib/statFormat";

/* ------------------------------- 文案 / 口径 ------------------------------ */

/**
 * 上游 `localizedTitleId` 一直没有中文映射的条目（实测 59 个条目里只剩这一个，
 * labels.ts 的 STAT_ZH 里没有它）。缺映射时 statLabel 会回退英文 title，
 * 所以对比页在这里补一条中文，保证 SSR 输出里没有英文指标名。
 */
const STAT_ZH_EXTRA: Record<string, string> = {
  penalty_won_title: "获得点球",
};

/**
 * 「越低越好」的指标：黄红牌、犯规、被断球、门将失球 / 失误等。
 * 其余指标按「数值更高为更优」处理。两边都是数字且不等时才高亮。
 */
const LOWER_IS_BETTER = new Set<string>([
  "yellow_cards",
  "red_cards",
  "fouls",
  "dispossessed",
  "dribbled_past",
  "error_led_to_goal",
  "goals_conceded",
  "penalty_goals_conceded",
  "goals_conceded_while_on_pitch",
  "expected_goals_against_while_on_pitch",
]);

/** 分组展示顺序：两名球员顺序互换时表格分组不跳动 */
const GROUP_ORDER = [
  "shooting",
  "passing",
  "possession",
  "defending",
  "discipline",
  "goalkeeping",
  "distribution",
  "physical_metrics",
] as const;

const labelOf = (item: StatItem): string =>
  STAT_ZH_EXTRA[item.localizedTitleId ?? ""] ?? statLabel(item);

/* -------------------------------- 小工具 -------------------------------- */

function ageText(p: PlayerDataExt): string {
  for (const item of p.playerInformation ?? []) {
    if (item.title !== "Age") continue;
    const fallback = item.value?.fallback;
    let raw = "";
    if (typeof fallback === "string" || typeof fallback === "number") {
      raw = String(fallback);
    } else if (typeof item.value?.numberValue === "number") {
      raw = String(item.value.numberValue);
    }
    if (raw) return `${raw} 岁`;
  }
  return "";
}

function leagueSeasonText(p: PlayerDataExt): string {
  const season = p.mainLeague?.season ?? "";
  const league = zhLeague(p.mainLeague?.leagueName ?? "");
  return [season, league].filter(Boolean).join(" · ");
}

function statNumber(item?: StatItem): number | null {
  if (!item) return null;
  const raw = item.statValue;
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(String(raw).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** 对比表里的数值展示：百分比 / 小数 / 米 → 公里 / 时速 */
function valueText(item?: StatItem): string {
  if (!item) return "—";
  return formatStat(item, "total");
}

/* -------------------------------- 对齐逻辑 ------------------------------- */

interface CompareRow {
  key: string;
  title: string;
  a?: StatItem;
  b?: StatItem;
}

interface CompareGroup {
  key: string;
  title: string;
  rows: CompareRow[];
}

function statGroups(p: PlayerDataExt): StatGroup[] {
  return (p.firstSeasonStats?.statsSection?.items ?? []).filter(
    (g) => (g.items?.length ?? 0) > 0,
  );
}

/**
 * 以「分组 localizedTitleId → 条目 localizedTitleId」为键求并集：
 * 先按 A 的顺序铺分组 / 条目，B 独有的追加在后面；缺 id 时依次回退 title、序号。
 */
function alignGroups(left: StatGroup[], right: StatGroup[]): CompareGroup[] {
  const out: CompareGroup[] = [];
  const groupIndex = new Map<string, CompareGroup>();

  const ensureGroup = (g: StatGroup): CompareGroup => {
    const key = g.localizedTitleId ?? g.title ?? `group-${out.length}`;
    let hit = groupIndex.get(key);
    if (!hit) {
      hit = { key, title: groupLabel(g), rows: [] };
      groupIndex.set(key, hit);
      out.push(hit);
    }
    return hit;
  };

  const merge = (groups: StatGroup[], side: "a" | "b") => {
    for (const g of groups) {
      const target = ensureGroup(g);
      const rowIndex = new Map(target.rows.map((r) => [r.key, r] as const));
      for (const item of g.items ?? []) {
        const key = item.localizedTitleId ?? item.title ?? `stat-${target.rows.length}`;
        let row = rowIndex.get(key);
        if (!row) {
          row = { key, title: labelOf(item) };
          rowIndex.set(key, row);
          target.rows.push(row);
        }
        if (side === "a") row.a = item;
        else row.b = item;
      }
    }
  };

  merge(left, "a");
  merge(right, "b");

  const rank = (key: string) => {
    const i = (GROUP_ORDER as readonly string[]).indexOf(key);
    return i < 0 ? GROUP_ORDER.length : i;
  };
  return out.sort((x, y) => rank(x.key) - rank(y.key));
}

/** 返回该项更优的一侧；只有一侧有数据时，有数据的一侧即视为更优（另一方显示「—」）。 */
function betterSide(row: CompareRow): "a" | "b" | null {
  const a = statNumber(row.a);
  const b = statNumber(row.b);
  if (a === null && b === null) return null;
  if (a === null) return "b";
  if (b === null) return "a";
  if (a === b) return null;
  const lowerBetter = LOWER_IS_BETTER.has(
    row.a?.localizedTitleId ?? row.b?.localizedTitleId ?? row.key,
  );
  return (a > b) !== lowerBetter ? "a" : "b";
}

/* -------------------------------- 球员卡 -------------------------------- */

function PlayerCard({ p }: { p: PlayerDataExt }) {
  const name = zhPlayer(p.name);
  const teamId = p.primaryTeam?.teamId;
  const teamName = zhTeam(p.primaryTeam?.teamName);
  const position = posZh(p.positionDescription?.primaryPosition?.label);
  const age = ageText(p);
  const season = leagueSeasonText(p);

  return (
    <div
      className="flex min-w-0 items-center gap-2 rounded-[10px] border px-2.5 py-2.5"
      style={{ borderColor: "var(--fm-line)", background: "var(--fm-surface-2)" }}
      data-p8="compare-player-card"
    >
      <PlayerAvatar id={p.id} name={name} size={42} />
      <div className="min-w-0 flex-1">
        <Link
          href={`/players/${p.id}`}
          className="block truncate fs-14 font-semibold leading-tight"
          style={{ color: "var(--fm-ink)" }}
        >
          {name}
        </Link>
        <div
          className="mt-1 flex min-w-0 items-center gap-1 fs-14"
          style={{ color: "var(--fm-ink-3)" }}
        >
          {teamId ? (
            <img
              src={teamLogo(teamId)}
              alt=""
              width={13}
              height={13}
              className="h-[13px] w-[13px] shrink-0 object-contain"
            />
          ) : null}
          <span className="truncate">{teamName || "—"}</span>
        </div>
        <p
          className="mt-0.5 truncate fs-14 leading-snug"
          style={{ color: "var(--fm-ink-4)" }}
        >
          {[position, age].filter(Boolean).join(" · ") || "—"}
        </p>
        {season ? (
          <p
            className="truncate fs-14 leading-snug"
            style={{ color: "var(--fm-ink-4)" }}
          >
            {season}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/* -------------------------------- 对比表 -------------------------------- */

function CompareTable({ groups, left, right }: {
  groups: CompareGroup[];
  left: PlayerDataExt;
  right: PlayerDataExt;
}) {
  const leftName = zhPlayer(left.name);
  const rightName = zhPlayer(right.name);
  const leftSeason = left.mainLeague?.season ?? "";
  const rightSeason = right.mainLeague?.season ?? "";

  return (
    <div data-p8="compare-table">
      {/* 列头：再写一次名字，长表格滚动到下面也能分清左右 */}
      <div
        className="mt-2 grid grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)] items-center gap-2 border-y px-3 py-2"
        style={{ borderColor: "var(--fm-line)", background: "var(--fm-surface-2)" }}
      >
        <span className="truncate text-right fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
          {leftName}
        </span>
        <span
          className="text-center fs-14 font-semibold uppercase tracking-wide"
          style={{ color: "var(--fm-ink-4)" }}
        >
          对比
        </span>
        <span className="truncate fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
          {rightName}
        </span>
      </div>

      {leftSeason && rightSeason && leftSeason !== rightSeason ? (
        <p className="px-3 pt-1.5 fs-14" style={{ color: "var(--fm-ink-4)" }}>
          两人统计赛季不同（{leftSeason} / {rightSeason}），数值仅供参照。
        </p>
      ) : null}

      {groups.map((g) => (
        <section key={g.key} data-p8="compare-group">
          <div className="flex items-center gap-2 px-3 pb-1 pt-3">
            <span
              className="shrink-0 fs-14 font-semibold uppercase tracking-wide"
              style={{ color: "var(--fm-ink-4)" }}
            >
              {g.title}
            </span>
            <span className="h-px flex-1" style={{ background: "var(--fm-line-soft)" }} />
          </div>
          {g.rows.map((row) => {
            const better = betterSide(row);
            const a = valueText(row.a);
            const b = valueText(row.b);
            const na = statNumber(row.a);
            const nb = statNumber(row.b);
            // 中间的双色对比条：蓝 = 左侧占比，酒红 = 右侧；只有两侧都有数字才画。
            const barA =
              na !== null && nb !== null && na + nb > 0
                ? Math.min(0.94, Math.max(0.06, na / (na + nb)))
                : null;
            return (
              <div
                key={row.key}
                className="hv-line relative mx-1.5 my-0.5 rounded-[5px] border-b px-1.5 py-[5px] last:border-b-0"
                style={{ borderColor: "var(--fm-line-soft)" }}
                data-p8="compare-row"
              >
                <span
                  data-zoom-inner
                  className="grid grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)] items-center gap-2"
                >
                  <span
                    className="min-w-0 truncate text-right fs-14 font-semibold tabular-nums"
                    style={{
                      color:
                        better === "a"
                          ? "var(--blue)"
                          : a === "—"
                            ? "var(--fm-ink-4)"
                            : "var(--fm-ink)",
                    }}
                  >
                    {a}
                  </span>
                  <span className="min-w-0">
                    <span
                      className="block truncate text-center fs-14 font-semibold"
                      style={{ color: "var(--fm-ink-3)" }}
                    >
                      {row.title}
                    </span>
                    {barA !== null && (
                      <span
                        className="mt-1 flex h-[4px] w-full overflow-hidden rounded-full"
                        style={{ background: "var(--fm-line-soft)" }}
                        data-p8="compare-bar"
                      >
                        <span
                          className="h-full"
                          style={{ width: `${barA * 100}%`, background: "var(--blue)" }}
                        />
                        <span
                          className="h-full flex-1"
                          style={{ background: "var(--garnet)" }}
                        />
                      </span>
                    )}
                  </span>
                  <span
                    className="min-w-0 truncate text-left fs-14 font-semibold tabular-nums"
                    style={{
                      color:
                        better === "b"
                          ? "var(--garnet)"
                          : b === "—"
                            ? "var(--fm-ink-4)"
                            : "var(--fm-ink)",
                    }}
                  >
                    {b}
                  </span>
                </span>
              </div>
            );
          })}
        </section>
      ))}

      <p className="px-4 pb-1 pt-3 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
        蓝色为左侧更优、酒红为右侧更优；中间对比条按两侧数值占比绘制。红黄牌、犯规、失误与失球类指标按数值更低为更优。
      </p>
    </div>
  );
}

/* -------------------------------- 面板入口 ------------------------------- */

export function ComparePanel({
  left,
  right,
}: {
  left: PlayerDataExt;
  right: PlayerDataExt;
}) {
  const leftGroups = statGroups(left);
  const rightGroups = statGroups(right);
  const missingLeft = leftGroups.length === 0;
  const missingRight = rightGroups.length === 0;
  const groups = alignGroups(leftGroups, rightGroups);

  return (
    <div data-p8="compare-panel">
      <div className="grid grid-cols-2 gap-2 px-3 pt-3">
        <PlayerCard p={left} />
        <PlayerCard p={right} />
      </div>

      {missingLeft ? (
        <Notice title="该球员暂无赛季数据">
          {zhPlayer(left.name)}：上游未返回该球员本赛季的分组统计，相关项以「—」显示。
        </Notice>
      ) : null}
      {missingRight ? (
        <Notice title="该球员暂无赛季数据">
          {zhPlayer(right.name)}：上游未返回该球员本赛季的分组统计，相关项以「—」显示。
        </Notice>
      ) : null}

      {groups.length > 0 ? <CompareTable groups={groups} left={left} right={right} /> : null}
    </div>
  );
}
