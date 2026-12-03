import Link from "next/link";
import type {
  BracketMatch,
  BracketMatchup,
  BracketPlayoff,
  BracketRound,
} from "@/lib/leagueTypes";
import { teamLogo } from "@/lib/fotmob";
import { zhRound, zhTeam } from "@/lib/zhNames";

/**
 * 杯赛对阵图（bracket）：横向按轮次分列，每列是该轮的 all matchups。
 *
 * 服务端组件，不依赖交互 —— 页面级已经取过一次 `data/leagues`，这里只做展示。
 * 队名 / 轮次名一律走 `lib/zhNames`，上游只有英文。
 *
 * 上游结构要点（2026-11 实测欧冠 id=42 / 足总杯 id=132 / 世界杯 id=77）：
 * - `playoff.rounds[]` 是**从早到晚**的轮次：欧冠是
 *   `playoff → 1/8 → 1/4 → 1/2 → final`，足总杯是 `1 → 2 → 3 → … → final`。
 *   正赛还没打到的轮次也会给 `matchups`，但每项是空对象 `{}`（如欧冠 2026/27 的 1/4 起）；
 *   足总杯早期轮次还会按最大槽位数补齐（128 槽位里只有 40 场真实对阵）。
 *   空槽位直接跳过，整轮都空时只留一张「待定」卡。
 * - 两回合赛制：一组对阵仍是**一张卡**，`matches[]` 里放两场（`bestOf: 2`），
 *   卡面显示 `homeScore/awayScore`（= 两回合总比分），底部小字列各回合比分。
 *   注意次回合主客场互换，小字统一换算成「本组对阵主队」视角，避免看成两场独立比赛。
 * - 抽签未定（欧冠 2026/27 附加赛）：`hasTwoPossibleMatchups: true`，一组对阵的
 *   主/客各有两支可能球队（`homeTeam2`/`awayTeam2`），用「A / B」并列展示；此时
 *   `homeTeamId` 可能是 -1 这类占位负数，不能当队徽 id 用。
 * - `matches[].matchId`（旧版世界杯数据是 `matchID`）用于跳 `/match/{id}`；
 *   没有比赛 id 的卡（未抽签）不可点。
 */
export function BracketPanel({ playoff }: { playoff: BracketPlayoff }) {
  // 上游未来轮次会塞 `{}` 空 matchup，整轮都是空占位就不展示
  const rounds = (playoff.rounds ?? []).filter(
    (r): r is BracketRound => !!r && (r.matchups?.length ?? 0) > 0,
  );
  const bronze = isRenderable(playoff.bronzeFinal) ? playoff.bronzeFinal : null;
  if (!rounds.length && !bronze) return null;

  const hasTwoLeg = rounds.some((r) =>
    (r.matchups ?? []).some((m) => (m.matches?.length ?? 0) >= 2),
  );

  return (
    <div className="px-2 pb-6 pt-2 sm:px-3">
      {rounds.length > 0 && (
        <>
          <div className="mb-2 flex items-baseline justify-between px-2">
            <h2 className="fs-14 font-semibold" style={{ color: "var(--fm-ink)" }}>
              对阵图
            </h2>
            <span className="fs-14 lg:hidden" style={{ color: WEAK }}>
              左右滑动查看 →
            </span>
          </div>

          <div className="relative">
            <div className="fm-no-scrollbar overflow-x-auto">
              {/* 桌面端五列（附加赛→决赛）等分铺满，不用横向滚动；窄屏才横滑 */}
              <div className="flex min-w-max items-stretch gap-3 pb-1 lg:min-w-0">
                {rounds.map((round, i) => (
                  <RoundColumn
                    key={`${round.stage}-${i}`}
                    round={round}
                    isLast={i === rounds.length - 1}
                  />
                ))}
              </div>
            </div>
            {/* 窄屏右侧渐隐，提示还能往右滑（否则第二列被硬生生切断） */}
            <div
              className="pointer-events-none absolute inset-y-0 right-0 w-8 lg:hidden"
              style={{
                background: "linear-gradient(to left, var(--fm-card), transparent)",
              }}
            />
          </div>
        </>
      )}

      {bronze && (
        <div className="mt-5">
          <div
            className="mb-2 border-b px-2 pb-1.5 fs-14 font-semibold"
            style={{ borderColor: LINE, color: "var(--fm-ink-2)" }}
          >
            {stageLabel(bronze.stage ?? "bronze")}
          </div>
          <div className="w-[220px] px-2">
            <MatchCard matchup={bronze} isLast />
          </div>
        </div>
      )}

      {hasTwoLeg && (
        <p className="mt-3 px-2 fs-14 leading-relaxed" style={{ color: WEAK }}>
          两回合淘汰赛按总比分展示，卡片底部为各回合比分。
        </p>
      )}
    </div>
  );
}

