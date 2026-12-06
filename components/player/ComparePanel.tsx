import Link from "next/link";
import { PlayerAvatar } from "@/components/team/PlayerAvatar";
import { Notice } from "@/components/extra/Shell";
import { teamLogo } from "@/lib/fotmob";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhPlayer } from "@/lib/zhPlayers";
import {
  KEY_STAT_ALIAS,
  KEY_STAT_ORDER,
  KEY_STAT_ORDER_GK,
  KEY_STAT_ZH,
  groupLabel,
  posZh,
  statLabel,
} from "./labels";
import type {
  KeyStatValue,
  PlayerDataExt,
  StatGroup,
  StatItem,
} from "./types";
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

/* ---------------------------- 关键数据（主联赛） --------------------------- */

/**
 * 卡片上方的「本赛季关键数据对比条」读 `mainLeague.stats`（`{value}` 数字），
 * 与下方 firstSeasonStats 分组表是两套口径：这里用 labels.ts 的
 * KEY_STAT_ALIAS / KEY_STAT_ORDER(_GK) 归一，和球员页 OverviewPanel 保持一致。
 */
function keyStatMap(p: PlayerDataExt): Map<string, KeyStatValue> {
  const map = new Map<string, KeyStatValue>();
  for (const s of p.mainLeague?.stats ?? []) {
    if (!s.localizedTitleId) continue;
    map.set(KEY_STAT_ALIAS[s.localizedTitleId] ?? s.localizedTitleId, s);
  }
  return map;
}

function keyStatValue(id: string, v?: KeyStatValue): string {
  const raw = v?.value;
  if (raw === undefined || raw === null || raw === "") return "—";
  if (id === "rating") {
    const n = Number(raw);
    return Number.isFinite(n) ? n.toFixed(2) : String(raw);
  }
  if (id === "minutes_played") return `${raw}′`;
  return String(raw);
}

