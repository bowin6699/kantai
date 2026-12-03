/**
 * 比赛天气备用源：wttr.in（只写 lib 层，由主代理接线）。
 *
 * 主源是 fotmob `matchDetails.content.weather`（直播场为实况、未来场为预报）。
 * fotmob 挂掉时比赛页天气就空了：ESPN 的 summary 没有天气字段，
 * api.open-meteo.com 从阿里云 000 被墙，devapi.qweather.com 需要 key。
 * 2026-11 实测可用的免费方案只剩 `https://wttr.in/{city}?format=j1`
 * （阿里云 200 / ~39KB / 1.8s），本文件把它包成「失败也绝不抛错」的最后兜底。
 *
 * 设计：
 *  - 城市名用英文：fotmob 的 venue 城市字段就是英文（如 Manchester），直接传；
 *  - 内存缓存 30 分钟；失败也缓存 null，避免上游挂掉时每个请求都白等一次超时；
 *  - 天气描述映射中文（WW 天气码的常见英文描述全覆盖），映射不到保留英文原文；
 *  - 所有异常吞掉并 console.warn，返回值只有 WeatherFallback 或 null。
 */

export type WeatherFallback = {
  temperature: number;
  description: string;
  humidity: number;
  windKmph: number;
  windDir: string;
  apiUsed: "forecast";
  provider: "wttr.in";
};

const WTTR_BASE = "https://wttr.in";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const TIMEOUT_MS = 10_000;
/** 天气 30 分钟内不会明显变化，也不必频繁打 wttr.in。 */
const CACHE_TTL_MS = 30 * 60_000;

/** 城市（小写）→ 缓存；data 为 null 表示上次请求失败，同样缓存 30 分钟。 */
const cache = new Map<string, { at: number; data: WeatherFallback | null }>();

/* -------------------------- wttr.in format=j1 响应 -------------------------- */

interface WttrCurrentCondition {
  temp_C?: string;
  weatherDesc?: { value?: string }[];
  humidity?: string;
  windspeedKmph?: string;
  winddir16Point?: string;
}

interface WttrResponse {
  current_condition?: WttrCurrentCondition[];
}

/* ----------------------------- 英文描述 → 中文 ----------------------------- */

/**
 * wttr.in 的描述来自 World Weather Online（WW 天气码），这里把常见值全量映射。
 * key 统一小写，查表前对上游值做 trim + 小写 + 合并空白。
 */
const WEATHER_DESC_ZH: Record<string, string> = {
  sunny: "晴",
  clear: "晴",
  "partly cloudy": "多云",
  cloudy: "阴",
  overcast: "阴",
  mist: "薄雾",
  fog: "雾",
  "freezing fog": "冻雾",
  haze: "霾",
  smoke: "烟霾",
  windy: "大风",
  hail: "冰雹",
  "thundery outbreaks possible": "可能有雷雨",
  "patchy rain possible": "局部可能有雨",
  "patchy rain nearby": "局部有雨",
  "patchy snow possible": "局部可能有雪",
  "patchy snow nearby": "局部有雪",
  "patchy sleet possible": "局部可能有雨夹雪",
  "patchy sleet nearby": "局部有雨夹雪",
  "patchy freezing drizzle possible": "局部可能有冻毛毛雨",
  "patchy freezing drizzle nearby": "局部有冻毛毛雨",
  "light drizzle": "毛毛雨",
  "patchy light drizzle": "零星毛毛雨",
  "freezing drizzle": "冻毛毛雨",
  "heavy freezing drizzle": "强冻毛毛雨",
  "light rain": "小雨",
  "patchy light rain": "零星小雨",
  "moderate rain": "中雨",
  "moderate rain at times": "间歇中雨",
  "heavy rain": "大雨",
  "heavy rain at times": "间歇大雨",
  "light freezing rain": "冻雨",
  "moderate or heavy freezing rain": "强冻雨",
  "light sleet": "小雨夹雪",
  "moderate or heavy sleet": "强雨夹雪",
  sleet: "雨夹雪",
  "light snow": "小雪",
  "patchy light snow": "零星小雪",
  "moderate snow": "中雪",
  "patchy moderate snow": "局部中雪",
  "heavy snow": "大雪",
  "patchy heavy snow": "局部大雪",
  "blowing snow": "风吹雪",
  blizzard: "暴风雪",
  "ice pellets": "冰粒",
  "light rain shower": "小阵雨",
  "moderate or heavy rain shower": "中到大阵雨",
  "torrential rain shower": "暴雨",
  "light sleet showers": "小阵雨夹雪",
  "moderate or heavy sleet showers": "中到大阵雨夹雪",
  "light snow showers": "小阵雪",
  "moderate or heavy snow showers": "中到大阵雪",
  "light showers of ice pellets": "小冰粒阵",
  "moderate or heavy showers of ice pellets": "中到大冰粒阵",
  "patchy light rain with thunder": "雷阵雨",
  "moderate or heavy rain with thunder": "强雷雨",
  "patchy light snow with thunder": "雷雪",
  "moderate or heavy snow with thunder": "强雷雪",
  // 其他常见单字描述（非 WW 标准枚举，保险起见也收进来）
  rain: "雨",
  snow: "雪",
  drizzle: "毛毛雨",
  showers: "阵雨",
};

