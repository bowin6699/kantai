import { zhExpectedReturn } from "@/lib/zhReturn";
import Link from "next/link";
import { RecentRow } from "./RecentRow";
import { SectionTitle, Stack } from "./ui";
import {
  KEY_STAT_ALIAS,
  KEY_STAT_ORDER,
  KEY_STAT_ORDER_GK,
  KEY_STAT_ZH,
  STAT_ZH,
  injuryZh,
  money,
  monthDay,
  posZh,
} from "./labels";
import type { KeyStatValue, PlayerDataExt, PositionOccurrence } from "./types";
import { zhLeague } from "@/lib/zhNames";

/**
 * 技术特点。优先按 `key` 查（上游的两组 traits 用了不同词表）：
 * 场上球员 6 个 key，门将 6 个 key（`keeper_sweeper_actions` 等）。
 */
const TRAIT_ZH: Record<string, string> = {
  chances_created: "创造机会",
  aerials_won: "争顶",
  defensive_actions: "防守动作",
  goals: "进球",
  shot_attempts: "射门",
  touches: "触球",
  keeper_sweeper_actions: "出击解围",
  goals_conceded: "失球",
  save_percentage: "扑救成功率",
  keeper_high_claim: "高空球拦截",
  clean_sheet: "零封",
  long_ball_succeeeded_accuracy: "长传成功率",
  /* 兜底：万一上游改成只给 title */
  "Chances created": "创造机会",
  "Aerial duels": "争顶",
  "Defensive actions": "防守动作",
  Goals: "进球",
  "Shot attempts": "射门",
  Touches: "触球",
  "Sweeper actions": "出击解围",
  "Goals conceded": "失球",
  "Save percentage": "扑救成功率",
  "High claims": "高空球拦截",
  "Clean sheets": "零封",
  "Long ball percentage": "长传成功率",
};

/* ------------------------------- 关键数据 -------------------------------- */

function keyStatValue(id: string, v: KeyStatValue): string {
  const raw = v.value;
  if (raw === undefined || raw === null || raw === "") return "—";
  if (id === "rating") {
    const n = Number(raw);
    return Number.isFinite(n) ? n.toFixed(2) : String(raw);
  }
  if (id === "minutes_played") return `${raw}′`;
  return String(raw);
}