function keyStatNumber(v?: KeyStatValue): number | null {
  const raw = v?.value;
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(String(raw).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

interface KeyRow {
  id: string;
  title: string;
  a?: KeyStatValue;
  b?: KeyStatValue;
}

function keyRows(left: PlayerDataExt, right: PlayerDataExt): KeyRow[] {
  const a = keyStatMap(left);
  const b = keyStatMap(right);
  // 任一侧出现门将指标就按门将顺序排（同 OverviewPanel 的判据）
  const isKeeper =
    a.has("goals_conceded") ||
    a.has("saved_penalties") ||
    b.has("goals_conceded") ||
    b.has("saved_penalties");
  const order = isKeeper ? KEY_STAT_ORDER_GK : KEY_STAT_ORDER;
  return order
    .filter((id) => a.has(id) || b.has(id))
    .map((id) => ({
      id,
      title: KEY_STAT_ZH[id] ?? id,
      a: a.get(id),
      b: b.get(id),
    }));
}

function keyBetter(row: KeyRow): "a" | "b" | null {
  const a = keyStatNumber(row.a);
  const b = keyStatNumber(row.b);
  if (a === null && b === null) return null;
  if (a === null) return "b";
  if (b === null) return "a";
  if (a === b) return null;
  const lowerBetter = LOWER_IS_BETTER.has(row.id);
  return (a > b) !== lowerBetter ? "a" : "b";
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

function PlayerCard({ p, side }: { p: PlayerDataExt; side: "a" | "b" }) {
  const name = zhPlayer(p.name);
  const teamId = p.primaryTeam?.teamId;
  const teamName = zhTeam(p.primaryTeam?.teamName);
  const position = posZh(p.positionDescription?.primaryPosition?.label);
  const age = ageText(p);
  const season = leagueSeasonText(p);

  // 390 档两张卡上下叠放（见 b-compare.css 的 ≤560 断点），头像 44、名字 14px。
  return (
    <div
      className={`b2-cmp-card ${side === "a" ? "b2-cmp-card-a" : "b2-cmp-card-b"}`}
      data-p8="compare-player-card"
    >
      <span className="b2-cmp-avatar">
        <PlayerAvatar id={p.id} name={name} size={52} />
      </span>
      <div className="b2-cmp-id">
        <div className="b2-cmp-id-top">
          <span className="b2-cmp-side" aria-hidden>
            {side.toUpperCase()}
          </span>
          <Link href={`/players/${p.id}`} className="b2-cmp-name fm-hit-y">
            <span className="b2-cmp-name-t">{name}</span>
          </Link>
        </div>
        <p className="b2-cmp-team">
          {teamId ? (
            <img src={teamLogo(teamId)} alt="" width={16} height={16} />
          ) : null}
          <span>{teamName || "—"}</span>
        </p>
        <p className="b2-cmp-meta">
          {[position, age].filter(Boolean).join(" · ") || "—"}
        </p>
        {season ? <p className="b2-cmp-meta b2-cmp-meta-src">{season}</p> : null}
      </div>
    </div>
  );
}

/* ---------------------------- 关键数据对比条 ----------------------------- */

function KeyBand({ rows, left, right }: {
  rows: KeyRow[];
  left: PlayerDataExt;
  right: PlayerDataExt;
}) {
  const leftSeason = left.mainLeague?.season ?? "";
  const rightSeason = right.mainLeague?.season ?? "";
  const src =
    leftSeason && rightSeason
      ? leftSeason === rightSeason
        ? leftSeason
        : `${leftSeason} / ${rightSeason}`
      : leftSeason || rightSeason;

  return (
    <div className="b2-cmp-key">
      <div className="b2-cmp-key-head">
        <span className="b2-cmp-kicker">
          <b>KEY</b> · 本赛季关键数据
        </span>
        {src ? <span className="b2-cmp-key-src">{src}</span> : null}
      </div>
      <ul className="b2-cmp-key-rows">
        {rows.map((row) => {
          const better = keyBetter(row);
          const a = keyStatValue(row.id, row.a);
          const b = keyStatValue(row.id, row.b);
          const na = keyStatNumber(row.a);
          const nb = keyStatNumber(row.b);
          const barA =
            na !== null && nb !== null && na + nb > 0
              ? Math.min(0.94, Math.max(0.06, na / (na + nb)))
              : null;
          return (
            <li key={row.id} className="b2-cmp-key-row">
              <span
                className={`b2-cmp-val b2-cmp-val-a${better === "a" ? " is-better" : ""}${
                  a === "—" ? " is-empty" : ""
                }`}
              >
                {better === "a" ? <span aria-hidden className="b2-cmp-dot" /> : null}
                <span className="b2-cmp-val-num">
                  {a}
                  {better === "a" ? <span className="sr-only">（更优）</span> : null}
                </span>
              </span>
              <span className="b2-cmp-lab">{row.title}</span>
              <span
                className={`b2-cmp-val b2-cmp-val-b${better === "b" ? " is-better" : ""}${
                  b === "—" ? " is-empty" : ""
                }`}
              >
                <span className="b2-cmp-val-num">
                  {b}
                  {better === "b" ? <span className="sr-only">（更优）</span> : null}
                </span>
                {better === "b" ? <span aria-hidden className="b2-cmp-dot" /> : null}
              </span>
              {barA !== null ? (
                <span aria-hidden className="b2-cmp-bar" data-p8="compare-bar">
                  <span className="b2-cmp-bar-a" style={{ width: `${barA * 100}%` }} />
                  <span className="b2-cmp-bar-b" />
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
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
  const rowCount = groups.reduce((sum, g) => sum + g.rows.length, 0);

  return (
    <div className="b2-cmp-table" data-p8="compare-table">
      <div className="b2-cmp-tbl-head">
        <span className="b2-cmp-kicker">
          <b>DATA</b> · 逐项对比
        </span>
        <span className="b2-cmp-count">
          {groups.length} 组 / {rowCount} 项
        </span>
      </div>

      {/* 列头：再写一次名字，长表格滚动到下面也能分清左右 */}
      <div className="b2-cmp-colrow">
        <span className="b2-cmp-col b2-cmp-col-a">{leftName}</span>
        <span className="b2-cmp-col-mid">A / B</span>
        <span className="b2-cmp-col b2-cmp-col-b">{rightName}</span>
      </div>

      {leftSeason && rightSeason && leftSeason !== rightSeason ? (
        <p className="b2-cmp-note">
          两人统计赛季不同（{leftSeason} / {rightSeason}），数值仅供参照。
        </p>
      ) : null}

      {groups.map((g) => (
        <section key={g.key} data-p8="compare-group">
          {/* 组头：两侧写上球员名（与数值同色），不只靠颜色区分左右（HIG H10） */}
          <div className="b2-cmp-ghead">
            <span className="b2-cmp-gname b2-cmp-gname-a">{leftName}</span>
            <span className="b2-cmp-gtitle">{g.title}</span>
            <span className="b2-cmp-gname b2-cmp-gname-b">{rightName}</span>
          </div>
          {g.rows.map((row) => {
            const better = betterSide(row);
            const a = valueText(row.a);
            const b = valueText(row.b);
            const na = statNumber(row.a);
            const nb = statNumber(row.b);
            // 中间的双色对比条：荧光青 = 左侧占比，数据绿 = 右侧；只有两侧都有数字才画。
            const barA =
              na !== null && nb !== null && na + nb > 0
                ? Math.min(0.94, Math.max(0.06, na / (na + nb)))
                : null;
            // 「—」默认 ink-4；整行悬停时切到 ink-3，保持 ≥4.5:1
            const tone = (side: "a" | "b", text: string) => {
              const best = better === side;
              if (best) return " is-better";
              return text === "—" ? " is-empty" : "";
            };
            // 更优一侧在外缘加方块标记，并给读屏写「更优」：形状 + 文字，不只靠颜色
            const cell = (side: "a" | "b", text: string) => {
              const best = better === side;
              const dot = best ? (
                <span aria-hidden className="b2-cmp-dot" />
              ) : null;
              return (
                <span
                  className={`b2-cmp-val ${
                    side === "a" ? "b2-cmp-val-a" : "b2-cmp-val-b"
                  }${tone(side, text)}`}
                >
                  {side === "a" ? dot : null}
                  <span className="b2-cmp-val-num">
                    {text}
                    {best ? <span className="sr-only">（更优）</span> : null}
                  </span>
                  {side === "b" ? dot : null}
                </span>
              );
            };
            return (
              <div key={row.key} className="b2-cmp-row" data-p8="compare-row">
                <span className="b2-cmp-row-grid" data-zoom-inner>
                  {cell("a", a)}
                  <span className="b2-cmp-lab">{row.title}</span>
                  {cell("b", b)}
                  {barA !== null && (
                    <span aria-hidden className="b2-cmp-bar" data-p8="compare-bar">
                      <span
                        className="b2-cmp-bar-a"
                        style={{ width: `${barA * 100}%` }}
                      />
                      <span className="b2-cmp-bar-b" />
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </section>
      ))}

      <p className="b2-cmp-legend">
        <span aria-hidden className="b2-cmp-dot" />
        荧光青为左侧（{leftName}）更优、
        <span aria-hidden className="b2-cmp-dot" />
        数据绿为右侧（{rightName}）更优，更优一侧带方块标记；中间对比条按两侧数值占比绘制。
        红黄牌、犯规、失误与失球类指标按数值更低为更优。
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
  const keys = keyRows(left, right);

  return (
    <div className="b2-cmp-panel" data-p8="compare-panel">
      <section className="b2-cmp-board" aria-label="球员卡片与关键数据">
        <div className="b2-cmp-board-head">
          <span className="b2-cmp-kicker">
            <b>PLAYER</b> · 球员
          </span>
          <span className="b2-cmp-kicker">A / B</span>
        </div>
        <div className="b2-cmp-cards">
          <PlayerCard p={left} side="a" />
          <PlayerCard p={right} side="b" />
        </div>
        {keys.length > 0 ? <KeyBand rows={keys} left={left} right={right} /> : null}
      </section>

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
