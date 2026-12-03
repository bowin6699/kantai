import Link from "next/link";
import { PlayerAvatar } from "./PlayerAvatar";
import { zhPlayer } from "@/lib/zhPlayers";
import { zhLeague } from "@/lib/zhNames";
import type { SquadMember, StatBoard, TeamPayloadData } from "./types";

/** 上游榜单标题 → 中文；未命中保留原文 */
const BOARD_ZH: Record<string, string> = {
  "Top scorer": "进球",
  Assists: "助攻",
  "Goals + Assists": "进球 + 助攻",
  "FotMob rating": "评分",
  "Minutes played": "出场时间",
  "Top speed": "最高速度",
  "Total distance": "跑动距离",
  "Total sprints": "冲刺次数",
  "Expected goals (xG)": "预期进球 xG",
  "Expected assist (xA)": "预期助攻 xA",
  "Chances created": "创造机会",
  "Big chances created": "创造绝佳机会",
  "Big chances missed": "错失绝佳机会",
  "Goals per 90": "每 90 分钟进球",
  "Shots per 90": "每 90 分钟射门",
  "Shots on target per 90": "每 90 分钟射正",
  "Accurate passes per 90": "每 90 分钟准确传球",
  "Tackles per 90": "每 90 分钟抢断",
  "Interceptions per 90": "每 90 分钟拦截",
  "Clearances per 90": "每 90 分钟解围",
  "Defensive actions per 90": "每 90 分钟防守动作",
  "Successful dribbles per 90": "每 90 分钟成功过人",
  "Save percentage": "扑救成功率",
  "Clean sheets": "零封场次",
  "Saves per 90": "每 90 分钟扑救",
  "Goals prevented": "阻止失球",
  "Yellow cards": "黄牌",
  "Red cards": "红牌",
  "Fouls committed per 90": "每 90 分钟犯规",
  "Penalties conceded": "送出点球",
  "Penalties won": "获得点球",
  "Possession won final 3rd per 90": "前场夺回球权",
  "Distance per 90": "每 90 分钟跑动",
  "Sprints per 90": "每 90 分钟冲刺",
  "Expected goals (xG) per 90": "每 90 分钟 xG",
  "Expected goals on target (xGOT)": "射正预期进球 xGOT",
  "Accurate long balls per 90": "每 90 分钟精准长传",
  "Line-breaking passes per 90": "每 90 分钟穿透传球",
  "Expected assist (xA) per 90": "每 90 分钟 xA",
  "xG + xA per 90": "每 90 分钟 xG + xA",
  "Blocks per 90": "每 90 分钟封堵",
  "Recoveries per 90": "每 90 分钟夺回球权",
  "Goals conceded per 90": "每 90 分钟失球",
  "High claims per 90": "每 90 分钟高空摘球",
  "Sweeper actions per 90": "每 90 分钟出击",
  "Penalty saves": "扑出点球",
};

const TEAM_ZH: Record<string, string> = {
  "FotMob rating": "评分",
  "Goals per match": "场均进球",
  "Goals conceded per match": "场均失球",
  "Average possession": "场均控球率",
  "Distance per match": "场均跑动（米）",
  "Clean sheets": "零封场次",
  Attendance: "场均观众",
  "Expected goals": "预期进球",
  "xG difference": "xG 差值",
  "xG conceded": "被射 xG",
  "Shots on target per match": "场均射正",
  "Big chances": "绝佳机会",
  "Big chances missed": "错失绝佳机会",
  "Accurate passes per match": "场均准确传球",
  "Accurate long balls per match": "场均精准长传",
  "Accurate crosses per match": "场均精准传中",
  "Touches in opposition box": "对方禁区触球",
  Corners: "角球",
  "Set piece goals": "定位球进球",
  "Set piece goals conceded": "定位球失球",
  "Interceptions per match": "场均拦截",
  "Tackles per match": "场均抢断",
  "Clearances per match": "场均解围",
  "Possession won final 3rd per match": "前场夺回球权",
  "Penalties conceded": "送出点球",
  "Penalties awarded": "获得点球",
  "Saves per match": "场均扑救",
  "Fouls per match": "场均犯规",
  "Yellow cards": "黄牌总数",
  "Red cards": "红牌总数",
};

/** 优先展示的球员榜（按此顺序，缺失自动跳过） */
const BOARD_ORDER = [
  "Top scorer",
  "Assists",
  "FotMob rating",
  "Expected goals (xG)",
  "Chances created",
  "Tackles per 90",
  "Save percentage",
  "Clean sheets",
];

type MiniRow = { id: number; name: string; value: string };
type MiniBoard = { key: string; title: string; rows: MiniRow[] };

function num(v: number, format?: string, fractions?: number): string {
  if (format === "fraction") return v.toFixed(fractions ?? 2);
  if (!Number.isFinite(v)) return "—";
  if (Number.isInteger(v)) return v.toLocaleString("zh-CN");
  return (Math.round(v * 10) / 10).toString();
}

