"use client";

import { hhmm } from "@/lib/format";
import type { FmMatch } from "@/lib/fotmob";
import { zhTeam } from "@/lib/zhNames";
import { RailNews } from "@/components/home/HomeRails";
import { StatusTag, Tile } from "./ui";

/** 今日计数（原型 .count + .bn）：三个大数字，服务「一眼看清今天有多少直播」 */
function CountTile({
  lang,
  liveCount,
  comps,
  todayTotal,
}: {
  lang: string;
  liveCount: number;
  comps: number;
  todayTotal: number;
}) {
  const cell = (label: string, n: number, live = false) => (
    <div className="min-w-0 text-center">
      <div className="fs-10 font-bold tracking-[0.1em] text-[var(--b-text-3)] uppercase">
        {label}
      </div>
      <b
        className={`block fs-24 font-extrabold tabular-nums ${
          live && n > 0 ? "text-[var(--b-live)]" : "text-[var(--b-text)]"
        }`}
      >
        {String(n).padStart(2, "0")}
      </b>
    </div>
  );
  return (
    <Tile src="KPI" title={lang === "zh" ? "今日计数" : "Today"}>
      <div className="grid grid-cols-3 gap-1 px-3 py-3">
        {cell(lang === "zh" ? "直播中" : "Live", liveCount, true)}
        {cell(lang === "zh" ? "赛事" : "Comps", comps)}
        {cell(lang === "zh" ? "今日场次" : "Matches", todayTotal)}
      </div>
    </Tile>
  );
}

/** 预告（原型 .cue）：未来 3 场，按开赛时间升序 */
function CueTile({
  lang,
  upcoming,
}: {
  lang: string;
  upcoming: { match: FmMatch; league: string }[];
}) {
  return (
    <Tile
      src="CUE"
      title={lang === "zh" ? "预告" : "Up next"}
      meta={upcoming.length > 0 ? `${upcoming.length}` : undefined}
      titleClassName="fs-20"
    >
      {upcoming.length === 0 ? (
        <div className="px-3 py-4 text-center fs-12 text-[var(--b-text-3)]">
          {lang === "zh" ? "今天没有更多未赛程" : "Nothing else scheduled"}
        </div>
      ) : (
        <ul>
          {upcoming.slice(0, 3).map((c, i) => (
            <li key={c.match.id} className="border-b border-line-soft last:border-b-0">
              <a
                href={`/match/${c.match.id}`}
                className="flex min-w-0 items-center gap-3 px-3 py-2 transition-colors hover:bg-hover"
              >
                <span className="w-10 shrink-0 border-r border-line-soft fs-10 font-extrabold text-[var(--b-accent)] tabular-nums">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 fs-12 font-bold text-[var(--b-text-3)] tabular-nums">
                    {hhmm(c.match.status.utcTime)}
                    <span className="truncate font-semibold text-[var(--b-text-4)]">· {c.league}</span>
                  </span>
                  <span className="block fs-16 font-semibold leading-snug text-[var(--b-text)]">
                    {zhTeam(c.match.home.name, lang)}{" "}
                    <span className="fs-12 text-[var(--b-text-4)]">v</span>{" "}
                    {zhTeam(c.match.away.name, lang)}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

/** 转会摘要：首页没有转会数据源（/api/fm/data/leagues 的 transfers 不在今日赛程里），如实给空态 */
function DealTile({ lang }: { lang: string }) {
  return (
    <Tile src="DEAL" title={lang === "zh" ? "转会" : "Transfers"} titleClassName="fs-20">
      <div className="flex flex-col items-center gap-1 px-3 py-5 text-center">
        <span aria-hidden className="fs-20 text-[var(--b-text-4)]">
          ⇄
        </span>
        <span className="fs-16 font-medium text-[var(--b-text-3)]">
          {lang === "zh" ? "暂无转会动态" : "No transfer news"}
        </span>
        <span className="fs-12 text-[var(--b-text-4)]">
          {lang === "zh" ? "接入转会源后这里显示官宣进度" : "Wired to transfers once a source is connected"}
        </span>
      </div>
    </Tile>
  );
}

/**
 * SIDE · 右栏：今日计数 / 要闻 / 转会 / 预告。
 * 新闻沿用 HomeRails 的 RailNews（同一 /api/fm/worldnews 请求，5 条），不发新请求。
 */
export function SideRail({
  lang,
  liveCount,
  comps,
  todayTotal,
  upcoming,
}: {
  lang: string;
  liveCount: number;
  comps: number;
  todayTotal: number;
  upcoming: { match: FmMatch; league: string }[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <CountTile lang={lang} liveCount={liveCount} comps={comps} todayTotal={todayTotal} />
      <RailNews lang={lang} />
      <DealTile lang={lang} />
      <CueTile lang={lang} upcoming={upcoming} />
      <div className="flex items-center gap-2 rounded-[var(--b-radius)] border border-line bg-[var(--b-screen)] px-3 py-2">
        <StatusTag kind="tag">PST</StatusTag>
        <span className="fs-10 text-[var(--b-text-3)]">
          {lang === "zh" ? "PST = 播出计划 · PVW = 预览 · PGM = 主输出" : "PST · PVW · PGM broadcast bus"}
        </span>
      </div>
    </div>
  );
}
