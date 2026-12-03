"use client";

import Link from "next/link";
import { ScorePill } from "@/components/match/ScorePill";
import type { LeaderBoard, LeagueFixture } from "@/lib/leagueTypes";
import { teamLogo, playerImage } from "@/lib/fotmob";
import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { CountNum } from "@/components/ui/CountNum";
import { zhTeam, zhRound } from "@/lib/zhNames";
import { zhPlayer } from "@/lib/zhPlayers";
import { zhTeamShort } from "@/lib/zhTeamShort";
import { formatStatCompact } from "@/lib/statFormat";
import { TeamCrest } from "@/components/ui/TeamCrest";
import { liveClockLabel } from "@/lib/matchState";

const WEAK = "var(--fm-ink-4, var(--fm-ink-3))";

/* ------------------------------ fixtures ------------------------------- */

const ROUND_LABEL: Record<string, string> = {
  final: "决赛",
  bronze: "三四名决赛",
  "1/2": "半决赛",
  "1/4": "1/4 决赛",
  "1/8": "1/8 决赛",
  "1/16": "1/16 决赛",
  "1/32": "1/32 决赛",
};

function roundLabel(round: string): string {
  const r = round.trim();
  if (!r) return "";
  if (ROUND_LABEL[r]) return ROUND_LABEL[r];
  if (/^\d+$/.test(r)) return `第 ${r} 轮`;
  // `Regular Season`、`Group Stage` 这类不是轮次，按阶段词翻，不要再套「第 … 轮」
  const stage = zhRound(r);
  return stage !== r ? stage : `第 ${r} 轮`;
}

/** ISO 时间（UTC）切出年月，服务端 / 客户端结果一致，避免 hydration 抖动 */
const isoDay = (iso?: string) => (iso ?? "").slice(0, 10);

function monthKey(iso?: string): string {
  const d = isoDay(iso);
  return d.length >= 7 ? d.slice(0, 7) : "";
}

function monthLabel(key: string): string {
  if (!key) return "日期待定";
  const [y, m] = key.split("-");
  return `${y}年${Number(m)}月`;
}

function shortDate(iso?: string): string {
  const d = isoDay(iso);
  return d.length >= 10 ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : "—";
}

/** 榜单数值：统一千分位 + 单位（fraction 两位小数、meter → km、kph → km/h、percent → %）。 */
function formatBoardValue(raw: string | number, format?: string, key?: string): string {
  return formatStatCompact(raw, format, key);
}

