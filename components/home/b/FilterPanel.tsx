"use client";

import type { FmLeagueGroup } from "@/lib/fotmob";
import { zhLeague } from "@/lib/zhNames";
import { isLive } from "@/lib/format";
import { StatusTag } from "./ui";

export type Scope = "all" | "live" | "fav" | "upcoming" | "finished";

/**
 * 筛选 chips（原型 .fchip）：全部 / 直播 / 收藏 / 未赛 / 完场。
 * 「直播 / 收藏」沿用原有 liveOnly / onlyFav 语义（筛选是真状态，不是装饰）；
 * 「未赛 / 完场」是本轮新增的 phase 收窄（纯客户端过滤，不新增请求）。
 */
export function ScopeChips({
  lang,
  scope,
  onScope,
  counts,
  hasFavs,
  className = "",
}: {
  lang: string;
  scope: Scope;
  onScope: (s: Scope) => void;
  counts: Record<Scope, number>;
  hasFavs: boolean;
  className?: string;
}) {
  const items: { key: Scope; label: string; disabled?: boolean }[] = [
    { key: "all", label: lang === "zh" ? "全部" : "All" },
    { key: "live", label: lang === "zh" ? "直播" : "Live" },
    { key: "fav", label: lang === "zh" ? "收藏" : "Saved", disabled: !hasFavs },
    { key: "upcoming", label: lang === "zh" ? "未赛" : "Upcoming" },
    { key: "finished", label: lang === "zh" ? "完场" : "Finished" },
  ];
  return (
    <div role="group" aria-label={lang === "zh" ? "赛程筛选" : "Fixture filters"} className={`flex flex-wrap gap-1.5 ${className}`}>
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          data-chip=""
          aria-pressed={scope === it.key}
          disabled={it.disabled}
          onClick={() => onScope(it.key)}
          className={`fm-hit inline-flex h-6 items-center gap-1.5 rounded-[4px] border px-2 fs-12 font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
            scope === it.key
              ? "border-[var(--b-inv)] bg-[var(--b-inv)] text-[var(--b-inv-text)]"
              : "border-line bg-card text-[var(--b-text-2)] hover:bg-hover"
          }`}
        >
          {it.label}
          <span
            className={`fs-10 tabular-nums ${
              scope === it.key ? "opacity-70" : "text-[var(--b-text-3)]"
            }`}
          >
            {counts[it.key]}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * 输入源 · 赛事：全部赛事 + 各联赛（直播数 / 场次数），点一行就把赛程收窄到该联赛。
 * 计数全部从**当前已拿到的**今日赛程算，不发新请求。
 */
export function SourceList({
  lang,
  groups,
  total,
  liveTotal,
  value,
  onChange,
}: {
  lang: string;
  groups: FmLeagueGroup[];
  total: number;
  liveTotal: number;
  value: number | null;
  onChange: (id: number | null) => void;
}) {
  const row = (
    id: number | null,
    label: string,
    count: number,
    live: number,
    extra?: string,
  ) => {
    const active = value === id;
    return (
      <button
        key={id ?? "all"}
        type="button"
        aria-pressed={active}
        onClick={() => onChange(active ? null : id)}
        className={`grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-b border-line-soft px-3 py-1.5 text-left transition-colors last:border-b-0 ${
          active ? "bg-[var(--b-accent-tint)]" : "hover:bg-hover"
        }`}
      >
        <span className="min-w-0 truncate fs-12 font-semibold text-[var(--b-text)]">
          {label}
          {extra ? <span className="ml-1 fs-10 font-medium text-[var(--b-text-4)]">{extra}</span> : null}
        </span>
        <span className="flex items-center gap-1 fs-10 font-bold tabular-nums text-[var(--b-live)]">
          {live > 0 ? (
            <>
              <i aria-hidden className="fm-pulse inline-block size-1.5 rounded-full bg-[var(--b-live)]" />
              {live}
            </>
          ) : null}
        </span>
        <span className="min-w-5 text-right fs-10 font-bold tabular-nums text-[var(--b-text-3)]">
          {count}
        </span>
      </button>
    );
  };

  return (
    <div>
      {row(null, lang === "zh" ? "全部赛事" : "All competitions", total, liveTotal)}
      <div className="max-h-72 overflow-y-auto pb-1 [mask-image:linear-gradient(to_bottom,black_calc(100%-18px),transparent)]">
        {groups.map((lg) => {
          const live = lg.matches.filter((m) => isLive(m.status)).length;
          return row(
            lg.id,
            zhLeague(lg.name, lang, lg.ccode),
            lg.matches.length,
            live,
            live > 0 ? "" : "",
          );
        })}
      </div>
    </div>
  );
}

/** 状态图例：原型 .keyl（chip + 说明） */
export function StatusLegend({ lang }: { lang: string }) {
  const zh = lang === "zh";
  const items: { kind: "live" | "ht" | "ft" | "pre" | "pp"; text: string }[] = [
    { kind: "live", text: zh ? "进行中（带分钟）" : "In play (with clock)" },
    { kind: "ht", text: zh ? "中场休息" : "Half time" },
    { kind: "ft", text: zh ? "已完场" : "Full time" },
    { kind: "pre", text: zh ? "未开赛" : "Not started" },
    { kind: "pp", text: zh ? "推迟 / 取消" : "Postponed" },
  ];
  return (
    <ul className="grid gap-1.5 px-3 py-2">
      {items.map((it) => (
        <li key={it.kind} className="grid grid-cols-[64px_1fr] items-center gap-2">
          <StatusTag kind={it.kind} lamp={it.kind === "live"}>
            {it.kind === "live" ? "LIVE" : it.kind.toUpperCase()}
          </StatusTag>
          <span className="truncate fs-12 font-medium text-[var(--b-text-3)]">{it.text}</span>
        </li>
      ))}
    </ul>
  );
}
