"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";

/**
 * 比赛页「赛前预测」面板。
 *
 * 数据源：`GET /api/predict?matchId=…`（本地 SQLite 历史赛果自算的 Elo + 泊松混合模型）。
 * 只在比赛未开赛时给出预测；已开赛 / 已取消 / 数据不足时接口返回 `{ ok:false }`，
 * 本组件整块不渲染（不占位、不留空壳）。
 *
 * 这是统计模型，不是官方预测；面板底部固定展示「模型预测，仅供参考」。
 */

interface PredictionPayload {
  homeWin: number;
  draw: number;
  awayWin: number;
  topScorelines: { home: number; away: number; probability: number }[];
  over25: number;
  expectedGoals: { home: number; away: number };
  sampleSize: number;
}

const TEXT = {
  zh: {
    title: "赛前预测",
    badge: "Elo + 泊松",
    home: "主胜",
    draw: "平局",
    away: "客胜",
    likelyScore: "最可能比分",
    expectedGoals: "预期进球",
    over25: "大 2.5 球",
    otherScores: "其他可能比分：",
    modelNote: "模型预测，仅供参考",
    basedOn: "基于历史赛果样本：",
    matches: " 场",
  },
  en: {
    title: "Prediction",
    badge: "Elo + Poisson",
    home: "Home win",
    draw: "Draw",
    away: "Away win",
    likelyScore: "Most likely score",
    expectedGoals: "Expected goals",
    over25: "Over 2.5 goals",
    otherScores: "Other likely scores: ",
    modelNote: "Model prediction, for reference only",
    basedOn: "Based on ",
    matches: " matches",
  },
} as const;

const percent = (value: number): number => Math.round(value * 100);
const oneDecimal = (value: number): string => `${(value * 100).toFixed(1)}%`;

export function PredictionPanel({ matchId }: { matchId: string }) {
  const { lang } = useI18n();
  const [prediction, setPrediction] = useState<PredictionPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    (async () => {
      try {
        const res = await fetch(`/api/predict?matchId=${encodeURIComponent(matchId)}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; predict?: PredictionPayload };
        if (cancelled || !data.ok || !data.predict) return;
        setPrediction(data.predict);
      } catch {
        /* 未开赛 / 数据不足 / 网络失败 / 组件已卸载：保持不渲染 */
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [matchId]);

  if (!prediction) return null;

  const t = lang === "zh" ? TEXT.zh : TEXT.en;
  const outcomes = [
    { key: "home", label: t.home, value: prediction.homeWin, color: "var(--color-brand)" },
    { key: "draw", label: t.draw, value: prediction.draw, color: "var(--fm-ink-3)" },
    { key: "away", label: t.away, value: prediction.awayWin, color: "var(--fm-ink)" },
  ] as const;
  const best = prediction.topScorelines[0];
  const others = prediction.topScorelines.slice(1);

  return (
    <section
      className="border-t px-3 py-3"
      style={{ borderColor: "var(--fm-line)" }}
      data-p8="match-prediction"
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <h3 className="fs-14 font-semibold" style={{ color: "var(--fm-ink)" }}>
          {t.title}
        </h3>
        <span
          className="rounded-full px-1.5 py-0.5 fs-14 font-semibold"
          style={{ background: "var(--fm-surface-2)", color: "var(--fm-ink-3)" }}
        >
          {t.badge}
        </span>
      </div>

      {/* 胜 / 平 / 负概率 */}
      <div className="grid grid-cols-3 gap-2">
        {outcomes.map((item) => (
          <div
            key={item.key}
            className="rounded-[10px] px-2 py-2.5 text-center"
            style={{ background: "var(--fm-surface-2)" }}
          >
            <div className="fs-14 font-medium" style={{ color: "var(--fm-ink-3)" }}>
              {item.label}
            </div>
            <div
              className="mt-1 fs-20 font-semibold leading-none tabular-nums"
              style={{ color: item.color }}
            >
              {percent(item.value)}%
            </div>
          </div>
        ))}
      </div>

      {/* 三段概率条 */}
      <div
        className="mt-2.5 flex h-[0.5rem] w-full overflow-hidden rounded-full"
        style={{ background: "var(--fm-surface-2)" }}
        role="img"
        aria-label={`${percent(prediction.homeWin)}% / ${percent(prediction.draw)}% / ${percent(prediction.awayWin)}%`}
      >
        <div
          style={{ width: `${prediction.homeWin * 100}%`, background: "var(--color-brand)" }}
        />
        <div style={{ width: `${prediction.draw * 100}%`, background: "var(--fm-ink-3)" }} />
        <div style={{ width: `${prediction.awayWin * 100}%`, background: "var(--fm-ink)" }} />
      </div>

      {/* 最可能比分 / 预期进球 / 大 2.5 球 */}
      <div className="mt-2.5 grid grid-cols-3 gap-2">
        <div className="rounded-[10px] px-2 py-2" style={{ background: "var(--fm-surface-2)" }}>
          <div className="fs-14 font-medium" style={{ color: "var(--fm-ink-3)" }}>
            {t.likelyScore}
          </div>
          <div
            className="mt-1 fs-16 font-semibold leading-none tabular-nums"
            style={{ color: "var(--fm-ink)" }}
          >
            {best ? `${best.home}-${best.away}` : "—"}
          </div>
          {best && (
            <div className="mt-1 fs-14 tabular-nums" style={{ color: "var(--fm-ink-3)" }}>
              {oneDecimal(best.probability)}
            </div>
          )}
        </div>

        <div className="rounded-[10px] px-2 py-2" style={{ background: "var(--fm-surface-2)" }}>
          <div className="fs-14 font-medium" style={{ color: "var(--fm-ink-3)" }}>
            {t.expectedGoals}
          </div>
          <div
            className="mt-1 fs-16 font-semibold leading-none tabular-nums"
            style={{ color: "var(--fm-ink)" }}
          >
            {prediction.expectedGoals.home.toFixed(1)} - {prediction.expectedGoals.away.toFixed(1)}
          </div>
        </div>

        <div className="rounded-[10px] px-2 py-2" style={{ background: "var(--fm-surface-2)" }}>
          <div className="fs-14 font-medium" style={{ color: "var(--fm-ink-3)" }}>
            {t.over25}
          </div>
          <div
            className="mt-1 fs-16 font-semibold leading-none tabular-nums"
            style={{ color: "var(--fm-ink)" }}
          >
            {percent(prediction.over25)}%
          </div>
        </div>
      </div>

      {others.length > 0 && (
        <div className="mt-2 px-1 fs-14 tabular-nums" style={{ color: "var(--fm-ink-3)" }}>
          {t.otherScores}
          {others
            .map((item) => `${item.home}-${item.away} ${oneDecimal(item.probability)}`)
            .join(" · ")}
        </div>
      )}

      <div
        className="mt-2 flex flex-wrap items-center justify-between gap-1 px-1 fs-14"
        style={{ color: "var(--fm-ink-3)" }}
      >
        <span>{t.modelNote}</span>
        <span>
          {t.basedOn}
          {prediction.sampleSize}
          {t.matches}
        </span>
      </div>
    </section>
  );
}