export function FixturesList({ matches }: { matches: LeagueFixture[] }) {
  const { lang } = useI18n();
  if (!matches?.length) {
    return (
      <div className="px-4 py-12 text-center fs-14" style={{ color: WEAK }}>
        暂无赛程
      </div>
    );
  }

  // 联赛 / 小组赛都有轮次；杯赛淘汰赛轮次可能是 final、1/4 这类文本，
  // 完全没有 round 的赛事（部分杯赛）退化成按月分组。
  const hasRound = matches.some((m) => String(m.round ?? "").trim() !== "");

  const groups: { key: string; label: string; list: LeagueFixture[] }[] = [];
  const indexOf = new Map<string, number>();
  for (const m of matches) {
    const raw = String(m.round ?? "").trim();
    const key = hasRound ? `r:${raw}` : `m:${monthKey(m.status?.utcTime)}`;
    const label = hasRound
      ? roundLabel(raw)
      : monthLabel(monthKey(m.status?.utcTime));
    let at = indexOf.get(key);
    if (at === undefined) {
      at = groups.length;
      indexOf.set(key, at);
      groups.push({ key, label, list: [] });
    }
    groups[at].list.push(m);
  }

  // 默认定位到「当前轮次」：优先进行中的轮次，其次最近一个未完成的轮次。
  // 联赛赛程动辄 38 轮，每次都从第 1 轮开始翻太费劲。
  const currentKey = useMemo(() => {
    const live = groups.find((g) =>
      g.list.some((m) => m.status?.started && !m.status?.finished),
    );
    if (live) return live.key;
    const next = groups.find((g) => g.list.some((m) => !m.status?.finished));
    return next?.key ?? null;
  }, [groups]);
  // 默认从「当前轮次」开始渲染（联赛动辄 38 轮，从第 1 轮开始翻太费劲）。
  // 这里不用 scrollTo：实测 Chromium 在 load 收尾时会按 history 记录把滚动位置复位成 0
  // （2~4 秒才发生，守卫重试也压不住），所以改成把前面的轮次折叠起来，用户点按钮再展开。
  const currentIdx = useMemo(() => {
    if (!hasRound) return -1;
    const liveIdx = groups.findIndex((g) =>
      g.list.some((m) => m.status?.started && !m.status?.finished),
    );
    if (liveIdx >= 0) return liveIdx;
    return groups.findIndex((g) => g.list.some((m) => !m.status?.finished));
  }, [groups, hasRound]);
  const [showAll, setShowAll] = useState(false);
  const startAt = !showAll && currentIdx > 0 ? currentIdx : 0;
  const visibleGroups = startAt > 0 ? groups.slice(startAt) : groups;

  const earlier = startAt > 0 ? groups.slice(0, startAt) : [];
  const earlierMatches = earlier.reduce((n, g) => n + g.list.length, 0);

  return (
    <div>
      {earlier.length > 0 && (
        <div className="px-4 pt-3">
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="w-full rounded-[8px] border px-3 py-2 fs-14 font-medium"
            style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-3)" }}
            data-show-all-rounds=""
          >
            查看前面的赛程（第 1 轮到 {earlier.length} 轮 · 共 {earlierMatches} 场）
          </button>
        </div>
      )}
      {showAll && currentIdx > 0 && (
        <div className="px-4 pt-3">
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="w-full rounded-[8px] px-3 py-2 fs-14 font-medium"
            style={{ background: "var(--fm-hover)", color: "var(--fm-ink-3)" }}
            data-back-to-current=""
          >
            回到当前轮次（{groups[currentIdx]?.label ?? `第 ${currentIdx + 1} 轮`}）
          </button>
        </div>
      )}
      {visibleGroups.map(({ key, label, list }) => (
        <div key={key} data-round-key={key}>
          {label && (
            <div className="flex items-center justify-between px-4 pb-1 pt-3">
              <span className="fs-14 font-semibold uppercase" style={{ color: WEAK }}>
                {label}
              </span>
              <span className="fs-14 tabular-nums" style={{ color: WEAK }}>
                {list.length} 场
              </span>
            </div>
          )}
          {list.map((m) => {
              const fin = m.status?.finished;
              const live = m.status?.started && !m.status?.finished;
              return (
                <Link
                  key={m.id}
                  href={`/match/${m.id}`}
                  className="hv-row block px-4 py-2"
                >
                  <span className="flex w-full items-center gap-2" data-zoom-inner="">
                  <span
                    className="w-11 shrink-0 fs-14 font-semibold tabular-nums"
                    style={{ color: live ? "var(--color-live)" : WEAK }}
                  >
                    {live
                      ? liveClockLabel(m.status)
                      : shortDate(m.status?.utcTime)}
                  </span>

                  <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
                    <span className="truncate fs-16 font-semibold">{zhTeamShort(m.home.name, lang)}</span>
                    <TeamCrest teamId={m.home.id} name={m.home.name} size={16} />
                  </span>

                  <ScorePill
                    text={m.status.scoreStr?.replace(/\s+/g, "")}
                    show={Boolean(fin || live)}
                    live={Boolean(live)}
                  />

                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <TeamCrest teamId={m.away.id} name={m.away.name} size={16} />
                    <span className="truncate fs-16 font-semibold">{zhTeamShort(m.away.name, lang)}</span>
                  </span>
                  </span>
                </Link>
              );
          })}
        </div>
      ))}
    </div>
  );
}

/* ---------------------------- leader boards ---------------------------- */

/** 上游榜单标题是英文，按标题兜一份中文，未命中保留原文 */
const BOARD_LABEL: Record<string, string> = {
  "Top scorer": "射手榜",
  Assists: "助攻榜",
  "Goals + Assists": "进球 + 助攻",
  "FotMob rating": "场均评分",
  "Minutes played": "出场时间",
  "Top speed": "最高速度",
  "Total distance": "总跑动距离",
  "Total sprints": "总冲刺次数",
  "Distance per 90": "每 90 分钟跑动",
  "Sprints per 90": "每 90 分钟冲刺",
  "Goals per 90": "每 90 分钟进球",
  "Expected goals (xG)": "预期进球（xG）",
  "Expected goals (xG) per 90": "每 90 分钟 xG",
  "Expected goals on target (xGOT)": "射正预期进球（xGOT）",
  "Shots on target per 90": "每 90 分钟射正",
  "Shots per 90": "每 90 分钟射门",
  "Accurate passes per 90": "每 90 分钟准确传球",
  "Big chances created": "创造绝佳机会",
  "Chances created": "创造机会",
  "Accurate long balls per 90": "每 90 分钟准确长传",
  "Line-breaking passes per 90": "每 90 分钟穿透性传球",
  "Expected assist (xA)": "预期助攻（xA）",
  "Expected assist (xA) per 90": "每 90 分钟 xA",
  "xG + xA per 90": "每 90 分钟 xG + xA",
  "Successful dribbles per 90": "每 90 分钟成功过人",
  "Big chances missed": "错失绝佳机会",
  "Penalties won": "赢得点球",
  "Defensive actions per 90": "每 90 分钟防守动作",
  "Tackles per 90": "每 90 分钟抢断",
  "Interceptions per 90": "每 90 分钟拦截",
  "Clearances per 90": "每 90 分钟解围",
  "Blocks per 90": "每 90 分钟封堵",
  "Recoveries per 90": "每 90 分钟夺回球权",
  "Penalties conceded": "送出点球",
  "Possession won final 3rd per 90": "每 90 分钟前场夺回球权",
  "Clean sheets": "零封",
  "Save percentage": "扑救成功率",
  "Saves per 90": "每 90 分钟扑救",
  "Goals prevented": "阻止进球",
  "Goals conceded per 90": "每 90 分钟失球",
  "High claims per 90": "每 90 分钟高球摘下",
  "Sweeper actions per 90": "每 90 分钟清道夫出击",
  "Penalty saves": "扑出点球",
  "Fouls committed per 90": "每 90 分钟犯规",
  "Yellow cards": "黄牌",
  "Red cards": "红牌",
  // 球队统计（type=teams 的 statsList）
  "Goals per match": "场均进球",
  "Goals conceded per match": "场均失球",
  "Average possession": "场均控球率",
  "Distance per match": "场均跑动距离",
  Attendance: "场均上座",
  "Squad value": "阵容身价",
  "Expected goals": "预期进球（xG）",
  "xG difference": "预期进球差（xG 差）",
  "Shots on target per match": "场均射正",
  "Big chances": "绝佳机会",
  "Accurate passes per match": "场均准确传球",
  "Accurate long balls per match": "场均准确长传",
  "Accurate crosses per match": "场均准确传中",
  "Penalties awarded": "获得点球",
  "Touches in opposition box": "对方禁区触球",
  Corners: "角球",
  "Set piece goals": "定位球进球",
  "xG conceded": "被预期进球（xGA）",
  "Interceptions per match": "场均拦截",
  "Tackles per match": "场均抢断",
  "Clearances per match": "场均解围",
  "Possession won final 3rd per match": "场均前场夺回球权",
  "Set piece goals conceded": "定位球失球",
  "Saves per match": "场均扑救",
  "Fouls per match": "场均犯规",
};

