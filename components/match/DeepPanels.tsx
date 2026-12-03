"use client";

import Link from "next/link";
import type {
  MatchBestPlayer,
  MatchEvent,
  MatchFormRow,
  MatchInsight,
} from "@/lib/matchTypes";
import { playerImage, teamLogo } from "@/lib/fotmob";
import { zhPlayer } from "@/lib/zhPlayers";
import { zhTeam } from "@/lib/zhNames";
import { zhInsight } from "@/lib/zhInsights";
import { useI18n } from "@/lib/i18n";

// 评分徽标：彩色色阶（8+ 绿 / 7+ 浅绿 / 6+ 灰 / <6 红），不要黑块。
const ratingBg = (r: number) => ({
  background:
    r >= 8
      ? "var(--fm-rate-8)"
      : r >= 7
        ? "var(--fm-rate-7)"
        : r >= 6
          ? "var(--fm-rate-6)"
          : "var(--fm-rate-5)",
  color: "var(--fm-rate-ink)",
});

export function playerName(p?: MatchBestPlayer, lang?: string): string {
  if (!p?.name) return "";
  if (typeof p.name === "string") return zhPlayer(p.name, lang);
  const full = p.name.fullName || `${p.name.firstName ?? ""} ${p.name.lastName ?? ""}`.trim();
  return zhPlayer(full, lang);
}

export function playerRating(p?: MatchBestPlayer): number | null {
  if (!p) return null;
  if (typeof p.playerRating === "number") return p.playerRating;
  if (typeof p.rating === "number") return p.rating;
  if (p.rating && typeof p.rating === "object" && p.rating.num)
    return parseFloat(p.rating.num);
  if (p.playerRatingRounded) return parseFloat(p.playerRatingRounded);
  return null;
}

/* -------------------------- player of the match -------------------------- */

