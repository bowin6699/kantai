#!/usr/bin/env node
/**
 * 探针（只读）：站内播放链路批量抽检。
 *
 * 链路：
 *   生产比赛页 SSR（`/match/<id>`）→ 正则抓 hoofoot pageUrl
 *     → `GET /api/highlights/stream?pageUrl=…`（默认生产，可指向本地）
 *     → 对返回的每个 masterUrl 发 `Range: bytes=0-0` 请求，记录 Worker HTTP 状态。
 *
 * 只读约定：不写数据库、不修改任何数据；只调用现有 HTTP 接口 + 请求 m3u8。
 *
 * 用法（项目根目录）：
 *   node scripts/probe-hl-stream.mjs
 *   node scripts/probe-hl-stream.mjs --base=http://127.0.0.1:3101
 *   node scripts/probe-hl-stream.mjs --target=12 --max-candidates=40 --verbose
 *   node scripts/probe-hl-stream.mjs --out=docs/round-25/hl-stream-probe.md
 *
 * 参数：
 *   --base=URL            `/api/highlights/stream` 的 base（默认生产）
 *   --match-base=URL      比赛页 SSR / matches API 的 base（默认生产）
 *   --dates=a,b,c         候选日期，默认 20261124,20261123,20261125（24 号最近有列表）
 *   --target=N            抽检场次数（默认 10）
 *   --max-candidates=N    最多抓多少个比赛页找 pageUrl（默认 60）
 *   --match=ID            必须包含的 matchId，可重复（默认 6106307）
 *   --stream-timeout=MS   单次 stream API 超时（默认 50000，覆盖 20s 首抓 + 10s 重试 + 探测）
 *   --probe-timeout=MS    单次 masterUrl 探测超时（默认 10000）
 *   --verbose             打印被跳过（比赛页里没有 pageUrl）的场次
 *   --out=PATH            额外把 markdown 报告写到文件（默认只打印到 stdout）
 *
 * 退出码：0 = 抽检完成（即使有不可播场次）；1 = 环境/参数错误。
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve as resolvePath } from "node:path";

/* ------------------------------------------------------------------ *
 * 参数
 * ------------------------------------------------------------------ */

const DEFAULT_API_BASE = "https://kantai.bwin369.fun";
const DEFAULT_MATCH_BASE = "https://kantai.bwin369.fun";
const DEFAULT_DATES = ["20261124", "20261123", "20261125"];
const MUST_INCLUDE = ["6106307"];

/** 比赛页 SSR 里 pageUrl 的兜底（仅当 SSR 抓取失败时用于强制包含场次，避免误报）。 */
const KNOWN_PAGE_URLS = {
  "6106307":
    "https://hoofoot.net/full-matches/champions-league/feyenoord-rotterdam-vs-fc-porto-highlights-november-24-2026/",
};

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Worker 只放行 Origin/Referer 含 kantai.bwin369.fun 的请求（服务端探测实测两个都带才稳）。 */
const WORKER_ORIGIN = "https://kantai.bwin369.fun";
const WORKER_REFERER = "https://kantai.bwin369.fun/";

/**
 * 联赛优先级：hoofoot 列表页惯例优先覆盖欧洲主流联赛 / 欧战 / 英冠 / MLS / AFC。
 * 数值只用于排序候选，抓不到 pageUrl 的场次会自动跳过。
 */
const LEAGUE_PRIORITY = [
  [/^Champions League$/, 100],
  [/^Premier League$/, 95],
  [/^(LaLiga|La Liga)$/, 90],
  [/^Serie A$/, 90],
  [/^Bundesliga$/, 90],
  [/^Ligue 1$/, 88],
  [/^Championship$/, 80],
  [/^Europa League$/, 75],
  [/^Conference League$/, 70],
  [/^FA Cup$/, 65],
  [/^(League Cup|EFL Cup|Carabao Cup)$/, 60],
  [/^AFC Champions League/i, 55],
  [/^Major League Soccer/i, 50],
  [/^(Brasileirao|Série A)$/, 45],
  [/^(Premiership|Scottish Premiership)$/, 40],
  [/^Premier Soccer League$/, 35],
  [/^Indian Super League$/, 30],
];