/** 上游英文榜单标题 → 中文，未命中保留原文 */
export const boardLabel = (title: string) => BOARD_LABEL[title] ?? title;

const boardTitle = (b: LeaderBoard) => boardLabel(b.header);

export function LeaderBoards({
  boards,
  href,
}: {
  boards: LeaderBoard[];
  /** 卡片右上角「›」跳转地址，一般是该联赛的 stats tab */
  href: string;
}) {
  const { lang } = useI18n();
  const list = boards.filter((b) => (b.topThree?.length ?? 0) > 0);
  if (!list.length) {
    return (
      <div className="px-4 py-12 text-center fs-14" style={{ color: WEAK }}>
        暂无数据
      </div>
    );
  }

  return (
    <div className="grid gap-2.5 px-3 py-3 sm:grid-cols-2 xl:grid-cols-3">
      {list.map((b, i) => (
        <div
          key={`${b.header}-${i}`}
          className="fm-rise overflow-hidden rounded-[10px] border"
          style={{
            borderColor: "var(--fm-line)",
            animationDelay: `${Math.min(i * 30, 300)}ms`,
          }}
        >
          <Link
            href={href}
            className="t-h3 flex items-center justify-between gap-2 px-3 py-2 transition-colors"
            style={{ background: "var(--fm-hover)", color: "var(--fm-ink-2)" }}
            aria-label={`${boardTitle(b)} 完整榜单`}
          >
            <span className="truncate">{boardTitle(b)}</span>
            <span className="shrink-0 fs-14 leading-none" style={{ color: WEAK }}>
              ›
            </span>
          </Link>
          {b.topThree!.slice(0, 3).map((p, k) => (
            <Link
              key={`${p.id}-${k}`}
              href={`/players/${p.id}`}
              className="flex items-center gap-2 border-b px-3 py-2 transition-colors last:border-0 hover:bg-[var(--fm-hover)] hv"
              style={{ borderColor: "var(--fm-line-soft)" }}
            >
              <span
                className="w-3 fs-14 font-semibold tabular-nums"
                style={{ color: k === 0 ? "var(--gold)" : WEAK }}
              >
                {p.rank}
              </span>
              <span
                className="grid h-[22px] w-[22px] shrink-0 place-items-center overflow-hidden rounded-full"
                style={{ background: "var(--fm-hover)" }}
              >
                <img
                  src={playerImage(p.id)}
                  alt=""
                  width={22}
                  height={22}
                  loading="lazy"
                  className="h-[22px] w-[22px] rounded-full object-cover"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.visibility = "hidden";
                  }}
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate fs-14 font-semibold leading-tight">
                  {zhPlayer(p.name, lang)}
                </span>
                <span
                  className="block truncate fs-14 leading-tight"
                  style={{ color: WEAK }}
                >
                  {zhTeamShort(p.teamName ?? "", lang)}
                </span>
              </span>
              <span className="fs-14 font-semibold tabular-nums">
                <CountNum text={formatBoardValue(p.value, b.participant?.stat?.format, b.participant?.stat?.name)} />
              </span>
            </Link>
          ))}
        </div>
      ))}
    </div>
  );
}