const WEAK = "var(--fm-ink-4, var(--fm-ink-3))";
const LINE = "var(--fm-line)";

/** zhNames 里没有分数轮次（1/8、1/4…）和季军赛，这里补上 */
const STAGE_LABEL: Record<string, string> = {
  "1/32": "1/32 决赛",
  "1/16": "1/16 决赛",
  "1/8": "1/8 决赛",
  "1/4": "1/4 决赛",
  "1/2": "半决赛",
  bronze: "三四名决赛",
  "3/4": "三四名决赛",
  "third place": "三四名决赛",
};

function stageLabel(stage?: string): string {
  const raw = (stage ?? "").trim();
  if (!raw) return "轮次";
  const hit = STAGE_LABEL[raw] ?? STAGE_LABEL[raw.toLowerCase()];
  if (hit) return hit;
  // 纯数字轮次（足总杯 1/2/3…）和 final/playoff 等交给 zhRound
  const zh = zhRound(raw);
  return zh && zh !== raw ? zh : "淘汰赛";
}

function RoundColumn({ round, isLast }: { round: BracketRound; isLast: boolean }) {
  // 上游常按「赛制最大槽位数」补齐（足总杯第 1 轮 128 个槽位里只有 40 场真实对阵，
  // 其余是 `{}`），空槽位不画成一张张「待定」卡，否则页面会被撑到几千像素高。
  const all = round.matchups ?? [];
  const matchups = all.filter(isRenderable);
  const count = matchups.length > 0 ? matchups.length : all.length;
  return (
    <div className="flex min-w-[220px] shrink-0 flex-col lg:min-w-0 lg:flex-1">
      <div
        className="mb-2 flex items-baseline justify-between gap-1 border-b px-2 pb-1.5"
        style={{ borderColor: LINE }}
      >
        <span className="truncate fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
          {stageLabel(round.stage)}
        </span>
        <span className="shrink-0 fs-14 tabular-nums" style={{ color: WEAK }}>
          {count} 场
        </span>
      </div>
      <div className="flex flex-1 flex-col justify-around gap-2">
        {matchups.length > 0 ? (
          matchups.map((m, i) => (
            <MatchCard key={`${round.stage}-${i}`} matchup={m} isLast={isLast} />
          ))
        ) : (
          // 整轮都还没抽签：按该轮应有场次铺「待定」卡（最多 16 张），
          // 这样列头写的「4 场 / 2 场」和实际看到的一致。
          Array.from({ length: Math.min(count || 1, 16) }, (_, i) => (
            <MatchCard key={`empty-${i}`} matchup={{}} isLast={isLast} />
          ))
        )}
      </div>
    </div>
  );
}

