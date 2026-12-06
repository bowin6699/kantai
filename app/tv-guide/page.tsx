"use client";

import { RightRail } from "@/components/layout/b2/RightRail";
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
import "./b-tv.css";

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

/** YYYYMMDD 键 → 等宽数字的 M/D（日期条左侧那串）。 */
function dayShort(key: string): string {
  if (key.length !== 8) return key;
  return `${Number(key.slice(4, 6))}/${key.slice(6, 8)}`;
}

export default function TvGuidePage() {
  const { t, lang } = useI18n();
  const zh = lang === "zh";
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

  /** KPI 全部取自真实数据：今日场次 / 总场次 / 频道数 / 覆盖天数。 */
  const stats = useMemo(() => {
    const now = new Date();
    const todayKey = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(
      now.getDate(),
    ).padStart(2, "0")}`;
    let matches = 0;
    let today = 0;
    let live = 0;
    let days = 0;
    const channels = new Set<string>();
    for (const [date, leagues] of Object.entries(data ?? {})) {
      if (!Array.isArray(leagues) || leagues.length === 0) continue;
      days += 1;
      for (const lg of leagues) {
        for (const m of lg.matches ?? []) {
          matches += 1;
          if (date === todayKey) today += 1;
          if (m.isLive) live += 1;
          for (const c of m.channels ?? []) if (c.name) channels.add(c.name);
        }
      }
    }
    return { matches, today, live, days, channels: channels.size };
  }, [data]);

  const code = tvRegion(country);
  const regionLabel = zh ? (code?.zh ?? country) : (code?.en ?? country);
  const quick = TV_QUICK_CODES.includes(country);

  return (
    <div className="fm-page md:mt-4 b2-page b2-tv b2-rail-page">
      <header className="b2-ph">
        <div className="b2-ph-main">
          <p className="b2-ph-kicker">
            <b>CH 06</b>
            <i aria-hidden="true">·</i>
            <span>{zh ? "电视转播" : "TV GUIDE"}</span>
            <i className="b2-tv-hide-sm" aria-hidden="true">
              ·
            </i>
            <span className="b2-tv-hide-sm">{zh ? "转播权分布" : "BROADCAST RIGHTS"}</span>
          </p>
          <h1>{t("tvGuide")}</h1>
          <p className="b2-ph-sub">
            {zh
              ? `${regionLabel} · 按日期与联赛分组的电视 / 网络转播；含北京时间（UTC+8）开球时间。`
              : `${regionLabel} · TV & streaming by date and league, with local kick-off times.`}
          </p>
        </div>

        {!loading && stats.matches > 0 ? (
          <div className="b2-ph-kpis">
            <div className="b2-ph-kpi">
              <small>{zh ? "今日" : "Today"}</small>
              <strong>
                {stats.today}
                <em>{zh ? "场" : ""}</em>
              </strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{zh ? "可看场次" : "Matches"}</small>
              <strong>
                {stats.matches}
                <em>{zh ? "场" : ""}</em>
              </strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{zh ? "频道" : "Channels"}</small>
              <strong>
                {stats.channels}
                <em>{zh ? "家" : ""}</em>
              </strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{zh ? "覆盖" : "Days"}</small>
              <strong>
                {stats.days}
                <em>{zh ? "天" : ""}</em>
              </strong>
            </div>
          </div>
        ) : null}
      </header>

      <section className="b2-tv-panel" aria-labelledby="tv-region-heading">
        <div className="b2-tv-th">
          <span className="src">REGION</span>
          <h2 id="tv-region-heading">{zh ? "转播地区 · 电视 / 网络" : "Broadcast region"}</h2>
          <span className="meta">{regionLabel}</span>
        </div>

        {/* 横向滚动容器会裁掉伪元素外扩：上下留 8px，30px 高的地区按钮命中区才能撑到 44 */}
        <div
          role="group"
          aria-label={zh ? "选择地区" : "Choose region"}
          className="b2-tv-regs fm-no-scrollbar"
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
                className="b2-tv-reg fm-hit"
              >
                {zh ? r.zh : r.en}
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
                (zh ? "更多地区" : "More regions") +
                (quick ? "" : ` · ${tvRegionName(country, lang)}`)
              }
              className={quick ? "b2-tv-more fm-hit" : "b2-tv-more b2-tv-more-on fm-hit"}
            >
              <SelectValue>
                {zh ? "更多地区" : "More regions"}
                {quick ? "" : ` · ${tvRegionName(country, lang)}`}
              </SelectValue>
            </SelectTrigger>
            <SelectContent className="max-h-[70vh]">
              {GROUP_ORDER.map((g) => (
                <SelectGroup key={g.key}>
                  <SelectLabel>{zh ? g.zh : g.en}</SelectLabel>
                  {TV_REGIONS.filter((r) => r.group === g.key).map((r) => (
                    <SelectItem key={r.code} value={r.code}>
                      {zh ? r.zh : r.en}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>

      {loading ? (
        <section className="b2-tv-panel">
          <SkeletonRows
            rows={6}
            height={16}
            avatar={false}
            label={zh ? "加载中" : "Loading"}
            className="px-3"
          />
        </section>
      ) : total === 0 ? (
        <section className="b2-tv-panel">
          <EmptyState
            icon={<Tv className="size-4" aria-hidden />}
            className="py-16"
            title={zh ? "该地区暂无转播信息" : "No broadcast info for this region"}
            hint={
              zh
                ? "上游对该地区的转播授权数据为空，换一个国家/地区看看。"
                : "Upstream has no rights data for this region; try another country."
            }
          />
        </section>
      ) : (
        <div className="b2-tv-days">
          {Object.entries(data ?? {}).map(([date, leagues], di) => {
            if (!Array.isArray(leagues) || leagues.length === 0) return null;
            const dayMatches = leagues.reduce((n, lg) => n + (lg.matches?.length ?? 0), 0);
            return (
              <section key={date} aria-labelledby={`${dayIdBase}-d${di}`} className="b2-tv-daygrp">
                <h2 id={`${dayIdBase}-d${di}`} className="b2-tv-day">
                  <span className="d">{dayShort(date)}</span>
                  <span className="l">{dayLabel(date, lang)}</span>
                  <span className="n">
                    {dayMatches}
                    {zh ? " 场" : " matches"}
                  </span>
                </h2>
                {leagues.map((lg, li) => {
                  /* 轮次：上游 leagueStage 既有纯数字，也有 "Group Stage - Round 5" 这类英文
                     复合串，旧模板直接套「第 … 轮」会拼出中英混排（如「第 Group Stage - Round 5 轮」）。
                     统一交给 lib/roundLabel 转中文；识别不出来就不拼，只显示赛事名。 */
                  const round = roundLabel(lg.leagueStage, lang);
                  const n = lg.matches?.length ?? 0;
                  return (
                    <div key={`${date}-${lg.leagueId ?? li}`} className="b2-tv-lgbox">
                      <div className="b2-tv-lg">
                        <span>{zhLeague(lg.leagueName ?? "", lang)}</span>
                        {round ? <span className="r">{round}</span> : null}
                        {n ? <span className="n">{n}</span> : null}
                      </div>
                      {(lg.matches ?? []).map((m) => (
                        <Link
                          key={String(m.id)}
                          href={`/match/${m.id}`}
                          className="b2-tv-row fm-focus-inset"
                        >
                          <span className="b2-tv-time">{hhmm(m.utcTime)}</span>
                          <span className="b2-tv-teams">
                            <span className="b2-tv-team">{zhTeam(m.home?.name ?? "", lang)}</span>
                            <span className="b2-tv-vs">v</span>
                            <span className="b2-tv-team">{zhTeam(m.away?.name ?? "", lang)}</span>
                          </span>
                          <span className="b2-tv-chans">
                            {(m.channels ?? []).slice(0, 3).map((c, ci) => (
                              <span key={`${c.name}-${ci}`} className="b2-tv-chip">
                                {zhChannel(c.name, lang)}
                              </span>
                            ))}
                            {(m.channels?.length ?? 0) > 3 ? (
                              <span className="b2-tv-chip">+{(m.channels?.length ?? 0) - 3}</span>
                            ) : null}
                            {m.isLive ? <span className="b2-tv-live">LIVE</span> : null}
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
      )}      <RightRail
        title="相关入口"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "今日赛程", href: "/" },
          { label: "全部联赛", href: "/all-leagues" },
          { label: "FIFA 排名", href: "/fifaranking" },
          { label: "世界新闻", href: "/news" },
        ]}
      />

    </div>
  );
}
