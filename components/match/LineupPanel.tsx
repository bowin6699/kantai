"use client";

import { zhExpectedReturn } from "@/lib/zhReturn";
import { useState } from "react";
import type { MatchLineup, Shot, TeamLineup } from "@/lib/matchTypes";
import { useI18n } from "@/lib/i18n";
import { zhTeam } from "@/lib/zhNames";
import { zhPlayer } from "@/lib/zhPlayers";
import { LineupPitch, type PitchMode } from "./LineupPitch";
import { ratingBg } from "@/components/team/rating";

// 评分块：底色走全站共用的 ratingBg()（--fm-rate-8/7/6/5），无评分 --fm-rate-none；字色统一 --fm-rate-ink
const ratingColor = (r?: number | null): React.CSSProperties => ({
  background: r === null || r === undefined ? "var(--fm-rate-none)" : ratingBg(r),
  color: "var(--fm-rate-ink)",
});

export function LineupPanel({ lineup }: { lineup: MatchLineup }) {
  const { t, lang } = useI18n();
  const [mode, setMode] = useState<PitchMode>("vertical");
  const home = lineup.homeTeam;
  const away = lineup.awayTeam;

  return (
    <div>
      {/* team summary */}
      <div className="grid grid-cols-2 gap-2 px-3 pt-3">
        {[home, away].map((team) => (
          <TeamSummary key={team.id} team={team} align={team.id === home.id ? "left" : "right"} />
        ))}
      </div>

      {/* pitch + orientation switch */}
      <div className="flex items-center justify-between px-3 pb-2 pt-3">
        <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
          首发阵容
        </span>
        {/* 分段切换：不再 overflow-hidden（会裁掉按钮的纵向命中扩展），按钮自身是胶囊 */}
        <div
          role="group"
          aria-label="球场方向"
          className="flex rounded-full p-1"
          style={{ background: "var(--fm-hover)" }}
        >
          {(["vertical", "horizontal"] as PitchMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className="fm-hit-y inline-flex h-6 items-center rounded-full px-3 fs-14 font-semibold transition-colors"
              style={{
                background: mode === m ? "var(--blue)" : "transparent",
                color: mode === m ? "var(--fm-on-accent)" : "var(--fm-ink-3)",
              }}
            >
              {m === "vertical" ? "纵向" : "横向"}
            </button>
          ))}
        </div>
      </div>

      {/* 球场 + 球员节点 + 评分图例：渲染全部下沉到 LineupPitch（样式见 lineupPitch.css，lp- 前缀） */}
      <div className="px-3">
        <LineupPitch home={home} away={away} mode={mode} />
      </div>

      <div className="mt-2 flex items-center justify-between px-4 fs-14 font-semibold">
        <span style={{ color: "var(--fm-ink-2)" }}>
          {zhTeam(home.name, lang)} <span style={{ color: "var(--fm-ink-4)" }}>{home.formation}</span>
        </span>
        <span style={{ color: "var(--fm-ink-2)" }}>
          <span style={{ color: "var(--fm-ink-4)" }}>{away.formation}</span> {zhTeam(away.name, lang)}
        </span>
      </div>

      {/* bench */}
      <div className="mt-3 px-3 pb-1">
        <div className="mb-2 fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
          {lang === "zh" ? "替补席" : "Bench"}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-0">
          <div className="sm:pr-3 sm:border-r" style={{ borderColor: "var(--fm-line)" }}>
            <Bench team={home} />
          </div>
          <div className="sm:pl-3">
            <Bench team={away} />
          </div>
        </div>
      </div>

      {/* unavailable + coach */}
      <div className="mt-3 grid grid-cols-1 gap-3 px-3 pb-4 sm:grid-cols-2">
        {[home, away].map((team) => (
          <div key={team.id}>
            {team.coach && (
              <div className="flex items-center gap-2 py-1">
                <span
                  aria-hidden
                  className="grid size-5 place-items-center rounded-full fs-14 font-semibold"
                  style={{ background: "var(--fm-hover)", color: "var(--fm-ink-3)" }}
                >
                  C
                </span>
                <span className="truncate fs-14 font-semibold">{zhPlayer(team.coach.name, lang)}</span>
                <span className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
                  {t("coach")}
                </span>
              </div>
            )}
            {!!team.unavailable?.length && (
              <>
                <div className="mt-2 fs-14 font-semibold uppercase" style={{ color: "var(--fm-ink-4)" }}>
                  缺阵
                </div>
                {team.unavailable.slice(0, 5).map((p) => (
                  <div key={p.id} className="flex items-center gap-2 py-1">
                    <span aria-hidden className="fs-14" style={{ color: "var(--fm-red-text)" }}>
                      ✚
                    </span>
                    <span className="truncate fs-14" style={{ color: "var(--fm-ink-3)" }}>
                      {zhPlayer(p.name, lang)}
                    </span>
                    <span className="ml-auto shrink-0 fs-14" style={{ color: "var(--fm-ink-4)" }}>
                      {zhExpectedReturn(p.unavailability?.expectedReturn, lang)}
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function TeamSummary({ team, align }: { team: TeamLineup; align: "left" | "right" }) {
  const { lang } = useI18n();
  const value = team.totalStarterMarketValue ?? 0;
  const fmt = (v: number) =>
    v >= 1_000_000_000
      ? `${(v / 1_000_000_000).toFixed(2)}B`
      : v >= 1_000_000
        ? `${(v / 1_000_000).toFixed(1)}M`
        : v >= 1000
          ? `${(v / 1000).toFixed(0)}K`
          : `${v}`;

  return (
    <div
      className="rounded-sm px-3 py-2"
      style={{ background: "var(--fm-hover)", textAlign: align }}
    >
      <div className="truncate fs-14 font-semibold">{zhTeam(team.name, lang)}</div>
      {/* hover 底上的次级文字用 ink-3（ink-4 只放白卡 / 页底 / surface-2） */}
      <div
        className={`mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 fs-14${align === "right" ? " justify-end" : ""}`}
        style={{ color: "var(--fm-ink-3)" }}
      >
        {team.averageStarterAge ? (
          <span>
            {lang === "zh" ? "均龄" : "Avg"} {team.averageStarterAge}
          </span>
        ) : null}
        {value ? <span>€{fmt(value)}</span> : null}
        {team.rating ? (
          <span
            className="rounded-sm px-1 font-semibold tabular-nums"
            style={ratingColor(team.rating)}
          >
            {team.rating.toFixed(1)}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Bench({ team }: { team: TeamLineup }) {
  const { lang } = useI18n();
  if (!team.subs?.length)
    return <div className="fs-14" style={{ color: "var(--fm-ink-4)" }}>—</div>;

  return (
    <div>
      <div
        className="mb-1 flex items-center justify-between fs-14 font-semibold"
        style={{ color: "var(--fm-ink-4)" }}
      >
        <span className="truncate">{zhTeam(team.name, lang)}</span>
        <span>{team.subs.length}</span>
      </div>
      {team.subs.map((p) => {
        const se = (p.performance as { substitutionEvents?: { time: number; type: string }[] } | undefined)
          ?.substitutionEvents;
        const inEv = se?.find((x) => x.type === "subIn");
        const outEv = se?.find((x) => x.type === "subOut");
        const r = p.performance?.rating;

        return (
          <div key={p.id} className="hv-line relative rounded-sm">
            <div data-zoom-inner className="flex items-center gap-2 px-1 py-1">
            <span
              className="w-4 shrink-0 text-right fs-14 font-semibold tabular-nums"
              style={{ color: "var(--fm-ink-4)" }}
            >
              {p.shirtNumber}
            </span>
            <span className="min-w-0 flex-1 truncate fs-14">{zhPlayer(p.name, lang)}</span>
            {inEv && (
              <span
                className="shrink-0 rounded-sm px-1 fs-14 font-semibold tabular-nums"
                style={{ background: "var(--blue)", color: "var(--fm-on-accent)" }}
                title={lang === "zh" ? "替补登场" : "Subbed in"}
              >
                ↑{inEv.time}&apos;
              </span>
            )}
            {outEv && (
              <span
                className="shrink-0 rounded-sm px-1 fs-14 font-semibold tabular-nums"
                style={{ background: "var(--fm-red)", color: "var(--fm-on-solid)" }}
                title={lang === "zh" ? "被换下" : "Subbed out"}
              >
                ↓{outEv.time}&apos;
              </span>
            )}
            {r ? (
              <span
                className="shrink-0 rounded-sm px-1 fs-14 font-semibold tabular-nums"
                style={ratingColor(r)}
              >
                {r.toFixed(1)}
              </span>
            ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------- shot map ------------------------------- */

export function ShotMap({
  shots,
  homeId,
  awayId,
  homeName,
  awayName,
}: {
  shots: Shot[];
  homeId: number;
  awayId: number;
  homeName: string;
  awayName: string;
}) {
  const { t, lang } = useI18n();
  if (!shots?.length) return null;

  const goals = shots.filter((s) => s.eventType === "Goal").length;
  const xg = shots.reduce((n, s) => n + (s.expectedGoals ?? 0), 0);

  // 读屏摘要（HIG M5）：点位图本身只有颜色深浅区分主客，这里按队给出射门 / 进球 / xG。
  // 分队口径与下方落点一致：teamId === homeId 为主队，其余算客队
  const side = (home: boolean) => {
    const list = shots.filter((s) => (s.teamId === homeId) === home);
    return {
      n: list.length,
      g: list.filter((s) => s.eventType === "Goal").length,
      xg: list.reduce((n, s) => n + (s.expectedGoals ?? 0), 0).toFixed(2),
    };
  };
  const hm = side(true);
  const aw = side(false);
  const summary =
    lang === "en"
      ? `${t("shotmap")}: ${homeName} ${hm.n} shots, ${hm.g} goals, xG ${hm.xg}; ${awayName} ${aw.n} shots, ${aw.g} goals, xG ${aw.xg}`
      : `${t("shotmap")}：${homeName} ${hm.n} 次射门、${hm.g} 球、xG ${hm.xg}；${awayName} ${aw.n} 次射门、${aw.g} 球、xG ${aw.xg}`;

  return (
    <div className="px-3 pb-3 pt-2">
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
          {t("shotmap")}
        </span>
        <span className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
          {shots.length} 射门 · {goals} 进球 · xG {xg.toFixed(2)}
        </span>
      </div>

      {/* 草色/场线与阵容球场共用 --pitch-* 令牌，射门点用 --hero-ink（草地上的白） */}
      <div className="relative w-full overflow-hidden rounded-md" style={{ background: "var(--pitch-grass)" }}>
        <svg viewBox="0 0 105 68" className="block h-auto w-full" role="img" aria-label={summary}>
          {/* 草皮底色 + 交替亮条纹 */}
          <rect x={0} y={0} width={105} height={68} fill="var(--pitch-grass)" />
          {Array.from({ length: 6 }, (_, i) => (
            <rect
              key={i}
              x={(i * 2 * 105) / 12}
              y={0}
              width={105 / 12}
              height={68}
              fill="var(--hero-ink)"
              fillOpacity={0.04}
            />
          ))}
          {/* 白线：外框、中线、中圈、两侧禁区/球门区/球门，左右完全对称 */}
          <g
            fill="none"
            stroke="var(--pitch-line-strong)"
            strokeWidth={0.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x={0.4} y={0.4} width={104.2} height={67.2} />
            <line x1={52.5} y1={0.4} x2={52.5} y2={67.6} />
            <circle cx={52.5} cy={34} r={9.15} />
            <rect x={0.4} y={(68 - 40.32) / 2} width={16.5} height={40.32} />
            <rect x={0.4} y={(68 - 18.32) / 2} width={5.5} height={18.32} />
            <rect x={88.1} y={(68 - 40.32) / 2} width={16.5} height={40.32} />
            <rect x={99.1} y={(68 - 18.32) / 2} width={5.5} height={18.32} />
            <rect x={0} y={(68 - 7.32) / 2} width={1.2} height={7.32} />
            <rect x={103.8} y={(68 - 7.32) / 2} width={1.2} height={7.32} />
            <path d="M16.9 25.4 A9.15 9.15 0 0 1 16.9 42.6" />
            <path d="M88.1 42.6 A9.15 9.15 0 0 1 88.1 25.4" />
            <circle cx={52.5} cy={34} r={0.45} fill="var(--pitch-line-strong)" />
            <circle cx={11} cy={34} r={0.4} fill="var(--pitch-line-strong)" />
            <circle cx={94} cy={34} r={0.4} fill="var(--pitch-line-strong)" />
          </g>
          {/* 射门点：主队向右攻、客队向左攻，目标球门在两侧。
              上游 x/y 本身就是标准球场的米制坐标（x 沿进攻方向 0→105，
              双方都接近所攻球门），不是 0–100 的百分比：
              主队 1:1 落点，客队做 180° 旋转镜像（x、y 同时翻）。
              旧代码 (x/100)*105 会把 x>100 裁到右边线、(y/100)*68 把整块压到
              上半区，客队 100-x 还会出负数被 clamp 到门线 x=1。 */}
          {shots.map((s) => {
            const isHome = s.teamId === homeId;
            const px = isHome ? s.x : 105 - s.x;
            const py = isHome ? s.y : 68 - s.y;
            const goal = s.eventType === "Goal";
            const xgv = s.expectedGoals ?? 0.1;
            // 半径单位同球场（米）：进球白点 0.9–1.6、普通射门 0.6–0.9，
            // 高 xG 也封顶（旧公式最大 2.4m 会盖住相邻点、禁区糊成一坨）。
            const r = goal
              ? 0.9 + Math.min(xgv * 1.2, 0.7)
              : 0.6 + Math.min(xgv * 1.1, 0.3);
            return (
              <circle
                key={s.id}
                className="shot-dot"
                cx={Math.min(104.2, Math.max(0.8, px))}
                cy={Math.min(67.2, Math.max(0.8, py))}
                r={r}
                fill="var(--hero-ink)"
                fillOpacity={goal ? 1 : isHome ? 0.7 : 0.35}
                stroke="var(--hero-ink)"
                strokeOpacity={goal ? 1 : 0.53}
                strokeWidth={0.18}
              >
                <title>{`${zhPlayer(s.playerName, lang)} ${s.min}'${s.expectedGoals ? ` · xG ${s.expectedGoals.toFixed(2)}` : ""}`}</title>
              </circle>
            );
          })}
        </svg>
      </div>

      <div className="mt-2 flex items-center justify-between fs-14" style={{ color: "var(--fm-ink-4)" }}>
        <span>{homeName} →</span>
        <span>← {awayName}</span>
      </div>
    </div>
  );
}
