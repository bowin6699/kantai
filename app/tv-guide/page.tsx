"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";
import { Tv } from "lucide-react";

import { hhmm } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { roundLabel } from "@/lib/roundLabel";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhChannel } from "@/lib/zhChannels";
import {
  TV_GROUP_LABEL,
  TV_QUICK_CODES,
  TV_REGIONS,
  TV_REGION_KEY,
  tvRegion,
  tvRegionName,
} from "@/lib/tvRegions";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState, SkeletonRows } from "@/components/ui/States";

/**
 * 上游 `data/tvguide` 用的国家码是 ISO 3166-1 alpha-2（CN/US/GB/ES…），
 * 不是 alpha-3。早期页面传的是 CHN/USA/GBR，除 CN 外全返回空，看上去像"取不到转播信息"。
 * 地区清单在 `lib/tvRegions.ts`（逐个实测有数据才收录），这里只负责展示与记忆选择。
 */
const GROUP_ORDER: { key: string; zh: string; en: string }[] = [
  { key: "asia", ...TV_GROUP_LABEL.asia },
  { key: "europe", ...TV_GROUP_LABEL.europe },
  { key: "america", ...TV_GROUP_LABEL.america },
  { key: "oceania", ...TV_GROUP_LABEL.oceania },
  { key: "africa", ...TV_GROUP_LABEL.africa },
];

interface Channel {
  name?: string;
  imageUrl?: string | null;
}

interface TvMatch {
  id: number | string;
  utcTime: string;
  home: { id?: number; name?: string };
  away: { id?: number; name?: string };
  leagueName?: string;
  leagueId?: number;
  channels?: Channel[];
  isLive?: boolean;
}

interface TvLeague {
  leagueId?: number;
  leagueName?: string;
  leagueStage?: string;
  matches?: TvMatch[];
}

type TvData = Record<string, TvLeague[]>;