/** 英文天气描述 → 中文；映射不到保留原文（trim 后）。 */
function zhDescription(raw: string): string {
  const normalized = raw.trim().replace(/\s+/g, " ").toLowerCase();
  return WEATHER_DESC_ZH[normalized] ?? raw.trim();
}

/* -------------------------------- 取数 -------------------------------- */

/**
 * 按城市英文名取天气（备用源）。
 *
 * 成功返回 WeatherFallback，失败返回 null，**从不抛错**。
 * 30 分钟内重复调用直接命中内存缓存（失败结果同样缓存）。
 */
export async function getWeatherByCity(city: string): Promise<WeatherFallback | null> {
  const name = typeof city === "string" ? city.trim() : "";
  if (!name) return null;

  const cacheKey = name.toLowerCase();
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;

  let data: WeatherFallback | null = null;
  try {
    const url = `${WTTR_BASE}/${encodeURIComponent(name)}?format=j1`;
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json, text/plain, */*" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      // 天气是慢变数据：给 Next 数据缓存 30 分钟，避免比赛页因为一次 no-store
      // 的 fetch 被整体判定为动态渲染（那样 ISR 就失效了）。
      next: { revalidate: 1800 },
    });
    if (!res.ok) throw new Error(`wttr.in HTTP ${res.status}`);

    const json = (await res.json()) as WttrResponse;
    const cur = json.current_condition?.[0];
    if (!cur) throw new Error("wttr.in 响应缺少 current_condition");

    const temperature = Number.parseFloat(cur.temp_C ?? "");
    if (!Number.isFinite(temperature)) {
      throw new Error(`wttr.in temp_C 无法解析: ${String(cur.temp_C)}`);
    }
    const humidity = Number.parseInt(cur.humidity ?? "", 10);
    const windKmph = Number.parseInt(cur.windspeedKmph ?? "", 10);
    const rawDesc = cur.weatherDesc?.[0]?.value?.trim() ?? "";

    data = {
      temperature,
      description: rawDesc ? zhDescription(rawDesc) : "未知",
      humidity: Number.isFinite(humidity) ? humidity : 0,
      windKmph: Number.isFinite(windKmph) ? windKmph : 0,
      windDir: (cur.winddir16Point ?? "").trim(),
      apiUsed: "forecast",
      provider: "wttr.in",
    };
  } catch (err) {
    console.warn(
      `[sources/weather] wttr.in 取数失败，比赛页降级为无天气（city=${name}）:`,
      err instanceof Error ? err.message : String(err),
    );
    data = null;
  }

  cache.set(cacheKey, { at: Date.now(), data });
  return data;
}
