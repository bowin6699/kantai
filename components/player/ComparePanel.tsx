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

  // 390 档两张卡并排，每张只有约 160px 宽：头像与名字同一行，球队 / 位置 / 赛季三行
  // 改为跨满整张卡片（内层 div 用 contents 把子项交给外层网格），避免三行全被截断；
  // sm 及以上恢复头像在左、文字在右。
  return (
    <div
      className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 rounded-md border border-line bg-surface-2 p-3 sm:flex sm:gap-2"
      data-p8="compare-player-card"
    >
      <PlayerAvatar id={p.id} name={name} size={42} />
      <div className="max-sm:contents sm:min-w-0 sm:flex-1">
        {/* 命中区纵向扩到 44（fm-hit-y）；截断放在内层，避免 overflow 裁掉扩展的伪元素 */}
        <Link href={`/players/${p.id}`} className="fm-hit-y block fs-14 font-semibold text-ink">
          <span className="block truncate">{name}</span>
        </Link>
        <div className="mt-1 flex min-w-0 items-center gap-1 fs-14 text-ink-3 max-sm:col-span-2">
          {teamId ? (
            <img
              src={teamLogo(teamId)}
              alt=""
              width={16}
              height={16}
              className="size-4 shrink-0 object-contain"
            />
          ) : null}
          <span className="truncate">{teamName || "—"}</span>
        </div>
        <p className="mt-1 truncate fs-14 text-ink-4 max-sm:col-span-2">
          {[position, age].filter(Boolean).join(" · ") || "—"}
        </p>
        {season ? <p className="truncate fs-14 text-ink-4 max-sm:col-span-2">{season}</p> : null}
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
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)] items-center gap-2 border-y border-line bg-surface-2 px-3 py-2">
        <span className="truncate text-right fs-14 font-semibold text-ink-2">{leftName}</span>
        <span className="text-center fs-14 font-semibold uppercase tracking-wide text-ink-4">
          对比
        </span>
        <span className="truncate fs-14 font-semibold text-ink-2">{rightName}</span>
      </div>

      {leftSeason && rightSeason && leftSeason !== rightSeason ? (
        <p className="px-3 pt-2 fs-14 text-ink-4">
          两人统计赛季不同（{leftSeason} / {rightSeason}），数值仅供参照。
        </p>
      ) : null}

      {groups.map((g) => (
        <section key={g.key} data-p8="compare-group">
          {/* 组头：两侧写上球员名（与数值同色），不只靠蓝/酒红区分左右（HIG H10） */}
          <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)] items-center gap-2 px-3 pb-1 pt-3">
            <span className="truncate text-right fs-12 font-semibold text-brand-text">{leftName}</span>
            <span className="truncate text-center fs-14 font-semibold uppercase tracking-wide text-ink-4">
              {g.title}
            </span>
            <span className="truncate fs-12 font-semibold text-[var(--fm-red-text)]">{rightName}</span>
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
            // 「—」默认 ink-4；整行悬停（hv-line 换 hover 底）时切到 ink-3，保持 ≥4.5:1
            const tone = (side: "a" | "b", text: string) =>
              better === side
                ? side === "a"
                  ? "text-brand-text"
                  : "text-[var(--fm-red-text)]"
                : text === "—"
                  ? "text-ink-4 group-hover:text-ink-3"
                  : "text-ink";
            // 更优一侧在外缘加同色圆点，并给读屏写「更优」：形状 + 文字，不只靠颜色
            const cell = (side: "a" | "b", text: string) => {
              const best = better === side;
              const dot = best ? (
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: side === "a" ? "var(--fm-accent)" : "var(--fm-red)" }}
                />
              ) : null;
              return (
                <span
                  className={`flex min-w-0 items-center gap-1 ${side === "a" ? "justify-end" : "justify-start"}`}
                >
                  {side === "a" ? dot : null}
                  <span
                    className={`min-w-0 truncate fs-14 font-semibold tabular-nums ${side === "a" ? "text-right" : "text-left"} ${tone(side, text)}`}
                  >
                    {text}
                    {best ? <span className="sr-only">（更优）</span> : null}
                  </span>
                  {side === "b" ? dot : null}
                </span>
              );
            };
            return (
              <div
                key={row.key}
                className="group hv-line relative mx-1 rounded-sm border-b border-line-soft px-2 py-2 last:border-b-0"
                data-p8="compare-row"
              >
                <span
                  data-zoom-inner
                  className="grid grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)] items-center gap-2"
                >
                  {cell("a", a)}
                  <span className="min-w-0">
                    <span className="block truncate text-center fs-14 font-semibold text-ink-3">
                      {row.title}
                    </span>
                    {barA !== null && (
                      <span
                        aria-hidden
                        className="mt-1 flex h-1 w-full overflow-hidden rounded-full bg-line-soft"
                        data-p8="compare-bar"
                      >
                        <span
                          className="h-full"
                          style={{ width: `${barA * 100}%`, background: "var(--fm-accent)" }}
                        />
                        <span className="h-full flex-1" style={{ background: "var(--fm-red)" }} />
                      </span>
                    )}
                  </span>
                  {cell("b", b)}
                </span>
              </div>
            );
          })}
        </section>
      ))}

      <p className="px-4 pb-1 pt-3 text-center fs-14 text-ink-4">
        <span
          aria-hidden
          className="mr-1 inline-block size-2 rounded-full align-middle"
          style={{ background: "var(--fm-accent)" }}
        />
        蓝色为左侧（{leftName}）更优、
        <span
          aria-hidden
          className="mr-1 inline-block size-2 rounded-full align-middle"
          style={{ background: "var(--fm-red)" }}
        />
        酒红为右侧（{rightName}）更优，更优一侧带圆点；中间对比条按两侧数值占比绘制。红黄牌、犯规、失误与失球类指标按数值更低为更优。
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