function dayLabel(key: string, lang: string): string {
  const iso = `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return key;
  const today = new Date();
  const same = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (same(d, today)) return lang === "zh" ? "今天" : "Today";
  if (same(d, tomorrow)) return lang === "zh" ? "明天" : "Tomorrow";
  if (same(d, yesterday)) return lang === "zh" ? "昨天" : "Yesterday";
  return new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-GB", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(d);
}

export default function TvGuidePage() {
  const { t, lang } = useI18n();
  const dayIdBase = useId();
  const [country, setCountry] = useState("CN");
  const [data, setData] = useState<TvData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // 记住上次选的地区：国外用户不必每次重新点
    void (async () => {
      await Promise.resolve();
      const saved = window.localStorage.getItem(TV_REGION_KEY);
      if (saved && TV_REGIONS.some((r) => r.code === saved)) setCountry(saved);
    })();
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") window.localStorage.setItem(TV_REGION_KEY, country);
  }, [country]);

  useEffect(() => {
    let alive = true;
    (async () => {
      // 避免在 effect 同步阶段 setState（react-hooks/set-state-in-effect）
      await Promise.resolve();
      if (!alive) return;
      setLoading(true);
      try {
        const res = await fetch(`/api/fm/data/tvguide?country=${country}`);
        const json = (await res.json()) as TvData;
        if (alive && json && !Array.isArray(json)) setData(json);
        else if (alive) setData({});
      } catch {
        if (alive) setData({});
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [country]);

  const total = useMemo(
    () =>
      Object.values(data ?? {}).reduce(
        (n, list) => n + (Array.isArray(list) ? list.length : 0),
        0,
      ),
    [data],
  );

  const code = tvRegion(country);

  return (
    <div className="fm-page md:mt-4">
      <div className="fm-glass overflow-clip">
        <div className="px-5 pt-3">
          <h1 className="fs-16 font-semibold">{t("tvGuide")}</h1>
          <p className="mt-1 fs-14" style={{ color: "var(--fm-ink-4)" }}>
            {lang === "zh"
              ? `${code?.zh ?? country} · 按日期与联赛分组的电视/网络转播`
              : `${code?.en ?? country} · TV & streaming by date`}
          </p>
        </div>

        {/* 横向滚动容器会裁掉伪元素外扩：上下留 8px，32px 高的地区按钮命中区才能撑到 44 */}
        <div
          role="group"
          aria-label={lang === "zh" ? "选择地区" : "Choose region"}
          className="fm-no-scrollbar flex items-center gap-2 overflow-x-auto px-5 pb-3 pt-2"
        >
          {TV_QUICK_CODES.map((c) => {
            const r = tvRegion(c);
            if (!r) return null;
            return (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setCountry(c);
                  setData(null);
                }}
                aria-pressed={country === c}
                className="fm-hit inline-flex h-8 shrink-0 items-center rounded-full px-3 fs-14 font-semibold transition-colors"
                style={{
                  background: country === c ? "var(--color-brand)" : "var(--fm-hover)",
                  color: country === c ? "var(--fm-on-accent)" : "var(--fm-ink-3)",
                }}
              >
                {lang === "zh" ? r.zh : r.en}
              </button>
            );
          })}
          <Select
            value={country}
            onValueChange={(v) => {
              setCountry(v);
              setData(null);
            }}
          >
            <SelectTrigger
              size="sm"
              // combobox 的名称不取内部文字，读屏只会读「组合框」：用与可见文字一致的 aria-label
              aria-label={
                (lang === "zh" ? "更多地区" : "More regions") +
                (!TV_QUICK_CODES.includes(country) ? ` · ${tvRegionName(country, lang)}` : "")
              }
              className="fm-hit shrink-0 gap-1 rounded-full border-0 px-3 fs-14 font-semibold shadow-none [&_svg]:text-current!"
              style={{
                background: TV_QUICK_CODES.includes(country) ? "var(--fm-hover)" : "var(--color-brand)",
                color: TV_QUICK_CODES.includes(country) ? "var(--fm-ink-3)" : "var(--fm-on-accent)",
              }}
            >
              <SelectValue>
                {lang === "zh" ? "更多地区" : "More regions"}
                {!TV_QUICK_CODES.includes(country) ? ` · ${tvRegionName(country, lang)}` : ""}
              </SelectValue>
            </SelectTrigger>
            <SelectContent className="max-h-[70vh]">
              {GROUP_ORDER.map((g) => (
                <SelectGroup key={g.key}>
                  <SelectLabel>{lang === "zh" ? g.zh : g.en}</SelectLabel>
                  {TV_REGIONS.filter((r) => r.group === g.key).map((r) => (
                    <SelectItem key={r.code} value={r.code}>
                      {lang === "zh" ? r.zh : r.en}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </div>

        {loading ? (
          <SkeletonRows
            rows={6}
            height={16}
            avatar={false}
            label={lang === "zh" ? "加载中" : "Loading"}
            className="px-5"
          />
        ) : total === 0 ? (
          <EmptyState
            icon={<Tv className="size-4" aria-hidden />}
            className="py-16"
            title={lang === "zh" ? "该地区暂无转播信息" : "No broadcast info for this region"}
            hint={
              lang === "zh"
                ? "上游对该地区的转播授权数据为空，换一个国家/地区看看。"
                : "Upstream has no rights data for this region; try another country."
            }
          />
        ) : (
          <div className="fm-fade pb-2">
            {Object.entries(data ?? {}).map(([date, leagues], di) => {
              if (!Array.isArray(leagues) || leagues.length === 0) return null;
              return (
                <section key={date} aria-labelledby={`${dayIdBase}-d${di}`}>
                  <h2
                    id={`${dayIdBase}-d${di}`}
                    className="sticky top-0 z-10 px-5 pb-2 pt-3 fs-16 font-semibold"
                    style={{ background: "var(--fm-card)", color: "var(--fm-ink-4)" }}
                  >
                    {dayLabel(date, lang)}
                  </h2>
                  {leagues.map((lg, li) => {
                    /* 轮次：上游 leagueStage 既有纯数字，也有 "Group Stage - Round 5" 这类英文
                       复合串，旧模板直接套「第 … 轮」会拼出中英混排（如「第 Group Stage - Round 5 轮」）。
                       统一交给 lib/roundLabel 转中文；识别不出来就不拼，只显示赛事名。 */
                    const round = roundLabel(lg.leagueStage, lang);
                    return (
                      <div key={`${date}-${lg.leagueId ?? li}`} className="pb-1">
                        <div
                          className="px-5 pb-1 pt-2 fs-14 font-semibold"
                          style={{ color: "var(--fm-ink-3)" }}
                        >
                          {zhLeague(lg.leagueName ?? "", lang)}
                          {round ? ` · ${round}` : ""}
                        </div>
                        {/* 悬停沿用全站「外层高亮 + 内层缩放」体系：.hv-line 外层只换底色、不缩放
                           （旧写法整行 .hv 放大 1.03，行宽 ×3% 后左右各外扩十几到二十几 px，被卡片
                           overflow-clip 裁掉，最左侧开球时间就缺一截）；内层 data-zoom-inner 放大
                           1.5%，再配合行级 px-5 安全内边距，时间始终完整、行也不抖动。 */}
                        {(lg.matches ?? []).map((m) => (
                          <Link
                            key={String(m.id)}
                            href={`/match/${m.id}`}
                            className="hv-line fm-focus-inset flex min-h-row items-center px-5 py-1"
                          >
                            <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
                              <span
                                className="w-10 shrink-0 fs-14 font-semibold tabular-nums"
                                style={{ color: "var(--fm-ink-3)" }}
                              >
                                {hhmm(m.utcTime)}
                              </span>
                              <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                                {zhTeam(m.home?.name ?? "", lang)}
                                <span className="mx-1 font-normal" style={{ color: "var(--fm-ink-3)" }}>
                                  vs
                                </span>
                                {zhTeam(m.away?.name ?? "", lang)}
                              </span>
                              <span className="flex max-w-[55%] shrink-0 flex-wrap justify-end gap-1">
                                {(m.channels ?? []).slice(0, 3).map((c, ci) => (
                                  <span
                                    key={`${c.name}-${ci}`}
                                    className="inline-flex h-6 items-center rounded-full px-2 fs-14 font-semibold"
                                    style={{ background: "var(--fm-hover)", color: "var(--fm-ink-2)" }}
                                  >
                                    {zhChannel(c.name, lang)}
                                  </span>
                                ))}
                                {m.isLive ? (
                                  <span
                                    className="inline-flex h-6 items-center rounded-full px-2 fs-14 font-semibold"
                                    style={{ background: "var(--color-live)", color: "var(--fm-on-solid)" }}
                                  >
                                    LIVE
                                  </span>
                                ) : null}
                              </span>
                            </span>
                          </Link>
                        ))}
                      </div>
                    );
                  })}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}