/** 一组对阵（两回合也只有一张卡） */
function MatchCard({ matchup: m, isLast }: { matchup: BracketMatchup; isLast: boolean }) {
  const home = sideOf(m, "home");
  const away = sideOf(m, "away");
  const scores = resultScores(m);
  const legs = legsText(m);
  const twoLeg = (m.matches?.length ?? 0) >= 2;
  const href = matchHref(m);
  const empty = !m.homeTeam && !m.awayTeam && !m.homeTeamId && !m.awayTeamId;

  const body = empty ? (
    <div className="py-2.5 text-center fs-14" style={{ color: WEAK }}>
      待定
    </div>
  ) : (
    <>
      {twoLeg && (
        <div
          className="mb-1 flex items-center justify-between fs-14 leading-none"
          style={{ color: WEAK }}
        >
          <span>两回合</span>
          <span>总比分</span>
        </div>
      )}
      <TeamRow
        name={home.name}
        logoId={home.id}
        score={scores ? scores[0] : null}
        winner={isWinner(m, "home")}
      />
      <div className="my-1.5 h-px" style={{ background: "var(--fm-line-soft)" }} />
      <TeamRow
        name={away.name}
        logoId={away.id}
        score={scores ? scores[1] : null}
        winner={isWinner(m, "away")}
      />
      {legs && (
        <div
          className="mt-1.5 border-t pt-1 fs-14 leading-snug tabular-nums"
          style={{ borderColor: "var(--fm-line-soft)", color: WEAK }}
        >
          {legs}
        </div>
      )}
    </>
  );

  const cls =
    "fm-card block rounded-[10px] border px-2.5 py-2 transition-colors hover:bg-[var(--fm-hover)]";
  const style = { borderColor: LINE } as const;

  return (
    <div className="relative">
      {href ? (
        <Link href={href} className={cls} style={style} title={linkTitle(home.name, away.name)}>
          {body}
        </Link>
      ) : (
        <div className={cls} style={style}>
          {body}
        </div>
      )}
      {!isLast && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-full top-1/2 h-px w-3 -translate-y-1/2"
          style={{ background: LINE }}
        />
      )}
    </div>
  );
}

function TeamRow({
  name,
  logoId,
  score,
  winner,
}: {
  name: string;
  logoId?: number;
  score: number | null;
  winner: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5">
      {logoId ? (
        <img src={teamLogo(logoId)} alt="" width={18} height={18} className="h-[18px] w-[18px] shrink-0 object-contain" />
      ) : (
        <span aria-hidden className="h-[18px] w-[18px] shrink-0" />
      )}
      <span
        className="min-w-0 flex-1 truncate fs-14 leading-tight"
        style={{
          color: winner ? "var(--fm-ink)" : "var(--fm-ink-2)",
          fontWeight: winner ? 700 : 600,
        }}
        title={name}
      >
        {name}
      </span>
      {score === null ? (
        <span className="shrink-0 fs-14" style={{ color: WEAK }}>
          待定
        </span>
      ) : (
        <span
          className="shrink-0 fs-14 font-semibold tabular-nums"
          style={{ color: winner ? "var(--color-brand)" : "var(--fm-ink)" }}
        >
          {score}
        </span>
      )}
    </div>
  );
}

/* ------------------------------- 数据整理 ------------------------------- */

const isRenderable = (m?: BracketMatchup | null): m is BracketMatchup =>
  !!m &&
  !!(
    m.homeTeam ||
    m.awayTeam ||
    m.homeTeamId ||
    m.awayTeamId ||
    (m.matches?.length ?? 0) > 0
  );

function sideOf(
  m: BracketMatchup,
  side: "home" | "away",
): { id?: number; name: string } {
  const primaryRaw = (side === "home" ? m.homeTeam : m.awayTeam)?.trim() ?? "";
  const altRaw = (side === "home" ? m.homeTeam2 : m.awayTeam2)?.trim() ?? "";
  const idRaw = side === "home" ? m.homeTeamId : m.awayTeamId;
  const id = typeof idRaw === "number" && idRaw > 0 ? idRaw : undefined;

  if (!primaryRaw) return { id, name: "待定" };
  // 欧洲杯/美洲杯未来轮次会拿抽签占位符当队名（"1B"、"3ADEF"、"Winner EF 3"），
  // 这些不是真队名，中文界面统一显示「待定」
  if (isPlaceholderTeam(primaryRaw)) return { id: undefined, name: "待定" };

  const primary = zhTeam(primaryRaw);
  // 抽签未定时同侧还有另一支可能球队；已定或上游本身用 "A/B" 拼好时不再追加
  const alt =
    m.hasTwoPossibleMatchups &&
    altRaw &&
    !isPlaceholderTeam(altRaw) &&
    !primaryRaw.includes("/") &&
    !altRaw.includes("/")
      ? zhTeam(altRaw)
      : "";
  return { id, name: alt ? `${primary} / ${alt}` : primary };
}

