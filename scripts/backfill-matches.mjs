/**
 * Fill the local mirror with finished matches, league by league, season by
 * season, through the dev-only backfill route.
 *
 *   env -u NODE_OPTIONS node scripts/backfill-matches.mjs
 *   env -u NODE_OPTIONS node scripts/backfill-matches.mjs --seasons=2025/2026
 *
 * Defaults: the five big leagues and the current + two previous seasons.
 * Every page skips matches that already exist, so re-running only fills gaps.
 * The route paces itself (2 upstream requests in flight); this script just
 * walks the offsets and prints what it got.
 */

const BASE = process.env.ONEFOOTBALL_URL ?? "http://localhost:3000";
const LEAGUES = [
  { id: 47, name: "英超" },
  { id: 87, name: "西甲" },
  { id: 54, name: "德甲" },
  { id: 55, name: "意甲" },
  { id: 53, name: "法甲" },
];

const argSeason = process.argv.find((a) => a.startsWith("--seasons="));
const SEASONS = argSeason
  ? argSeason.slice("--seasons=".length).split(",").map((s) => s.trim())
  : ["2026/2027", "2025/2026", "2024/2025"];

const PAGE = 100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(league, season, offset) {
  const url = new URL("/api/db/backfill", BASE);
  url.searchParams.set("league", String(league));
  url.searchParams.set("season", season);
  url.searchParams.set("limit", String(PAGE));
  url.searchParams.set("offset", String(offset));
  const res = await fetch(url, { signal: AbortSignal.timeout(15 * 60_000) });
  const body = await res.json();
  if (!res.ok) throw new Error(`${res.status}: ${JSON.stringify(body)}`);
  return body;
}

let totalMatches = 0;
let totalEvents = 0;
let totalBytes = 0;
const started = Date.now();

for (const season of SEASONS) {
  for (const league of LEAGUES) {
    let offset = 0;
    let leagueMatches = 0;
    let leagueEvents = 0;
    for (;;) {
      const page = await call(league.id, season, offset);
      leagueMatches += page.matches;
      leagueEvents += page.events;
      totalMatches += page.matches;
      totalEvents += page.events;
      totalBytes += page.bytes;
      offset = page.nextOffset;
      const secs = ((Date.now() - started) / 1000).toFixed(0);
      process.stdout.write(
        `\r${season} ${league.name}: +${leagueMatches} 场 / +${leagueEvents} 事件` +
          ` · 累计 ${totalMatches} 场 · ${secs}s · db ${(page.dbSize / 1024 / 1024).toFixed(1)} MB   `,
      );
      if (!page.hasMore || page.matches === 0) break;
      await sleep(150);
    }
    console.log(
      `\n  ${season} ${league.name} 完成：${leagueMatches} 场 / ${leagueEvents} 事件`,
    );
  }
}

const secs = ((Date.now() - started) / 1000).toFixed(0);
console.log(
  `\nDONE ${totalMatches} 场 / ${totalEvents} 事件 · ${(totalBytes / 1024 / 1024).toFixed(0)} MB 下载 · ${secs}s`,
);
console.log("BACKFILL_OK");