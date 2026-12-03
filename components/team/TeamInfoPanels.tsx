import Link from "next/link";
import { zhCountry, zhCountryOrCode } from "@/lib/zhCountries";
import { zhCity, zhStadium } from "@/lib/zhPlaces";
import { SectionTitle } from "@/components/player/ui";
import { zhPlayer } from "@/lib/zhPlayers";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { matchDateTime } from "@/lib/format";
import type { TrophyEntry } from "./types";
import { useI18n } from "@/lib/i18n";
import { after } from "next/server";
import { summaryId, translateParagraphs } from "@/lib/translate";
import { getNewsZh } from "@/lib/db";

/**
 * 球队页四块信息：赛程难度 / 教练数据 / 球队简介 / 每日摘要。
 *
 * 数据全部来自 `teams?id=X` 的 `overview`，字段路径已实测确认（2026-11-11）：
 *   P3 `overview.fixtureDifficulty`
 *   P4 `overview.coachHistory[]`
 *   P5 `overview.venue.widget` + `overview.venue.statPairs`
 *   P9 `overview.newsSummary.items[].summary`
 *
 * 任一字段缺失则整块不渲染，不造假。
 */

/* ── P3 赛程难度 ─────────────────────────────────────────────────────── */

export interface FixtureDifficultyData {
  difficulty?: string;
  difficultyKey?: string;
  matchesLeft?: number;
  subheader?: string;
  subheaderKey?: string;
  fixtures?: {
    matchId?: number;
    opponentName?: string;
    isHome?: boolean;
    difficulty?: number;
    matchDateUtc?: string;
  }[];
}

/** 整体难度 → 中文。上游给的是 `Easy / Moderate / Hard`。 */
const DIFFICULTY_ZH: Record<string, string> = {
  easy: "容易",
  moderate: "中等",
  hard: "困难",
  veryeasy: "很容易",
  veryhard: "很困难",
  tough: "艰难",
  brutal: "极难",
  manageable: "可控",
  tricky: "棘手",
  difficult: "困难",
  impossible: "极难",
  verytough: "极难",
};

/** `subheaderKey` → 中文。上游给的是 `Next 3` 这类英文短语。 */
const SUBHEADER_ZH: Record<string, string> = {
  next_three_matches_short: "接下来 3 场",
  next_five_matches_short: "接下来 5 场",
  next_matches_short: "接下来赛程",
};

function difficultyZh(d?: string): string {
  if (!d) return "—";
  const hit = DIFFICULTY_ZH[d.toLowerCase().replace(/\s+/g, "")];
  if (hit) return hit;
  // 上游偶尔会加新档位（例如 `Manageable`），认不出来的英文一律显示占位符，
  // 不要把英文原样漏到页面上。
  return /^[A-Za-z\s-]+$/.test(d) ? "—" : d;
}

/**
 * 右侧小标签。
 *
 * ⚠️ 不信上游的 `subheader` 文案：实测 Man City 给的是 `"Next 3"`，
 * 但 `fixtures` 实际有 5 条 —— 文案与数据对不上。这里一律按**实际条数**
 * 生成，保证「写的数字 = 看到的行数」。只有条数取不到时才退回上游文案。
 */
function subheaderZh(count: number, key?: string, raw?: string): string {
  if (count > 0) return `接下来 ${count} 场`;
  if (key && SUBHEADER_ZH[key]) return SUBHEADER_ZH[key];
  if (raw) {
    const m = raw.match(/^next\s+(\d+)$/i);
    if (m) return `接下来 ${m[1]} 场`;
    if (/^next$/i.test(raw)) return "接下来赛程";
  }
  return raw ?? "接下来赛程";
}

/**
 * 单场难度 1–5 → 红黄绿。
 *
 * 映射依据 team-lead 裁定：`1-2 → 绿`、`3 → 黄`、`4-5 → 红`。
 * 颜色只用 CSS 变量：绿 `--color-brand`、黄 `--color-warn`、红 `--color-live`。
 */