function parseArgs(argv) {
  const selected = {
    base: DEFAULT_API_BASE,
    matchBase: DEFAULT_MATCH_BASE,
    dates: [...DEFAULT_DATES],
    target: 10,
    maxCandidates: 60,
    matches: [...MUST_INCLUDE],
    streamTimeout: 50_000,
    probeTimeout: 10_000,
    verbose: false,
    out: null,
  };

  const numeric = new Map([
    ["target", "target"],
    ["max-candidates", "maxCandidates"],
    ["stream-timeout", "streamTimeout"],
    ["probe-timeout", "probeTimeout"],
  ]);

  let datesFromCli = false;
  for (const raw of argv) {
    if (!raw.startsWith("--")) continue;
    const body = raw.slice(2);
    const eq = body.indexOf("=");
    const key = eq === -1 ? body : body.slice(0, eq);
    const value = eq === -1 ? "" : body.slice(eq + 1);

    if (key === "base" && value) selected.base = value;
    else if (key === "match-base" && value) selected.matchBase = value;
    else if (key === "match" && value) {
      if (!selected.matches.includes(value)) selected.matches.push(value);
    } else if (key === "date" && value) {
      if (!datesFromCli) {
        selected.dates = [];
        datesFromCli = true;
      }
      selected.dates.push(value);
    } else if (key === "dates" && value) {
      if (!datesFromCli) {
        selected.dates = [];
        datesFromCli = true;
      }
      selected.dates.push(
        ...value
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean),
      );
    } else if (numeric.has(key) && value) {
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed > 0) {
        selected[numeric.get(key)] = Math.round(parsed);
      }
    } else if (key === "verbose") selected.verbose = true;
    else if (key === "out" && value) selected.out = value;
  }

  for (const key of ["target", "maxCandidates", "streamTimeout", "probeTimeout"]) {
    if (!Number.isFinite(selected[key]) || selected[key] <= 0) {
      console.error(`参数非法：--${key} 必须是正整数`);
      process.exit(1);
    }
  }
  if (selected.dates.length === 0) {
    console.error("参数非法：--dates 不能为空");
    process.exit(1);
  }
  return selected;
}

const options = parseArgs(process.argv.slice(2));

/* ------------------------------------------------------------------ *
 * 工具
 * ------------------------------------------------------------------ */

function trimBase(base) {
  return base.replace(/\/+$/, "");
}

function truncate(text, width) {
  const value = text ?? "";
  return value.length <= width ? value : `${value.slice(0, width - 1)}…`;
}

function escapeCell(text) {
  return String(text ?? "").replace(/\|/g, "\\|");
}

function pageSlug(pageUrl) {
  const cleaned = pageUrl.replace(/\/+$/, "");
  return cleaned.slice(cleaned.lastIndexOf("/") + 1);
}

function formatStatus(probe) {
  if (probe.status > 0) return String(probe.status);
  return probe.error === "timeout" ? "timeout" : "000";
}

async function fetchJson(url, timeoutMs) {
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`${url} -> HTTP ${response.status}`);
  return response.json();
}

