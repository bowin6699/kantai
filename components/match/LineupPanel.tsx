"use client";

import { zhExpectedReturn } from "@/lib/zhReturn";
import { useState } from "react";
import type { MatchLineup, Shot, TeamLineup } from "@/lib/matchTypes";
import { useI18n } from "@/lib/i18n";
import { zhTeam } from "@/lib/zhNames";
import { zhPlayer } from "@/lib/zhPlayers";
import { LineupPitch, type PitchMode } from "./LineupPitch";

const ratingColor = (r?: number | null): React.CSSProperties => {
  if (r === null || r === undefined)
    return { background: "var(--fm-ink-4)", color: "var(--fm-rate-ink)" };
  const background =
    r >= 8
      ? "var(--fm-rate-8)"
      : r >= 7
        ? "var(--fm-rate-7)"
        : r >= 6
          ? "var(--fm-rate-6)"
          : "var(--fm-rate-5)";
  return { background, color: "var(--fm-rate-ink)" };
};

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
      <div className="flex items-center justify-between px-3 pb-1.5 pt-3">
        <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
          首发阵容
        </span>
        <div className="flex overflow-hidden rounded-full p-[2px]" style={{ background: "var(--fm-hover)" }}>
          {(["vertical", "horizontal"] as PitchMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className="rounded-full px-2.5 py-[3px] fs-14 font-semibold transition-colors"
              style={{
                background: mode === m ? "var(--color-brand)" : "transparent",
                color: mode === m ? "var(--fm-on-ink)" : "var(--fm-ink-3)",
              }}
            >
              {m === "vertical" ? "纵向" : "横向"}
            </button>
          ))}
        </div>
      </div>

      {/* 球场 + 球员节点 + 评分图例：渲染全部下沉到 LineupPitch（CSS Module 作用域样式） */}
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
        <div className="mb-1.5 fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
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
                  className="grid h-5 w-5 place-items-center rounded-full fs-14 font-semibold"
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
                  <div key={p.id} className="flex items-center gap-2 py-0.5">
                    <span className="fs-14" style={{ color: "var(--color-live)" }}>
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
      className="rounded-[9px] px-2.5 py-2"
      style={{ background: "var(--fm-hover)", textAlign: align }}
    >
      <div className="truncate fs-14 font-semibold">{zhTeam(team.name, lang)}</div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 fs-14" style={{ color: "var(--fm-ink-4)" }}>
        {team.averageStarterAge ? (
          <span>
            {lang === "zh" ? "均龄" : "Avg"} {team.averageStarterAge}
          </span>
        ) : null}
        {value ? <span>€{fmt(value)}</span> : null}
        {team.rating ? (
          <span
            className="rounded-[3px] px-1 font-semibold text-[var(--fm-on-ink)]"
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
          <div key={p.id} className="hv-line relative rounded-[5px]">
            <div data-zoom-inner className="flex items-center gap-1.5 px-1 py-[3px]">
            <span
              className="w-4 shrink-0 text-right fs-14 font-semibold tabular-nums"
              style={{ color: "var(--fm-ink-4)" }}
            >
              {p.shirtNumber}
            </span>
            <span className="min-w-0 flex-1 truncate fs-14">{zhPlayer(p.name, lang)}</span>
            {inEv && (
              <span
                className="shrink-0 rounded-[3px] px-1 fs-14 font-semibold text-[var(--fm-on-ink)]"
                style={{ background: "var(--color-brand)" }}
                title={lang === "zh" ? "替补登场" : "Subbed in"}
              >
                ↑{inEv.time}&apos;
              </span>
            )}
            {outEv && (
              <span
                className="shrink-0 rounded-[3px] px-1 fs-14 font-semibold text-[var(--fm-on-ink)]"
                style={{ background: "var(--color-live)" }}
                title={lang === "zh" ? "被换下" : "Subbed out"}
              >
                ↓{outEv.time}&apos;
              </span>
            )}
            {r ? (
              <span
                className="shrink-0 rounded-[3px] px-1 fs-14 font-semibold text-[var(--fm-on-ink)]"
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

      <div className="relative w-full overflow-hidden rounded-[10px]" style={{ background: "#0b6b3f" }}>
        <svg viewBox="0 0 105 68" className="block h-auto w-full" role="img" aria-label={t("shotmap")}>
          {/* 草皮底色 + 交替条纹 */}
          <rect x={0} y={0} width={105} height={68} fill="#0f7a4a" />
          {Array.from({ length: 6 }, (_, i) => (
            <rect key={i} x={(i * 2 * 105) / 12} y={0} width={105 / 12} height={68} fill="#0c6b40" />
          ))}
          {/* 白线：外框、中线、中圈、两侧禁区/球门区/球门，左右完全对称 */}
          <g fill="none" stroke="#ffffff" strokeWidth={0.4} strokeLinecap="round" strokeLinejoin="round">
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
            <circle cx={52.5} cy={34} r={0.45} fill="#ffffff" />
            <circle cx={11} cy={34} r={0.4} fill="#ffffff" />
            <circle cx={94} cy={34} r={0.4} fill="#ffffff" />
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
                fill={goal ? "#ffffff" : isHome ? "#ffffffb3" : "#ffffff59"}
                stroke={goal ? "#ffffff" : "#ffffff88"}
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
