import Link from "next/link";
import { SectionTitle } from "@/components/player/ui";
import { zhLeague, zhRound } from "@/lib/zhNames";
import { zhCity, zhReferee, zhStadium } from "@/lib/zhPlaces";
import type { MatchInfoBox } from "@/lib/matchTypes";

/**
 * 比赛页「关于比赛」（fotmob 的 About the Match）。
 *
 * 数据来自 `matchDetails` 的：
 * - `content.matchFacts.infoBox`（赛事/开球/球场/裁判/上座）
 * - `content.weather`（温度/天气描述/湿度/风向，直播场为实况、未来场为预报）
 *
 * 上游没有独立的赛事文字简介字段；`preReview` / `postReview` 是英文新闻列表，
 * 不属于本块，故不渲染。任何一项缺失都只跳过该格，全部缺失则整块不渲染。
 */

export interface MatchWeather {
  temperature?: number;
  windSpeed?: number;
  windDirectionCardinal?: string;
  relativeHumidity?: number;
  cloudCover?: number;
  precipitation?: number;
  description?: string;
  localizedKey?: string;
  apiUsed?: string;
}

const WEATHER_ZH: Record<string, string> = {
  clear: "晴",
  sunny: "晴",
  "partly cloudy": "局部多云",
  cloudy: "多云",
  overcast: "阴",
  mist: "薄雾",
  fog: "雾",
  haze: "霾",
  "light rain": "小雨",
  rain: "雨",
  "heavy rain": "大雨",
  drizzle: "毛毛雨",
  "light drizzle": "毛毛雨",
  thunderstorm: "雷雨",
  thunder: "雷雨",
  snow: "雪",
  "light snow": "小雪",
  "heavy snow": "大雪",
  sleet: "雨夹雪",
  hail: "冰雹",
  windy: "大风",
};

const SURFACE_ZH: Record<string, string> = {
  grass: "天然草",
  artificial: "人造草",
  hybrid: "混合草",
  turf: "人造草",
};

/** 中文站统一按北京时间展示；用固定 +8 偏移，服务端渲染结果稳定。 */
function kickoffText(iso?: string): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return "";
  const d = new Date(ms + 8 * 3600_000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${hh}:${mm}`;
}

function weatherText(w?: MatchWeather | null): string {
  if (!w) return "";
  const raw =
    w.description ??
    (w.localizedKey
      ? w.localizedKey.replace(/^weather_condition_/, "").replace(/_/g, " ")
      : "");
  // wttr.in 备用源直接给中文描述，这里放行中文，避免「阴」被当成未知值丢掉
  const desc = raw
    ? (WEATHER_ZH[raw.toLowerCase()] ??
      (/[\u4e00-\u9fa5]/.test(raw) ? raw : ""))
    : "";
  const temp =
    typeof w.temperature === "number" && Number.isFinite(w.temperature)
      ? `${Math.round(w.temperature)}°C`
      : "";
  return [desc, temp].filter(Boolean).join(" · ");
}

function numText(n?: number | null, suffix = ""): string {
  return typeof n === "number" && Number.isFinite(n)
    ? `${n.toLocaleString("en-US")}${suffix}`
    : "";
}

export function AboutMatch({
  info,
  weather,
  venueId,
  refereeId,
}: {
  info?: MatchInfoBox | null;
  weather?: MatchWeather | null;
  /** 本地档案 id（比赛页写入 match_meta 后回传）；有空档案时渲染成站内链接。 */
  venueId?: number | null;
  refereeId?: number | null;
}) {
  const cells: { label: string; value: string; href?: string }[] = [];

  if (info?.Tournament?.leagueName) {
    const round = info.Tournament.roundName;
    const roundText = round ? zhRound(round) : "";
    cells.push({
      label: "赛事",
      value: [zhLeague(info.Tournament.leagueName), roundText]
        .filter(Boolean)
        .join(" · "),
    });
  }

  const kickoff = kickoffText(info?.["Match Date"]?.utcTime);
  if (kickoff) cells.push({ label: "开球", value: kickoff });

  if (info?.Stadium?.name) {
    cells.push({
      label: "球场",
      value: [zhStadium(info.Stadium.name), zhCity(info.Stadium.city)]
        .filter(Boolean)
        .join(" · "),
      href: venueId ? `/stadium/${venueId}` : undefined,
    });
  }

  const surface = info?.Stadium?.surface?.toLowerCase();
  if (surface) {
    cells.push({
      label: "场地",
      value: SURFACE_ZH[surface] ?? "—",
    });
  }

  const capacity = numText(info?.Stadium?.capacity, " 人");
  if (capacity) cells.push({ label: "容量", value: capacity });

  if (info?.Referee?.text) {
    cells.push({
      label: "主裁判",
      value: zhReferee(info.Referee.text),
      href: refereeId ? `/referee/${refereeId}` : undefined,
    });
  }

  const attendance = numText(info?.Attendance, " 人");
  if (attendance) cells.push({ label: "上座", value: attendance });

  const weatherLabel = weather?.apiUsed === "forecast" ? "天气预报" : "天气";
  const wt = weatherText(weather);
  if (wt) cells.push({ label: weatherLabel, value: wt });

  if (!cells.length) return null;

  return (
    <div
      data-p8="about-match"
      className="border-t pt-1"
      style={{ borderColor: "var(--fm-line)" }}
    >
      <SectionTitle
        right={
          weather?.relativeHumidity !== undefined &&
          Number.isFinite(weather.relativeHumidity) ? (
            <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
              湿度 {Math.round(weather.relativeHumidity)}%
            </span>
          ) : undefined
        }
      >
        关于比赛
      </SectionTitle>

      <div className="grid grid-cols-1 gap-2 px-3 pb-3 sm:grid-cols-2">
        {cells.map((c) => {
          const body = (
            <div data-zoom-inner>
              {/* 格子底是 --fm-hover：小标题用 ink-3（ink-4 在 hover 底上只有 4.39） */}
              <div
                className="fs-14 font-semibold uppercase tracking-wide"
                style={{ color: "var(--fm-ink-3)" }}
              >
                {c.label}
              </div>
              <div
                className={`mt-1 fs-14 font-semibold${
                  c.href ? " underline-offset-2 group-hover:underline" : ""
                }`}
                style={{ color: "var(--fm-ink-2)" }}
              >
                {c.value}
              </div>
            </div>
          );
          // 有档案页的格子（球场 / 主裁判）整格可点：命中区随格子 ≥44，而不是 17px 高的一行字
          return c.href ? (
            <Link
              key={c.label}
              href={c.href}
              className="hv-card group block min-w-0 rounded-sm px-3 py-2"
              style={{ background: "var(--fm-hover)" }}
            >
              {body}
            </Link>
          ) : (
            <div
              key={c.label}
              className="hv-card min-w-0 rounded-sm px-3 py-2"
              style={{ background: "var(--fm-hover)" }}
            >
              {body}
            </div>
          );
        })}
      </div>
    </div>
  );
}