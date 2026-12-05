"use client";

import { useState } from "react";
import type { KeyboardEvent } from "react";
import { CountNum } from "@/components/ui/CountNum";
import { EmptyState } from "@/components/ui/States";
import type { MatchStats, StatGroup, StatItem } from "@/lib/matchTypes";
import { useI18n } from "@/lib/i18n";

const PERIOD_ZH: Record<string, string> = {
  All: "全场",
  FirstHalf: "上半场",
  SecondHalf: "下半场",
  FirstExtraHalf: "加时上半场",
  SecondExtraHalf: "加时下半场",
};

/** Upstream ships English stat titles; map the ones that actually appear. */
const STAT_ZH: Record<string, string> = {
  "Top stats": "关键数据",
  "Ball possession": "控球率",
  "Expected goals (xG)": "预期进球 (xG)",
  "Total shots": "射门总数",
  Shots: "射门",
  "Shots off target": "射偏",
  "Shots on target": "射正",
  "Blocked shots": "被封堵",
  "Hit woodwork": "击中门框",
  "Shots inside box": "禁区内射门",
  "Shots outside box": "禁区外射门",
  "Big chances": "绝佳机会",
  "Big chances missed": "错失绝佳机会",
  "Big chances scored": "把握绝佳机会",
  "Touches in opposition box": "对方禁区触球",
  Corners: "角球",
  "Corners won": "获得角球",
  Offsides: "越位",
  Fouls: "犯规",
  "Fouls committed": "犯规",
  "Yellow cards": "黄牌",
  "Red cards": "红牌",
  "Yellow cards (1st half)": "黄牌（上半场）",
  Saves: "扑救",
  "Goalkeeper saves": "门将扑救",
  "Keeper saves": "门将扑救",
  Tackles: "抢断",
  "Tackles won": "抢断成功",
  Interceptions: "拦截",
  Blocks: "封堵",
  Clearances: "解围",
  "Duels won": "争顶成功",
  "Ground duels won": "地面对抗成功",
  "Aerial duels won": "空中对抗成功",
  "Successful dribbles": "盘带成功",
  "Dribbles succeeded": "盘带成功",
  "Distance covered": "跑动距离",
  "Running distance": "跑动距离",
  "Sprinting distance": "冲刺距离",
  "Sprints": "冲刺次数",
  "Number of sprints": "冲刺次数",
  Passes: "传球",
  "Accurate passes": "准确传球",
  "Long balls": "长传",
  "Accurate long balls": "准确长传",
  "Crosses": "传中",
  "Accurate crosses": "准确传中",
  Throws: "掷界外球",
  "Throw ins": "界外球",
  "Goal kicks": "球门球",
  "Free kicks": "任意球",
  "Final third entries": "进入进攻三区",
  "Touches in opposition box ": "对方禁区触球",
  "Passes into final third": "传入进攻三区",
  "Dispossessed": "被断球",
  "Dribbled past": "被过人",
  "Errors leading to shot": "导致射门的失误",
  "Errors leading to goal": "导致失球的失误",
  "xG open play": "运动战 xG",
  "xG set play": "定位球 xG",
  "xG penalties": "点球 xG",
  "xG non-penalty": "非点球 xG",
  "xG on target (xGOT)": "射正 xG (xGOT)",
  "Expected assists (xA)": "预期助攻 (xA)",
  "FotMob rating": "FotMob 评分",
  "Average rating": "平均评分",
  "Accurate passes %": "传球成功率",
  "Open play": "运动战",
  "Opposition half": "对方半场",
  "Own half": "本方半场",
  "Set play": "定位球",
  "Fast break": "快速反击",
  "From corner": "角球进攻",
  Penalty: "点球",
  "Big chances created": "创造绝佳机会",
  "Big saves": "关键扑救",
  "Saves inside box": "禁区内扑救",
  "Punches": "击球",
  "Acted as sweeper": "出击解围",
  "Crosses not claimed": "未摘下传中",
  "Goals conceded": "失球",
  "Goals prevented": "阻止失球",
  "Clean sheets": "零封",
  "Interceptions won": "拦截成功",
  "Recoveries": "夺回球权",
  "Possession won final 3rd": "前场夺回球权",
  "Lost balls": "丢失球权",
  "Lost balls in own half": "本方半场丢失球权",
  "Successful dribbles %": "盘带成功率",
  "Ground duels won %": "地面对抗成功率",
  "Aerial duels won %": "空中对抗成功率",
  "Tackles won %": "抢断成功率",
};

const GROUP_ZH: Record<string, string> = {
  "Top stats": "核心数据",
  Shots: "射门",
  "Expected goals (xG)": "预期进球",
  "Physical performance": "跑动与体能",
  Passes: "传球",
  Defence: "防守",
  Duels: "对抗",
  Discipline: "纪律",
};

function zhStat(title: string): string {
  return STAT_ZH[title] ?? title;
}

function zhGroup(title: string): string {
  return GROUP_ZH[title] ?? title;
}

/** 上游只有这几项是「纯数字 + 需要补 %」；其余百分比项（如 539 (89%)）字符串自带。 */
const PCT_TITLES = new Set(["Ball possession"]);

function num(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace("%", ""));
  return Number.isNaN(n) ? null : n;
}