async function fetchText(url, timeoutMs) {
  const response = await fetch(url, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const body = response.ok ? await response.text() : "";
  return { status: response.status, body };
}

/* ------------------------------------------------------------------ *
 * 数据源：生产 matches API + 比赛页 SSR
 * ------------------------------------------------------------------ */

/** 拉若干日期的完赛 fixture（按 matchId 去重），字段与生产 API 对齐。 */
async function collectFinishedFixtures(dates) {
  const fixtures = [];
  const seen = new Set();
  for (const date of dates) {
    let payload;
    try {
      payload = await fetchJson(
        `${trimBase(options.matchBase)}/api/fm/data/matches?date=${date}`,
        20_000,
      );
    } catch (error) {
      console.error(`  ! matches API ${date} 拉取失败：${error.message}`);
      continue;
    }
    for (const league of payload.leagues ?? []) {
      for (const match of league.matches ?? []) {
        if (!match || match.status?.finished !== true) continue;
        const id = String(match.id ?? "");
        if (!id || seen.has(id)) continue;
        seen.add(id);
        fixtures.push({
          id,
          home: match.home?.name ?? "",
          away: match.away?.name ?? "",
          utcTime: match.status?.utcTime ?? null,
          league: league.name ?? "",
          date,
          dateIndex: dates.indexOf(date),
        });
      }
    }
  }
  return fixtures;
}

function leagueScore(leagueName) {
  for (const [pattern, score] of LEAGUE_PRIORITY) {
    if (pattern.test(leagueName)) return score;
  }
  if (/champions|europa|conference|cup|league|championship/i.test(leagueName)) {
    return 10;
  }
  return 0;
}

/** 候选排序：联赛优先级高的先抓，其次按 --dates 给出的顺序（默认 24 → 23 → 25）。 */
function orderCandidates(fixtures) {
  return [...fixtures].sort((a, b) => {
    const scoreDiff = leagueScore(b.league) - leagueScore(a.league);
    if (scoreDiff !== 0) return scoreDiff;
    if (a.dateIndex !== b.dateIndex) return a.dateIndex - b.dateIndex;
    return a.id.localeCompare(b.id);
  });
}

/** 从比赛页 SSR HTML 里抓 hoofoot pageUrl（RSC payload 里普通 JSON 与 `\/` 转义两种形态都兼容）。 */
function extractHooftootPageUrl(html) {
  const plain = html.match(/https:\/\/hoofoot\.net\/full-matches\/[^\s"'\\<>]+/);
  if (plain) return plain[0];
  const escaped = html.match(
    /https:\\\/\\\/hoofoot\.net\\\/full-matches\\\/[^\s"'<>]+/,
  );
  return escaped ? escaped[0].replace(/\\\//g, "/") : null;
}

/** 抓一场比赛的 SSR 页并解析 hoofoot pageUrl；成功返回 pageUrl，否则返回 null。 */
async function readMatchPageUrl(matchId) {
  const started = performance.now();
  try {
    const { status, body } = await fetchText(
      `${trimBase(options.matchBase)}/match/${encodeURIComponent(matchId)}`,
      30_000,
    );
    const ms = Math.round(performance.now() - started);
    if (status !== 200) {
      console.error(`  ! /match/${matchId} -> HTTP ${status}（${ms}ms）`);
      return null;
    }
    return extractHooftootPageUrl(body) ?? null;
  } catch (error) {
    console.error(`  ! /match/${matchId} 抓取失败：${error.message}`);
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * 接口调用与 Worker 探测
 * ------------------------------------------------------------------ */

/** 调一次 /api/highlights/stream，返回耗时 + JSON body。 */
async function callStream(pageUrl) {
  const base = trimBase(options.base);
  const url = `${base}/api/highlights/stream?pageUrl=${encodeURIComponent(pageUrl)}`;
  const started = performance.now();
  try {
    const response = await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      signal: AbortSignal.timeout(options.streamTimeout),
      cache: "no-store",
    });
    const ms = Math.round(performance.now() - started);
    const body = await response.json().catch(() => null);
    return { httpStatus: response.status, ms, body, error: null };
  } catch (error) {
    const ms = Math.round(performance.now() - started);
    return {
      httpStatus: 0,
      ms,
      body: null,
      error: error?.name === "TimeoutError" ? "timeout" : "network_error",
    };
  }
}

/** 请求一次 Worker master.m3u8（Range: bytes=0-0），只记录状态码，不下载内容。 */
async function probeMasterUrl(masterUrl) {
  const started = performance.now();
  try {
    const response = await fetch(masterUrl, {
      headers: {
        "user-agent": USER_AGENT,
        range: "bytes=0-0",
        origin: WORKER_ORIGIN,
        referer: WORKER_REFERER,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(options.probeTimeout),
      cache: "no-store",
    });
    const status = response.status;
    try {
      await response.body?.cancel();
    } catch {
      /* body 已关闭 */
    }
    return {
      status,
      playable: status === 200 || status === 206,
      ms: Math.round(performance.now() - started),
      error: null,
    };
  } catch (error) {
    return {
      status: 0,
      playable: false,
      ms: Math.round(performance.now() - started),
      error: error?.name === "TimeoutError" ? "timeout" : "network_error",
    };
  }
}

/* ------------------------------------------------------------------ *
 * 抽检主流程
 * ------------------------------------------------------------------ */

async function main() {
  const startedAt = new Date();
  console.error("=".repeat(78));
  console.error("站内播放链路抽检（只读）");
  console.error(`stream base : ${trimBase(options.base)}`);
  console.error(`match base  : ${trimBase(options.matchBase)}`);
  console.error(`dates       : ${options.dates.join(",")}`);
  console.error(`target      : ${options.target} 场（必须包含 ${options.matches.join(",")}）`);
  console.error("=".repeat(78));

  // 1) 拉完赛比赛并排序候选。
  const fixtures = await collectFinishedFixtures(options.dates);
  if (fixtures.length === 0) {
    throw new Error("matches API 没有返回任何完赛比赛，无法抽检");
  }
  console.error(
    `matches API：${options.dates.length} 个日期 → 完赛 ${fixtures.length} 场`,
  );

  const ordered = orderCandidates(fixtures);

  // 2) 强制包含场次优先处理，再按联赛优先级扫描比赛页。
  const forced = options.matches
    .map((id) => fixtures.find((fixture) => fixture.id === id))
    .filter(Boolean);
  const candidates = [
    ...forced,
    ...ordered.filter(
      (fixture) => !forced.some((required) => required.id === fixture.id),
    ),
  ];

  const picked = [];
  const pickedIds = new Set();
  let scanned = 0;

  const selectMatch = (fixture, pageUrl, fallback) => {
    picked.push({ ...fixture, pageUrl, pageFallback: fallback });
    pickedIds.add(fixture.id);
  };

  for (const fixture of candidates) {
    if (picked.length >= options.target && forced.every((item) => pickedIds.has(item.id))) {
      break;
    }
    if (scanned >= options.maxCandidates) {
      console.error(`  ! 已扫描 ${scanned} 个比赛页，达到 --max-candidates 上限`);
      break;
    }
    if (pickedIds.has(fixture.id)) continue;
    scanned += 1;
    const pageUrl = await readMatchPageUrl(fixture.id);
    if (!pageUrl) {
      if (options.verbose) {
        console.error(
          `  - 跳过 ${fixture.id} ${fixture.home} vs ${fixture.away}（${fixture.league}）：SSR 无 hoofoot pageUrl`,
        );
      }
      continue;
    }
    selectMatch(fixture, pageUrl, false);
    console.error(
      `  + [${picked.length}] ${fixture.id} ${fixture.home} vs ${fixture.away}（${fixture.league}）`,
    );
    if (picked.length >= options.target && forced.every((item) => pickedIds.has(item.id))) {
      break;
    }
  }

  // 强制包含的场次若 SSR 没抓到，用已知 pageUrl 兜底（诚实标注 fallback）。
  for (const fixture of forced) {
    if (pickedIds.has(fixture.id)) continue;
    const fallbackUrl = KNOWN_PAGE_URLS[fixture.id];
    if (fallbackUrl) {
      selectMatch(fixture, fallbackUrl, true);
      picked.sort((a, b) => (a.id === fixture.id ? -1 : b.id === fixture.id ? 1 : 0));
      console.error(
        `  + [${picked.length}] ${fixture.id}（SSR 未抓到 pageUrl，使用已知 pageUrl 兜底）`,
      );
    } else {
      console.error(`  ! 强制包含场次 ${fixture.id} 未找到，且没有兜底 pageUrl`);
    }
  }

  if (picked.length === 0) {
    throw new Error("没有找到任何带 hoofoot pageUrl 的完赛场次");
  }
  if (picked.length < options.target) {
    console.error(
      `  ! 只找到 ${picked.length} 场（目标 ${options.target} 场），已尽力扫描 ${scanned} 个比赛页`,
    );
  }

  // 3) 逐场调用 stream 接口（冷 / 热各一次）+ 探测 Worker。
  const rows = [];
  for (const [index, item] of picked.entries()) {
    console.error(
      `[${index + 1}/${picked.length}] ${item.id} ${item.home} vs ${item.away}（${item.league}）`,
    );
    const first = await callStream(item.pageUrl);
    const second = await callStream(item.pageUrl);
    const body = first.body;
    const variants = body?.ok
      ? body.variants ?? []
      : Array.isArray(body?.variants)
        ? body.variants
        : [];
    const preferred = body?.ok ? body.preferred : null;

    const probes = [];
    for (const variant of variants) {
      const probe = await probeMasterUrl(variant.masterUrl);
      probes.push({ variant, ...probe });
    }

    rows.push({
      item,
      first,
      second,
      body,
      variants,
      preferred,
      probes,
      playableCount: probes.filter((probe) => probe.playable).length,
    });
  }

  // 4) 汇总 + markdown 输出。
  const okRows = rows.filter((row) => row.body?.ok === true);
  const failedRows = rows.filter((row) => row.body?.ok !== true);
  const probeBlocked = rows.filter((row) =>
    row.probes.some((probe) => probe.status === 401 || probe.status === 403),
  );
  const settledFirst = rows.filter((row) => row.first.body?.cached === true);
  const settledSecond = rows.filter((row) => row.second.body?.cached === true);

  const lines = [];
  lines.push("# 站内播放链路抽检报告");
  lines.push("");
  lines.push(`- 生成时间：${startedAt.toISOString()}（本地 ${startedAt.toString()}）`);
  lines.push(`- stream base：\`${trimBase(options.base)}\``);
  lines.push(`- match base：\`${trimBase(options.matchBase)}\``);
  lines.push(`- 候选日期：${options.dates.join(", ")}`);
  lines.push(
    `- 抽检：${rows.length} 场（目标 ${options.target}，扫描比赛页 ${scanned} 个；ok ${okRows.length}，失败 ${failedRows.length}）`,
  );
  lines.push(
    `- 缓存：首次命中 ${settledFirst.length} 场，二次命中 ${settledSecond.length} 场（30 天 SQLite）`,
  );
  lines.push(`- Worker 401/403：${probeBlocked.length} 场（白名单拒绝，见明细）`);
  lines.push("");
  lines.push(
    "| matchId | 对阵 | 联赛 | pageUrl 尾段 | 首次(ms) | 二次(ms) | cached | ok | reason | preferred | Worker 状态 |",
  );
  lines.push(
    "| --- | --- | --- | --- | ---: | ---: | :---: | :---: | --- | --- | --- |",
  );

  for (const row of rows) {
    const { item, first, second, body, preferred, probes } = row;
    const workerStatus = probes.length
      ? probes.map((probe) => formatStatus(probe)).join("/")
      : "—";
    const preferredText =
      preferred && preferred.label && preferred.videoId
        ? `${preferred.label} ${preferred.videoId}`
        : "—";
    const reason = body?.ok === true ? "—" : body?.reason ?? first.error ?? "no_response";
    lines.push(
      [
        item.id,
        escapeCell(`${item.home} vs ${item.away}`),
        escapeCell(item.league || "—"),
        escapeCell(truncate(pageSlug(item.pageUrl), 52)),
        first.ms,
        second.ms,
        first.body?.cached === true || second.body?.cached === true ? "yes" : "no",
        body?.ok === true ? "true" : "false",
        escapeCell(reason),
        escapeCell(preferredText),
        escapeCell(workerStatus),
      ].join(" | ").replace(/^/, "| ").replace(/$/, " |"),
    );
  }

  // 必须包含的场次单独给一行冷/热对比（更容易在报告里引用）。
  for (const row of rows) {
    if (!options.matches.includes(row.item.id)) continue;
    lines.push("");
    lines.push(
      `> 强制包含场次 ${row.item.id}：首次 ${row.first.ms}ms / 二次 ${row.second.ms}ms；` +
        `ok=${row.body?.ok === true}；pageUrl=${row.item.pageUrl}` +
        (row.item.pageFallback ? "（SSR 未抓到，使用已知 URL 兜底）" : ""),
    );
  }

  // 失败场次与不可播版本明细。
  const failedDetails = rows.filter(
    (row) => row.body?.ok !== true || row.playableCount < row.variants.length,
  );
  if (failedDetails.length > 0) {
    lines.push("");
    lines.push("## 失败 / 不可播明细");
    lines.push("");
    for (const row of failedDetails) {
      const { item, body, first, probes } = row;
      const reason = body?.ok === true ? "部分版本不可播" : body?.reason ?? first.error ?? "no_response";
      lines.push(
        `- **${item.id}** ${item.home} vs ${item.away}（${item.league}）— reason=\`${reason}\`，` +
          `pageUrl=${item.pageUrl}`,
      );
      if (probes.length > 0) {
        lines.push(
          `  - Worker 探测：${probes
            .map(
              (probe) =>
                `${probe.variant.label} ${probe.variant.videoId} → ${formatStatus(probe)}`,
            )
            .join("；")}`,
        );
      } else {
        lines.push(`  - 接口未返回 variants（${first.error ?? "无响应体"}）`);
      }
    }
  }

  const markdown = `${lines.join("\n")}\n`;
  process.stdout.write(markdown);

  if (options.out) {
    const outPath = resolvePath(options.out);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, markdown, "utf8");
    console.error(`\nmarkdown 已写入：${outPath}`);
  }

  console.error(`\n完成：${rows.length} 场抽检（ok ${okRows.length} / 失败 ${failedRows.length}）`);
}

main().catch((error) => {
  console.error(`抽检失败：${error?.message ?? error}`);
  process.exitCode = 1;
});