function diffDot(d?: number): { bg: string; label: string } {
  const n = typeof d === "number" ? d : 3;
  if (n <= 2) return { bg: "var(--color-brand)", label: "轻松" };
  if (n === 3) return { bg: "var(--color-warn)", label: "中等" };
  return { bg: "var(--color-live)", label: "艰难" };
}

export function FixtureDifficulty({ data }: { data?: FixtureDifficultyData | null }) {
  const fixtures = (data?.fixtures ?? []).filter((f) => f?.opponentName);
  if (fixtures.length === 0) return null;

  return (
    <div data-p8="fixture-difficulty">
      <SectionTitle
        right={
          <span className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
            {subheaderZh(fixtures.length, data?.subheaderKey, data?.subheader)}
          </span>
        }
      >
        赛程难度
      </SectionTitle>

      <div className="px-3 pb-2">
        <div className="mb-1.5 flex items-baseline gap-2">
          <span className="fs-16 font-semibold" style={{ color: "var(--fm-ink)" }}>
            {difficultyZh(data?.difficulty)}
          </span>
          {typeof data?.matchesLeft === "number" ? (
            <span className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
              剩余 {data.matchesLeft} 场
            </span>
          ) : null}
        </div>

        <ul>
          {fixtures.map((f, i) => {
            const d = diffDot(f.difficulty);
            const body = (
              <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
                <span
                  className="h-[7px] w-[7px] shrink-0 rounded-full"
                  style={{ background: d.bg }}
                  title={d.label}
                  aria-label={d.label}
                />
                <span
                  className="shrink-0 fs-14 font-semibold"
                  style={{ color: "var(--fm-ink-4)" }}
                >
                  {f.isHome ? "主" : "客"}
                </span>
                <span className="min-w-0 flex-1 truncate fs-14 font-semibold">
                  {zhTeam(f.opponentName)}
                </span>
                {f.matchDateUtc ? (
                  <span
                    className="shrink-0 fs-14 tabular-nums"
                    style={{ color: "var(--fm-ink-4)" }}
                  >
                    {/* 与「接下来的比赛」共用本地时区格式化，避免同一场出现 11/28 与 11月29日 两种日期 */}
                    {matchDateTime(f.matchDateUtc)}
                  </span>
                ) : null}
              </span>
            );
            const cls =
              "hv-line flex items-center rounded-[6px] px-1.5 py-[5px]";
            // 有 matchId 的行直接可点进比赛页（用户要求「若对应比赛有 matchId 可顺便支持点击跳转」）
            return typeof f.matchId === "number" ? (
              <li key={f.matchId} data-p8="fixture-diff-item">
                <Link href={`/match/${f.matchId}`} className={cls}>
                  {body}
                </Link>
              </li>
            ) : (
              <li
                key={`${f.opponentName}-${i}`}
                data-p8="fixture-diff-item"
                className={cls}
              >
                {body}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/* ── P4 教练数据 ─────────────────────────────────────────────────────── */

export interface CoachEntry {
  id?: number;
  name?: string;
  season?: string;
  win?: number;
  draw?: number;
  loss?: number;
  pointsPerGame?: number;
  winPercentage?: number;
}

/**
 * fotmob 的教练历史：按赛季 **降序** 全量列出（上游是升序，2012/2013 在前），
 * 每行「赛季 / 教练 / 场次 / 胜率」。同一赛季可能有多名教练（换帅），
 * 因此不能用 season 做 key。没有教练历史的球队（如 Baden）整块不渲染。
 * 有 id 的教练名链到教练独立页 `/coach/[id]`（没有 id 的老数据保持纯文本）。
 *
 * 同赛季内的顺序（Round 35 修）：上游 coachHistory 是「时间正序」给出，
 * 同一赛季中途换帅时也是「前任在前、现任在后」（如曼联 2018/2019 穆里尼奥
 * 在索尔斯克亚之前）。此前只按 season 倒序做稳定排序，导致同赛季里前任排到
 * 现任上面。现在：①同赛季内按上游数组位置 **倒序**（越靠后 = 越新执教）；
 * ②最新赛季若包含现任主帅（`currentCoachId`，来自
 * `overview.lastLineupStats.coach.id`），强制把该教练置顶作为双保险。
 */
export function CoachHistory({
  history,
  currentCoachId,
}: {
  history?: CoachEntry[] | null;
  currentCoachId?: number | null;
}) {
  const list = (history ?? []).filter((c) => c?.name);
  if (list.length === 0) return null;

  // 记下上游原始下标，同赛季内用作「新旧」判据（上游数组是时间正序）。
  const indexed = list.map((coach, index) => ({ coach, index }));
  indexed.sort((a, b) => {
    const bySeason = String(b.coach.season ?? "").localeCompare(
      String(a.coach.season ?? ""),
    );
    if (bySeason !== 0) return bySeason;
    return b.index - a.index;
  });

  const ordered = indexed.map((it) => it.coach);
  if (typeof currentCoachId === "number") {
    const latestSeason = ordered[0]?.season ?? "";
    const currentIndex = ordered.findIndex(
      (c) => c.id === currentCoachId && c.season === latestSeason,
    );
    if (currentIndex > 0) {
      const [current] = ordered.splice(currentIndex, 1);
      ordered.unshift(current);
    }
  }

  const sorted = ordered;

  return (
    <div data-p8="coach-history">
      <SectionTitle
        right={
          <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
            {new Set(sorted.map((c) => c.season ?? "")).size} 季
          </span>
        }
      >
        教练历史
      </SectionTitle>

      {/* 与右栏「队内射手 / 评分最高」统一成同一种圆角细边框卡片 */}
      <div className="px-3 pb-1 pt-0.5">
        <div
          className="overflow-hidden rounded-[8px] border"
          style={{ borderColor: "var(--fm-line)" }}
        >
          <div
            className="flex items-center gap-1.5 border-b px-2 py-1.5 fs-14 uppercase"
            style={{ borderColor: "var(--fm-line-soft)", color: "var(--fm-ink-4)" }}
          >
            <span className="w-[80px] shrink-0">赛季</span>
            <span className="min-w-0 flex-1">教练</span>
            <span className="w-[34px] shrink-0 text-right">场次</span>
            <span className="w-[34px] shrink-0 text-right">胜率</span>
          </div>

          <ul>
        {sorted.map((c, i) => {
          const hasStats = [c.win, c.draw, c.loss].every(
            (v) => typeof v === "number",
          );
          const games = hasStats
            ? (c.win ?? 0) + (c.draw ?? 0) + (c.loss ?? 0)
            : null;
          const pct =
            typeof c.winPercentage === "number"
              ? Math.round(c.winPercentage * 100)
              : games && games > 0
                ? Math.round(((c.win ?? 0) / games) * 100)
                : null;

          return (
            <li
              key={`${c.season ?? "?"}-${c.id ?? c.name}-${i}`}
              className="hv-line flex items-center border-b px-2 py-[5px] last:border-0"
              style={{ borderColor: "var(--fm-line-soft)" }}
            >
              <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-1.5">
              <span
                className="num w-[80px] shrink-0 whitespace-nowrap fs-14"
                style={{ color: "var(--fm-ink-4)" }}
              >
                {c.season ?? "—"}
              </span>
              {typeof c.id === "number" ? (
                <Link
                  href={`/coach/${c.id}`}
                  className="min-w-0 flex-1 truncate fs-14 font-semibold transition-colors hover:text-[var(--color-brand)]"
                  style={{ color: "var(--fm-ink-2)" }}
                  title={zhPlayer(c.name ?? "")}
                >
                  {zhPlayer(c.name ?? "")}
                </Link>
              ) : (
                <span
                  className="min-w-0 flex-1 truncate fs-14 font-semibold"
                  style={{ color: "var(--fm-ink-2)" }}
                  title={zhPlayer(c.name ?? "")}
                >
                  {zhPlayer(c.name ?? "")}
                </span>
              )}
              <span
                className="w-[34px] shrink-0 text-right fs-14 tabular-nums"
                style={{ color: "var(--fm-ink-4)" }}
              >
                {/* 表头已写「场次」，格内只放数字：34px 装得下，避免「11 / 场」折行 */}
                {games === null ? "—" : games}
              </span>
              <span
                className="w-[34px] shrink-0 text-right fs-14 font-semibold tabular-nums"
                style={{ color: i === 0 ? "var(--color-brand)" : "var(--fm-ink-2)" }}
              >
                {pct === null ? "—" : `${pct}%`}
              </span>
              </span>
            </li>
          );
        })}
          </ul>
        </div>
      </div>
    </div>
  );
}

/* ── P5 球队简介 ─────────────────────────────────────────────────────── */

export interface VenueData {
  widget?: { name?: string; city?: string };
  statPairs?: [string, string | number][];
}

/** `statPairs` 的 key 是英文，需要中文化。 */
const STATPAIR_ZH: Record<string, string> = {
  surface: "场地",
  capacity: "容量",
  opened: "启用",
  built: "建成",
  renovated: "翻新",
  architect: "设计",
  owner: "所有者",
  tenants: "使用者",
};

function statPairLabel(k: string): string {
  return STATPAIR_ZH[k.toLowerCase()] ?? k;
}

/**
 * `statPairs` 的值也要中文化：实测 `["Surface", "Grass"]` 的 key 是英文，
 * 值是 `Grass`。只翻 key 会得到「场地 Grass」，读起来仍像没做完。
 */
const STATPAIR_VALUE_ZH: Record<string, string> = {
  grass: "草地",
  "grass ground": "草地",
  naturalgrass: "天然草",
  "natural grass": "天然草",
  artificial: "人造草",
  "artificial grass": "人造草",
  "artificial turf": "人造草",
  hybrid: "混合草",
  turf: "草坪",
  clay: "红土",
  "regular season": "常规赛",
  "first phase": "第一阶段",
  "second phase": "第二阶段",
  "third phase": "第三阶段",
};

/** 年份类字段不能走 `toLocaleString` —— 那会把 2002 渲染成 `2,002`。
 *  数值 ≥1000 且 ≤2100 且是 4 位整数时按年份原样输出。 */
function statPairValue(v: string | number): string {
  if (typeof v === "number") {
    if (Number.isInteger(v) && v >= 1000 && v <= 2100) return String(v);
    return v.toLocaleString("zh-CN");
  }
  const hit = STATPAIR_VALUE_ZH[String(v).toLowerCase()];
  if (hit) return hit;
  // 未知英文取值（`Artificial Turf` 之类）不要原样漏出去
  return /^[A-Za-z][A-Za-z\s-]*$/.test(String(v)) ? "—" : String(v);
}


export function TeamAbout({
  venue,
  country,
}: {
  venue?: VenueData | null;
  country?: string;
}) {
  const name = venue?.widget?.name;
  const city = venue?.widget?.city;
  const pairs = (venue?.statPairs ?? []).filter((p) => Array.isArray(p) && p.length >= 2);
  // `details.country` 有时是名字（`Austria`）、有时是三字码（`AUT`），两者都要吃
  const countryZh = country ? zhCountryOrCode(country) : null;

  // 球场名和 statPairs 都没有就不渲染
  if (!name && pairs.length === 0 && !countryZh) return null;

  return (
    <div data-p8="team-about">
      <SectionTitle>球队信息</SectionTitle>
      <dl className="px-3 pb-2.5">
        {name ? (
          <Row
            label="主场"
            value={[zhStadium(name), city ? zhCity(city) : ""].filter(Boolean).join(" · ")}
          />
        ) : null}
        {countryZh ? <Row label="国家/地区" value={countryZh} /> : null}
        {pairs.map(([k, v]) => (
          <Row key={k} label={statPairLabel(k)} value={statPairValue(v)} />
        ))}
      </dl>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-[3px]">
      <dt className="shrink-0 fs-14" style={{ color: "var(--fm-ink-4)" }}>
        {label}
      </dt>
      <dd className="min-w-0 truncate text-right fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
        {value}
      </dd>
    </div>
  );
}

/* ── P9 每日摘要 ─────────────────────────────────────────────────────── */

export interface NewsSummaryData {
  items?: {
    summary?: string;
    source?: {
      sourceName?: string;
      title?: string;
      uri?: string;
      articleId?: string;
    };
  }[];
}

/**
 * 每日摘要。
 *
 * 上游 `summary` 是英文原文。配置翻译 key 后走 `translateParagraphs` 意译并
 * 落 `news_zh` 缓存；没有 key / 翻译失败时回退英文，并在标题右侧标「原文」，
 * 让读者知道这一段不是我们翻的。
 */
/** 后台补译去重：同一段摘要不会被并发请求重复排队翻译。 */
const summaryTranslationInFlight = new Set<string>();

export function NewsSummary({ data }: { data?: NewsSummaryData | null }) {
  const items = (data?.items ?? []).filter((it) => it?.summary).slice(0, 3);
  if (items.length === 0) return null;

  const ids = items.map((it) => summaryId(it.summary ?? ""));

  /**
   * Round 35（球队页冷 TTFB 5.26s 的元凶）：这里原本 `await translateParagraphs()`，
   * 单次翻译预算 3s（智谱超时）+ B 站兜底 ≈3.0–3.5s，直接阻塞首屏。
   * 现在改为「同步读 news_zh 缓存（<5ms）→ 命中即中文；未命中先渲染英文，
   * 用 after() 在响应发出之后补译并写回缓存」，下次 ISR 重生成/访问即为中文。
   * 缓存永久保存在 SQLite，跨部署保留，所以只有真正的新摘要才需要补译。
   */
  const zh = new Map<string, string>();
  try {
    for (const [id, row] of getNewsZh(ids)) {
      const title = row.title_zh?.trim();
      if (title) zh.set(id, title);
    }
  } catch {
    /* 缓存读失败按未命中处理，回退英文 */
  }

  const missing = items
    .map((it, i) => ({ id: ids[i], text: it.summary ?? "" }))
    .filter((x) => !zh.has(x.id) && !summaryTranslationInFlight.has(x.id));
  if (missing.length > 0) {
    for (const item of missing) summaryTranslationInFlight.add(item.id);
    after(() => {
      translateParagraphs(missing.map(({ id, text }) => ({ id, text })))
        .catch(() => {
          /* 翻译失败保留英文，不打扰页面 */
        })
        .finally(() => {
          for (const item of missing) summaryTranslationInFlight.delete(item.id);
        });
    });
  }

  const translated = zh.size > 0;

  return (
    <div data-p8="news-summary">
      <SectionTitle
        right={
          <span className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
            {translated ? "中文意译" : "原文"}
          </span>
        }
      >
        每日摘要
      </SectionTitle>
      <ul className="px-3 pb-2">
        {items.map((it, i) => (
          <li
            key={it.source?.articleId ?? i}
            className="border-b py-1.5 last:border-0"
            style={{ borderColor: "var(--fm-line-soft)" }}
          >
            <p className="fs-14 leading-[1.6]" style={{ color: "var(--fm-ink-2)" }}>
              {zh.get(ids[i]) ?? it.summary}
            </p>
            {it.source?.sourceName ? (
              <p className="mt-0.5 fs-14" style={{ color: "var(--fm-ink-4)" }}>
                来源：{it.source.sourceName}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
