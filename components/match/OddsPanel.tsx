"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { fmtDecimal, fmtPercent } from "@/lib/odds";

/**
 * 比赛页「赔率」面板。
 *
 * 数据源：`GET /api/odds?matchId=…`（服务端转 ESPN，FotMob 已不下发赔率）。
 * 上游给的是美式赔率，接口已换算成小数赔率并附带去水位的隐含概率。
 *
 * 降级规则：没有赔率 / 接口失败 / 比赛不在本地镜像 → 接口返回 `{ ok:false }`，
 * 本组件整块不渲染（不占位、不留空标题）。
 */

interface OddsPayload {
  home: number | null;
  draw: number | null;
  away: number | null;
  overUnder: number | null;
  over: number | null;
  under: number | null;
  provider: string;
  implied: { home: number | null; draw: number | null; away: number | null };
}

const TEXT = {
  zh: {
    title: "赔率",
    home: "主胜",
    draw: "平局",
    away: "客胜",
    overUnder: "大小球",
    over: "大",
    under: "小",
    source: "数据源",
    note: "赔率仅供参考，不构成投注建议",
  },
  en: {
    title: "Odds",
    home: "Home",
    draw: "Draw",
    away: "Away",
    overUnder: "Over/Under",
    over: "Over",
    under: "Under",
    source: "Source",
    note: "Odds are for reference only, not betting advice",
  },
} as const;

export function OddsPanel({ matchId }: { matchId: string }) {
  const { lang } = useI18n();
  const [odds, setOdds] = useState<OddsPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    (async () => {
      try {
        const res = await fetch(`/api/odds?matchId=${encodeURIComponent(matchId)}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; odds?: OddsPayload };
        if (cancelled || !data.ok || !data.odds) return;
        setOdds(data.odds);
      } catch {
        /* 无赔率 / 网络失败 / 组件已卸载：保持不渲染 */
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [matchId]);

  if (!odds) return null;

  const t = lang === "zh" ? TEXT.zh : TEXT.en;
  const hasResult = odds.home !== null || odds.draw !== null || odds.away !== null;
  const hasTotals = odds.overUnder !== null && (odds.over !== null || odds.under !== null);
  // 两边都没有内容时不渲染空壳。
  if (!hasResult && !hasTotals) return null;

  // 概率条配色与统计条 / 势头图一致：主队 --blue、平局中性灰、客队 --garnet
  const results = [
    { key: "home", label: t.home, decimal: odds.home, color: "var(--blue)" },
    { key: "draw", label: t.draw, decimal: odds.draw, color: "var(--fm-ink-4)" },
    { key: "away", label: t.away, decimal: odds.away, color: "var(--garnet)" },
  ] as const;
  const bars = results
    .map((item) => ({ ...item, percent: odds.implied?.[item.key] ?? null }))
    .filter((item) => item.percent !== null && item.percent > 0);

  return (
    <section
      className="border-t px-3 py-3"
      style={{ borderColor: "var(--fm-line)" }}
      data-p8="match-odds"
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <h3 className="fs-14 font-semibold" style={{ color: "var(--fm-ink)" }}>
          {t.title}
        </h3>
        <span
          className="inline-flex h-6 shrink-0 items-center rounded-full px-2 fs-14 font-semibold"
          style={{ background: "var(--fm-surface-2)", color: "var(--fm-ink-3)" }}
        >
          {t.source} · {odds.provider}
        </span>
      </div>

      {hasResult && (
        <>
          <div className="grid grid-cols-3 gap-2">
            {results.map((item) => (
              <div
                key={item.key}
                className="rounded-md px-2 py-2 text-center"
                style={{ background: "var(--fm-surface-2)" }}
              >
                <div className="fs-14 font-medium" style={{ color: "var(--fm-ink-3)" }}>
                  {item.label}
                </div>
                <div
                  className="mt-1 fs-20 font-semibold tabular-nums"
                  style={{ color: "var(--fm-ink)" }}
                >
                  {fmtDecimal(item.decimal)}
                </div>
              </div>
            ))}
          </div>

          {bars.length > 0 && (
            <div className="mt-3">
              <div
                className="flex h-1.5 w-full overflow-hidden rounded-full"
                style={{ background: "var(--fm-surface-2)" }}
                role="img"
                aria-label={bars
                  .map((bar) => `${bar.label} ${fmtPercent(bar.percent)}`)
                  .join(" / ")}
              >
                {bars.map((bar) => (
                  <div
                    key={bar.key}
                    style={{
                      width: `${bar.percent ?? 0}%`,
                      background: bar.color,
                    }}
                  />
                ))}
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                {results.map((item) => (
                  <span
                    key={item.key}
                    className="fs-14 font-medium tabular-nums"
                    style={{ color: "var(--fm-ink-3)" }}
                  >
                    {item.label} {fmtPercent(odds.implied?.[item.key] ?? null)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {hasTotals && (
        <div
          className="mt-3 flex items-center gap-2 rounded-md px-3 py-2"
          style={{ background: "var(--fm-card)", border: "1px solid var(--fm-line)" }}
        >
          <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink-3)" }}>
            {t.overUnder}
          </span>
          <span
            className="fs-14 font-semibold tabular-nums"
            style={{ color: "var(--fm-ink)" }}
          >
            {odds.overUnder}
          </span>
          <span
            className="ml-auto fs-14 font-medium tabular-nums"
            style={{ color: "var(--fm-ink-3)" }}
          >
            {t.over}{" "}
            <span style={{ color: "var(--fm-ink)" }}>{fmtDecimal(odds.over)}</span>
          </span>
          <span
            className="fs-14 font-medium tabular-nums"
            style={{ color: "var(--fm-ink-3)" }}
          >
            {t.under}{" "}
            <span style={{ color: "var(--fm-ink)" }}>{fmtDecimal(odds.under)}</span>
          </span>
        </div>
      )}

      <p className="mt-2 px-1 fs-14" style={{ color: "var(--fm-ink-3)" }}>
        {t.note}
      </p>
    </section>
  );
}