function KeyStats({ p }: { p: PlayerDataExt }) {
  const stats = p.mainLeague?.stats ?? [];
  if (stats.length === 0) return null;

  const map = new Map<string, KeyStatValue>();
  for (const s of stats) {
    if (!s.localizedTitleId) continue;
    map.set(KEY_STAT_ALIAS[s.localizedTitleId] ?? s.localizedTitleId, s);
  }
  const isKeeper = map.has("goals_conceded") || map.has("saved_penalties");
  const order = isKeeper ? KEY_STAT_ORDER_GK : KEY_STAT_ORDER;
  const cells = order
    .map((k) => ({ id: k, stat: map.get(k) }))
    .filter((c): c is { id: string; stat: KeyStatValue } => Boolean(c.stat));

  if (cells.length === 0) return null;

  const season = p.mainLeague?.season ?? "";
  const league = zhLeague(p.mainLeague?.leagueName ?? "");
  const title = [season, league].filter(Boolean).join(" · ");

  return (
    <section data-p8="key-stats">
      <SectionTitle>{title || "关键数据"}</SectionTitle>
      <div className="grid grid-cols-4 gap-y-2.5 px-4 pb-3 pt-0.5">
        {cells.map((c) => (
          <div key={c.id} data-p8-item>
            <p className="fs-14 leading-tight" style={{ color: "var(--fm-ink-4)" }}>
              {KEY_STAT_ZH[c.id] ?? c.id}
            </p>
            <p className="mt-0.5 fs-16 font-semibold leading-tight tabular-nums">
              {keyStatValue(c.id, c.stat)}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------- 位置分布 -------------------------------- */

function Positions({ p }: { p: PlayerDataExt }) {
  const raw =
    (p.positionDescription as { positions?: PositionOccurrence[] } | undefined)?.positions ?? [];
  const items = raw
    .map((x) => ({
      label: x.strPos?.label ?? x.strPosShort?.label ?? "",
      count: x.occurences ?? x.occurrences ?? 0,
      main: Boolean(x.isMainPosition),
    }))
    .filter((x) => x.label && x.count > 0)
    .sort((a, b) => b.count - a.count);

  const total = items.reduce((a, b) => a + b.count, 0);
  // 只有一条（如门将「门将 21」）说明不了分布，不渲染
  if (items.length < 2 || total <= 1) return null;

  const rows =
    items.length > 4
      ? [
          ...items.slice(0, 4),
          {
            label: "其他",
            count: items.slice(4).reduce((a, b) => a + b.count, 0),
            main: false,
          },
        ]
      : items;

  return (
    <section data-p8="positions">
      <SectionTitle>位置分布</SectionTitle>
      <div className="space-y-1.5 px-4 pb-3 pt-0.5">
        {rows.map((r) => (
          <div key={r.label} data-p8-item className="flex items-center gap-2">
            <span
              className="w-[64px] shrink-0 whitespace-nowrap fs-14"
              style={{ color: "var(--fm-ink-2)" }}
              title={posZh(r.label)}
            >
              {posZh(r.label)}
            </span>
            <span
              className="relative h-[4px] min-w-0 flex-1 overflow-hidden rounded-full"
              style={{ background: "var(--fm-line-soft)" }}
            >
              <span
                className="absolute inset-y-0 left-0 rounded-full"
                style={{
                  width: `${Math.round((r.count / total) * 100)}%`,
                  background: "var(--color-brand)",
                  opacity: r.main ? 1 : 0.45,
                }}
              />
            </span>
            <span
              className="w-[18px] shrink-0 text-right fs-14 font-semibold tabular-nums"
              style={{ color: "var(--fm-ink-3)" }}
            >
              {r.count}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/* -------------------------------- 伤病条 --------------------------------- */

function InjuryBar({ p }: { p: PlayerDataExt }) {
  const inj = p.injuryInformation;
  if (!inj?.name) return null;
  const back = inj.expectedReturn?.expectedReturnFallback;
  const updated = monthDay(inj.lastUpdated?.utcTime);

  return (
    <div data-p8="injury" className="px-4 py-2.5">
      <div
        className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[7px] px-2.5 py-2"
        style={{ background: "var(--fm-hover)" }}
      >
        <span
          className="h-[6px] w-[6px] shrink-0 rounded-full"
          style={{ background: "var(--color-live)" }}
        />
        <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
          {injuryZh(inj.name)}
        </span>
        {back ? (
          <span className="shrink-0 fs-14" style={{ color: "var(--fm-ink-2)" }}>
            预计 {zhExpectedReturn(back)}
          </span>
        ) : null}
        {updated ? (
          <span className="shrink-0 fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
            更新于 {updated}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------ 身价迷你走势 ------------------------------ */

function MvSpark({ p, playerId }: { p: PlayerDataExt; playerId: string | number }) {
  const all = (p.marketValues?.values ?? []).filter((v) => typeof v.value === "number");
  if (all.length < 2) return null;

  const tail = all.slice(-12);
  const values = tail.map((v) => v.value as number);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * 100;
      const y = 38 - ((v - min) / span) * 34;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");

  const current = all[all.length - 1].value as number;
  const peak = all.reduce((a, b) => ((b.value as number) > (a.value as number) ? b : a), all[0])
    .value as number;

  return (
    <Link
      data-p8="mv-spark"
      href={`/players/${playerId}/career`}
      className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--fm-hover)] hv"
    >
      <span className="w-[52px] shrink-0 fs-14" style={{ color: "var(--fm-ink-4)" }}>
        身价
      </span>
      <svg
        className="h-10 min-w-0 flex-1"
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        aria-hidden
      >
        <polyline
          points={points}
          fill="none"
          stroke="var(--color-brand)"
          strokeWidth={1.6}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span className="shrink-0 text-right">
        <span className="block fs-14 font-semibold leading-tight tabular-nums">
          {money(current)}
        </span>
        <span
          className="block fs-14 leading-tight tabular-nums"
          style={{ color: "var(--fm-ink-4)" }}
        >
          峰值 {money(peak)}
        </span>
      </span>
    </Link>
  );
}

/* --------------------------------- 技术特点 ------------------------------- */

function Traits({ p }: { p: PlayerDataExt }) {
  const traits = (p.traits?.items ?? []).filter(
    (t): t is { key?: string; title: string; value: number } =>
      typeof t.value === "number" && t.value > 0,
  );
  if (traits.length === 0) return null;

  return (
    <section>
      <SectionTitle>
        技术特点
        <span className="ml-1.5 font-normal" style={{ color: "var(--fm-ink-4)" }}>
          与同位置球员对比
        </span>
      </SectionTitle>
      <div className="flex flex-wrap gap-1.5 px-4 pb-2.5">
        {traits.map((t, i) => (
          <span
            key={t.key ?? i}
            className="flex items-center gap-1.5 rounded-full px-2 py-[3px] fs-14"
            style={{ background: "var(--fm-hover)", color: "var(--fm-ink-2)" }}
          >
            <span className="font-semibold">
              {TRAIT_ZH[t.key ?? ""] ?? TRAIT_ZH[t.title ?? ""] ?? STAT_ZH[t.key ?? ""] ?? t.title}
            </span>
            <span className="font-semibold tabular-nums" style={{ color: "var(--color-brand)" }}>
              {Math.round(t.value * 100)}
            </span>
          </span>
        ))}
      </div>
    </section>
  );
}

/* --------------------------------- 概览 ---------------------------------- */

export function OverviewPanel({ p, playerId }: { p: PlayerDataExt; playerId: string | number }) {
  const all = p.recentMatches ?? [];
  const recent = all.slice(0, 5);

  return (
    <div data-p8="overview">
      <Stack>
        <KeyStats p={p} />
        <Positions p={p} />
        <InjuryBar p={p} />
        <MvSpark p={p} playerId={playerId} />
        <section>
          <SectionTitle>近期比赛</SectionTitle>
          {recent.length === 0 ? (
            <p className="px-4 py-8 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
              暂无比赛记录
            </p>
          ) : (
            <div className="pb-1">
              {recent.map((m, i) => (
                <RecentRow key={m.id ?? i} m={m} />
              ))}
            </div>
          )}
          {all.length > 0 ? (
            <div className="px-4 pb-3 pt-1.5">
              <Link
                href={`/players/${playerId}/matches`}
                className="fs-14 font-semibold transition-opacity hover:opacity-70"
                style={{ color: "var(--color-brand)" }}
              >
                全部 {all.length} 场比赛 →
              </Link>
            </div>
          ) : null}
        </section>
        <Traits p={p} />
      </Stack>
    </div>
  );
}