function fromBoards(boards: StatBoard[]): MiniBoard[] {
  return boards.map((b, i) => ({
    key: `${b.header}-${i}`,
    title: BOARD_ZH[b.header] ?? b.header,
    rows: (b.topThree ?? []).slice(0, 3).map((p) => ({
      id: p.id,
      name: p.name,
      value: num(p.value, p.stat?.format, p.stat?.fractions),
    })),
  }));
}

/** stats 为空时的兜底：拿阵容成员自建射手 / 助攻 / 评分三张小榜 */
function fromSquad(members: SquadMember[]): MiniBoard[] {
  const pool = members.filter((m) => m.role?.key !== "coach");
  const pick = (
    key: string,
    title: string,
    val: (m: SquadMember) => number | null | undefined,
    fmt: (v: number) => string,
  ): MiniBoard => ({
    key,
    title,
    rows: pool
      .map((m) => ({ m, v: val(m) }))
      .filter((x): x is { m: SquadMember; v: number } => typeof x.v === "number" && x.v > 0)
      .sort((a, b) => b.v - a.v)
      .slice(0, 3)
      .map(({ m, v }) => ({ id: m.id, name: m.name, value: fmt(v) })),
  });

  return [
    pick("goals", "进球", (m) => m.goals, (v) => String(v)),
    pick("assists", "助攻", (m) => m.assists, (v) => String(v)),
    pick("rating", "评分", (m) => m.rating, (v) => v.toFixed(2)),
  ].filter((b) => b.rows.length > 0);
}

export function TeamStatsPanel({
  stats,
  members,
  leagueName,
}: {
  stats?: TeamPayloadData["stats"];
  members: SquadMember[];
  leagueName?: string;
}) {
  const allBoards = Object.values(stats?.players ?? {});
  const ordered = BOARD_ORDER.map((h) => allBoards.find((b) => b.header === h)).filter(
    (b): b is StatBoard => !!b,
  );
  const chosen = (ordered.length ? ordered : allBoards).slice(0, 8);
  const boards = chosen.length ? fromBoards(chosen) : fromSquad(members);
  const teamStats = stats?.teams ?? [];

  if (!boards.length && !teamStats.length)
    return (
      <div className="px-4 py-12 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
        暂无统计数据
      </div>
    );

  return (
    <div className="px-3 pb-3">
      {boards.length > 0 && (
        <>
          <SectionHead>
            球员榜{leagueName ? ` · ${zhLeague(leagueName)}` : ""}
          </SectionHead>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {boards.map((b) => (
              <div
                key={b.key}
                className="h-full rounded-[8px] border px-2 py-1.5"
                style={{ borderColor: "var(--fm-line)" }}
              >
                <div
                  className="mb-1 flex items-baseline justify-between gap-2 border-b pb-1"
                  style={{ borderColor: "var(--fm-line-soft)" }}
                >
                  <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink-3)" }}>
                    {b.title}
                  </span>
                  <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
                    队内前 3
                  </span>
                </div>
                {b.rows.map((r, i) => (
                  <Link
                    key={r.id}
                    href={`/players/${r.id}`}
                    className="hv-line flex h-[26px] items-center rounded-[5px] px-1"
                  >
                    <span data-zoom-inner className="flex h-full min-w-0 flex-1 items-center gap-1.5">
                      <span
                        className="w-[10px] shrink-0 fs-14 font-semibold tabular-nums"
                        style={{ color: "var(--fm-ink-4)" }}
                      >
                        {i + 1}
                      </span>
                      <PlayerAvatar id={r.id} name={zhPlayer(r.name)} size={18} />
                      <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                        {zhPlayer(r.name)}
                      </span>
                      <span className="shrink-0 fs-14 font-semibold tabular-nums">
                        {r.value}
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </>
      )}

      {teamStats.length > 0 && (
        <>
          <SectionHead>球队数据</SectionHead>
          <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
            {teamStats.map((t, i) => {
              const p = t.participant;
              if (!p) return null;
              return (
                <div
                  key={`${t.header}-${i}`}
                  className="flex items-baseline justify-between gap-2 py-[5px]"
                  style={{
                    // 奇数条时最后一格独占一行，不画半截分隔线
                    borderBottom:
                      teamStats.length % 2 === 1 && i === teamStats.length - 1
                        ? "none"
                        : "1px solid var(--fm-line-soft)",
                  }}
                >
                  <span
                    className="min-w-0 truncate fs-14"
                    style={{ color: "var(--fm-ink-3)" }}
                  >
                    {TEAM_ZH[t.header] ?? t.header}
                  </span>
                  <span className="flex shrink-0 items-baseline gap-1.5">
                    <span className="fs-14 font-semibold tabular-nums">
                      {num(p.value, p.stat?.format, p.stat?.fractions)}
                    </span>
                    {p.rank ? (
                      <span
                        className="fs-14 tabular-nums"
                        style={{ color: "var(--fm-ink-4)" }}
                      >
                        第{p.rank}
                      </span>
                    ) : null}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function SectionHead({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="mb-1 mt-3 border-b pb-1 fs-14 font-semibold"
      style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-3)" }}
    >
      {children}
    </div>
  );
}