export function StatsPanel({
  stats,
  homeName,
  awayName,
}: {
  stats: MatchStats;
  homeName: string;
  awayName: string;
}) {
  const { t } = useI18n();
  const available = Object.keys(stats?.Periods ?? {});
  const [period, setPeriod] = useState(
    available.includes("All") ? "All" : available[0],
  );

  const groups: StatGroup[] = stats?.Periods?.[period]?.stats ?? [];
  const show = groups.filter((g) =>
    g.stats.some((s) => s.stats[0] !== null || s.stats[1] !== null),
  );

  if (!show.length) {
    return <EmptyState title={t("noData")} />;
  }

  // 阶段切换是单选（HIG M4）：radiogroup + 漫游 tabindex，方向键 / Home / End 切换并移焦
  const onPeriodKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = available.indexOf(period);
    const last = available.length - 1;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? i >= last ? 0 : i + 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? i <= 0 ? last : i - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : -1;
    if (next < 0) return;
    e.preventDefault();
    setPeriod(available[next]);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div className="pb-2">
      {available.length > 1 && (
        // 胶囊 28px 高（h-chip），fm-hit-y 把命中区纵向补到 44；换行时行距 16px，扩展区不重叠
        <div
          role="radiogroup"
          aria-label="比赛阶段"
          onKeyDown={onPeriodKey}
          className="flex flex-wrap gap-x-2 gap-y-4 px-4 py-3"
        >
          {available.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={period === p}
              tabIndex={period === p ? 0 : -1}
              onClick={() => setPeriod(p)}
              className="fm-hit-y inline-flex h-chip items-center rounded-full px-3 fs-14 font-semibold transition-colors"
              style={{
                background: period === p ? "var(--blue)" : "var(--fm-hover)",
                color: period === p ? "var(--fm-on-accent)" : "var(--fm-ink-3)",
              }}
            >
              {PERIOD_ZH[p] ?? p}
            </button>
          ))}
        </div>
      )}

      <div
        className="flex items-center justify-between border-b px-4 pb-2 fs-14 font-semibold uppercase tracking-wide"
        style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-3)" }}
      >
        <span className="truncate">{homeName}</span>
        <span className="truncate">{awayName}</span>
      </div>

      {show.map((g, gi) => (
        <div key={g.title + gi}>
          <div
            className="mt-2 border-y px-4 py-2 fs-14 font-semibold uppercase tracking-wider"
            style={{
              borderColor: "var(--fm-line-soft)",
              background: "var(--fm-hover)",
              color: "var(--fm-ink-3)",
            }}
          >
            {zhGroup(g.title)}
          </div>
          {g.stats.map((s, si) => {
            if (s.stats[0] === null && s.stats[1] === null) return null;
            return <StatRow key={s.title + si} item={s} />;
          })}
        </div>
      ))}
    </div>
  );
}

function StatRow({ item }: { item: StatItem }) {
  const h = num(item.stats[0]);
  const a = num(item.stats[1]);
  const total = (h ?? 0) + (a ?? 0);
  const hPct = total > 0 ? Math.max(1.5, ((h ?? 0) / total) * 100) : 50;
  const aPct = total > 0 ? Math.max(1.5, ((a ?? 0) / total) * 100) : 50;
  const homeBetter = (h ?? 0) > (a ?? 0);
  const awayBetter = (a ?? 0) > (h ?? 0);

  const label = zhStat(item.title);
  // 控球率这类上游只给 63/37，需要按标题补上 %
  const display = (v: number | string | null | undefined) => {
    const text = fmt(v);
    return PCT_TITLES.has(item.title) && text !== "—" && !text.includes("%") ? `${text}%` : text;
  };

  return (
    <div className="hv-line relative px-4 py-1">
      <div data-zoom-inner>
        <div className="flex items-baseline justify-between gap-2">
          <span
            className="min-w-10 fs-14 font-semibold tabular-nums"
            style={{ color: homeBetter ? "var(--fm-ink)" : "var(--fm-ink-3)" }}
          >
            <CountNum text={display(item.stats[0])} />
          </span>
          <span
            className="flex-1 truncate text-center fs-14 font-medium"
            style={{ color: "var(--fm-ink-3)" }}
          >
            {label}
          </span>
          <span
            className="min-w-10 text-right fs-14 font-semibold tabular-nums"
            style={{ color: awayBetter ? "var(--fm-ink)" : "var(--fm-ink-3)" }}
          >
            <CountNum text={display(item.stats[1])} />
          </span>
        </div>

        {/* 一条轨道按比例切分：主队蓝、客队酒红（与动量图 / xG 图同一套主客色），
            占优一方满色，落后一方降到 40% 透明度，读数仍靠两侧数字 */}
        <div
          aria-hidden
          className="mt-1 flex h-1 overflow-hidden rounded-full"
          style={{ background: "var(--fm-hover)" }}
        >
          <div
            className="fm-bar h-full"
            style={{
              width: `${hPct}%`,
              background: "var(--blue)",
              opacity: awayBetter ? 0.4 : 1,
            }}
          />
          <div
            className="fm-bar h-full"
            style={{
              width: `${aPct}%`,
              background: "var(--garnet)",
              opacity: homeBetter ? 0.4 : 1,
            }}
          />
        </div>
      </div>
    </div>
  );
}

function fmt(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  return String(v);
}

/** 整块空态（阵容 / 统计 tab 无数据）：统一走 components/ui/States 的 EmptyState */
export function Empty({ label }: { label: string }) {
  return <EmptyState title={label} />;
}