export function PlayerOfTheMatch({ player }: { player: MatchBestPlayer }) {
  const { lang } = useI18n();
  const r = playerRating(player);
  const id = player.id ?? player.playerId;

  return (
    <div className="border-t px-3 py-3" style={{ borderColor: "var(--fm-line)" }}>
      <div className="mb-2 px-1 fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
        {lang === "zh" ? "全场最佳" : "Player of the match"}
      </div>
      <Link
        href={id ? `/players/${id}` : "#"}
        className="hv-card flex items-center gap-3 rounded-[10px] px-3 py-2.5"
        style={{ background: "var(--fm-hover)" }}
      >
        <div data-zoom-inner className="flex min-w-0 flex-1 items-center gap-3">
        <div
          className="h-12 w-12 shrink-0 overflow-hidden rounded-full"
          style={{ background: "var(--fm-card)" }}
        >
          {id && (
            <img
              src={playerImage(id)}
              alt=""
              width={48}
              height={48}
              className="h-full w-full object-cover"
              onError={(e) => {
                const img = e.currentTarget;
                img.style.display = "none";
                const box = img.parentElement;
                if (box && !box.dataset.fallback) {
                  box.dataset.fallback = "1";
                  box.textContent = (playerName(player, lang)
                    .split(" ")
                    .map((w) => w[0])
                    .join("")
                    .slice(0, 2) || "?").toUpperCase();
                  box.style.display = "grid";
                  box.style.placeItems = "center";
                  box.style.fontWeight = "800";
                  box.style.fontSize = "var(--fs-14)";
                  box.style.color = "var(--fm-ink-3)";
                }
              }}
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate fs-14 font-semibold">{playerName(player, lang)}</div>
          <div className="mt-0.5 flex items-center gap-1.5 fs-14" style={{ color: "var(--fm-ink-3)" }}>
            {player.teamId && (
              <img src={teamLogo(Number(player.teamId))} alt="" width={13} height={13} className="h-[13px] w-[13px] object-contain" />
            )}
            <span className="truncate">{player.teamName ? zhTeam(player.teamName) : null}</span>
            {player.minutesPlayed ? <span>· {player.minutesPlayed}&apos;</span> : null}
          </div>
        </div>
        {r !== null && (
          <span
            className="grid h-9 w-9 shrink-0 place-items-center rounded-[8px] fs-14 font-semibold text-[var(--fm-on-ink)]"
            style={ratingBg(r)}
          >
            {r.toFixed(1)}
          </span>
        )}
        </div>
      </Link>
    </div>
  );
}

/* ----------------------------- top players ------------------------------ */

export function TopPlayers({
  home,
  away,
  homeName,
  awayName,
}: {
  home: MatchBestPlayer[];
  away: MatchBestPlayer[];
  homeName: string;
  awayName: string;
}) {
  const { lang } = useI18n();
  if (!home?.length && !away?.length) return null;

  return (
    <div className="border-t px-3 py-3" style={{ borderColor: "var(--fm-line)" }}>
      <div className="mb-2 px-1 fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
        最佳球员
      </div>
      <div className="grid grid-cols-2 gap-2">
        {[
          { list: home ?? [], name: homeName },
          { list: away ?? [], name: awayName },
        ].map((side) => (
          <div key={side.name}>
            <div className="mb-1 truncate fs-14 font-semibold" style={{ color: "var(--fm-ink-4)" }}>
              {side.name}
            </div>
            {side.list.slice(0, 3).map((p) => {
              const r = playerRating(p);
              const id = p.id ?? p.playerId;
              return (
                <Link
                  key={`${id}-${playerName(p, lang)}`}
                  href={id ? `/players/${id}` : "#"}
                  className="hv-card mb-1 flex items-center gap-1.5 rounded-[7px] px-1.5 py-1"
                  style={{ background: "var(--fm-hover)" }}
                >
                  <div data-zoom-inner className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                    {playerName(p, lang)}
                  </span>
                  {r !== null && (
                    <span
                      className="shrink-0 rounded-[3px] px-1 fs-14 font-semibold text-[var(--fm-on-ink)]"
                      style={ratingBg(r)}
                    >
                      {r.toFixed(1)}
                    </span>
                  )}
                  </div>
                </Link>
              );
            })}
            {side.list.length === 0 && (
              <div className="py-1 fs-14" style={{ color: "var(--fm-ink-4)" }}>
                —
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------- insights ------------------------------- */

export function Insights({
  items,
  teams = [],
}: {
  items: MatchInsight[];
  teams?: { id: number; name: string }[];
}) {
  if (!items?.length) return null;

  // Upstream sometimes drops a bare teamId into a {n} slot — swap it back to
  // the club name so the sentence reads like a sentence.
  // 占位符替换：球队 id 先换中文队名，数字/球员名原样保留。
  const nameFor = (v: { value: number | string; name?: string | null }) => {
    // 上游 statValue 通常同时给 value(id) 与 name(显示名)：优先用 name，
    // 只有缺 name 时才退回 value（此时往往是球队 id，可查 teams）。
    if (v.name) {
      const asTeam = teams.find((t) => t.name === v.name);
      if (asTeam) return zhTeam(asTeam.name);
      // 球队名不要再走音译（会把 Chelsea 翻成「切尔塞阿」）：
      // 先查球队词典（含 4945 条生成词典），翻得出汉字就直接用；查不到才当球员名处理。
      const asKnownTeam = zhTeam(v.name);
      if (/[\u4e00-\u9fa5]/.test(asKnownTeam)) return asKnownTeam;
      return zhPlayer(v.name);
    }
    const hit = teams.find((t) => String(t.id) === String(v.value));
    return hit ? zhTeam(hit.name) : String(v.value);
  };

  // 没有中文模板、或占位符换出空值的句子直接丢弃，免得中文页面里冒英文/残句。
  const text = (i: MatchInsight) => {
    let s: string = zhInsight(i.defaultText) ?? "";
    if (!s) return "";
    let ok = true;
    (i.statValues ?? []).forEach((v, idx) => {
      const val = nameFor(v);
      if (!val) ok = false;
      s = s.replaceAll(`{${idx}}`, val);
    });
    return ok ? s : "";
  };

  // Upstream sometimes only carries a raw playerId for a {n} slot — those
  // sentences read as "737066 is the top scorer", which is worse than nothing.
  const looksLikeRawId = (i: MatchInsight) =>
    (i.statValues ?? []).some(
      (v) => !v.name && typeof v.value === "number" && v.value > 10000,
    );

  const shown = items
    .filter((i) => !looksLikeRawId(i))
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
    .slice(0, 4)
    .map(text)
    .filter((s) => s && !s.includes("{"));

  if (!shown.length) return null;

  return (
    <div className="border-t px-3 py-3" style={{ borderColor: "var(--fm-line)" }}>
      <div className="mb-1.5 px-1 fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
        数据洞察
      </div>
      <ul className="space-y-1.5">
        {shown.map((s, i) => (
          <li key={i} className="hv-line relative rounded-[6px] fs-14 leading-relaxed" style={{ color: "var(--fm-ink-3)" }}>
            <div data-zoom-inner className="flex gap-1.5 px-1.5 py-0.5">
              <span style={{ color: "var(--color-brand)" }}>•</span>
              <span>{s}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------- team form ------------------------------ */

export function TeamFormStrip({
  home,
  away,
  homeName,
  awayName,
}: {
  home: MatchFormRow[];
  away: MatchFormRow[];
  homeName: string;
  awayName: string;
}) {
  if (!home?.length && !away?.length) return null;

  const color = (r?: string) =>
    r === "W" ? "var(--fm-win)" : r === "D" ? "var(--fm-draw)" : "var(--fm-loss)";

  return (
    <div className="border-t px-3 py-3" style={{ borderColor: "var(--fm-line)" }}>
      <div className="mb-2 px-1 fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
        近期战绩
      </div>
      <div className="space-y-2">
        {[
          { list: home, name: homeName },
          { list: away, name: awayName },
        ].map((side) => (
          <div key={side.name} className="hv-line relative rounded-[6px]">
            <div data-zoom-inner className="flex items-center gap-2 px-1 py-0.5">
            <span className="w-24 shrink-0 truncate fs-14 font-semibold" style={{ color: "var(--fm-ink-3)" }}>
              {side.name}
            </span>
            <span className="flex flex-1 items-center gap-1">
              {(side.list ?? []).slice(-5).map((m, i) => (
                <span
                  key={i}
                  title={`${m.resultString ?? ""} · ${m.teamName ?? ""}`}
                  className="grid h-[19px] w-[19px] place-items-center rounded-[4px] fs-14 font-semibold text-[var(--fm-on-ink)]"
                  style={{ background: color(m.resultString) }}
                >
                  {m.resultString === "W" ? "胜" : m.resultString === "D" ? "平" : "负"}
                </span>
              ))}
              {(side.list ?? []).slice(-5).map((m, i) =>
                m.imageUrl ? (
                  <img
                    key={`o-${i}`}
                    src={m.imageUrl}
                    alt=""
                    width={13}
                    height={13}
                    loading="lazy"
                    className="h-[13px] w-[13px] object-contain opacity-70"
                  />
                ) : null,
              )}
            </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* --------------------------- penalty shootout --------------------------- */

const isScoredKick = (e: MatchEvent) =>
  String(e.type ?? "").toLowerCase().includes("goal") ||
  !!(e as { scored?: boolean }).scored;

// 点球大战的圆点条。抽到模块级，避免每次渲染都新建组件类型。
function PenaltyDots({ list }: { list: MatchEvent[] }) {
  return (
    <span className="flex items-center gap-1">
      {list.map((k, i) => (
        <span
          key={i}
          title={`${k.nameStr ?? k.player?.name ?? ""}`}
          className="h-[9px] w-[9px] rounded-full"
          style={{
            background: isScoredKick(k) ? "var(--color-brand)" : "transparent",
            border: isScoredKick(k) ? "none" : "1.5px solid var(--fm-ink-4)",
          }}
        />
      ))}
      {Array.from({ length: Math.max(0, 5 - list.length) }).map((_, i) => (
        <span
          key={`e-${i}`}
          className="h-[9px] w-[9px] rounded-full"
          style={{ border: "1.5px dashed var(--fm-line)" }}
        />
      ))}
    </span>
  );
}

export function PenaltyShootout({ events }: { events: MatchEvent[] }) {
  const kicks = (events ?? []).filter((e) => e.isPenaltyShootoutEvent);
  if (!kicks.length) return null;

  const home = kicks.filter((e) => e.isHome);
  const away = kicks.filter((e) => !e.isHome);
  const hScore = home.filter(isScoredKick).length;
  const aScore = away.filter(isScoredKick).length;

  return (
    <div className="border-t px-4 py-3" style={{ borderColor: "var(--fm-line)" }}>
      <div className="mb-1.5 fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
        点球大战
      </div>
      <div className="flex items-center justify-between py-1">
        <span className="fs-14 font-semibold">{kicks[0]?.isHome ? "主队" : "客队"}</span>
        <span className="flex items-center gap-2">
          <PenaltyDots list={home} />
          <span className="fs-14 font-semibold tabular-nums">{hScore}</span>
        </span>
      </div>
      <div className="flex items-center justify-between py-1">
        <span className="fs-14 font-semibold">{kicks[0]?.isHome ? "客队" : "主队"}</span>
        <span className="flex items-center gap-2">
          <PenaltyDots list={away} />
          <span className="fs-14 font-semibold tabular-nums">{aScore}</span>
        </span>
      </div>
    </div>
  );
}