/** 抽签占位符（不是真实队名） */
function isPlaceholderTeam(name: string): boolean {
  return /^\d+[A-Z]+$/.test(name) || /^Winner\b/i.test(name);
}

/** 比分：优先整组比分（两回合时 = 总比分），其次 aggregatedResult，最后按回合累加 */
function resultScores(m: BracketMatchup): [number, number] | null {
  if (typeof m.homeScore === "number" && typeof m.awayScore === "number") {
    return [m.homeScore, m.awayScore];
  }
  const agg = m.aggregatedResult;
  if (
    (m.matches?.length ?? 0) > 0 &&
    agg &&
    typeof agg.homeScore === "number" &&
    typeof agg.awayScore === "number"
  ) {
    return [agg.homeScore, agg.awayScore];
  }
  const legs = m.matches ?? [];
  if (!legs.length) return null;
  let home = 0;
  let away = 0;
  for (const leg of legs) {
    const legHome = legScore(leg, "home");
    const legAway = legScore(leg, "away");
    if (legHome === null || legAway === null) return null;
    const flip = isFlippedLeg(m, leg);
    home += flip ? legAway : legHome;
    away += flip ? legHome : legAway;
  }
  return [home, away];
}

/** 两回合各场比分，统一换算成「本组对阵主队」视角：首回合 2-1 · 次回合 1-3 */
function legsText(m: BracketMatchup): string | null {
  const legs = (m.matches ?? []).filter((leg) => leg && matchIdOf(leg) !== undefined);
  if (legs.length < 2) return null;
  const parts: string[] = [];
  for (let i = 0; i < 2; i += 1) {
    const leg = legs[i];
    const legHome = legScore(leg, "home");
    const legAway = legScore(leg, "away");
    if (legHome === null || legAway === null) return null;
    const [h, a] = isFlippedLeg(m, leg) ? [legAway, legHome] : [legHome, legAway];
    parts.push(`${i === 0 ? "首回合" : "次回合"} ${h}-${a}`);
  }
  return parts.join(" · ");
}

/** 次回合主客场互换 */
function isFlippedLeg(m: BracketMatchup, leg: BracketMatch): boolean {
  const legHomeId = legId(leg, "home");
  return (
    typeof legHomeId === "number" &&
    typeof m.homeTeamId === "number" &&
    legHomeId !== m.homeTeamId
  );
}

function legScore(leg: BracketMatch, side: "home" | "away"): number | null {
  const nested = side === "home" ? leg.home?.score : leg.away?.score;
  if (typeof nested === "number") return nested;
  const flat = side === "home" ? leg.homeScore : leg.awayScore;
  return typeof flat === "number" ? flat : null;
}

function legId(leg: BracketMatch, side: "home" | "away"): number | undefined {
  const nested = side === "home" ? leg.home?.id : leg.away?.id;
  if (typeof nested === "number") return nested;
  const flat = side === "home" ? leg.homeTeamID : leg.awayTeamID;
  return typeof flat === "number" ? flat : undefined;
}

function matchIdOf(leg: BracketMatch): number | undefined {
  const id = leg.matchId ?? leg.matchID;
  return typeof id === "number" && id > 0 ? id : undefined;
}

/** 卡面可点：有比赛就跳第一场（两回合时为首回合） */
function matchHref(m: BracketMatchup): string | undefined {
  for (const leg of m.matches ?? []) {
    const id = matchIdOf(leg);
    if (id !== undefined) return `/match/${id}`;
  }
  return undefined;
}

function isWinner(m: BracketMatchup, side: "home" | "away"): boolean {
  const id = side === "home" ? m.homeTeamId : m.awayTeamId;
  return typeof m.winner === "number" && typeof id === "number" && m.winner === id;
}

function linkTitle(home: string, away: string): string {
  return `${home} vs ${away} — 比赛详情`;
}
