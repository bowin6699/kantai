/**
 * 全站种子：把 `allLeagues` 里的每一项联赛、每支球队、每名球员写入本地镜像库。
 *
 * 为什么分页：430 项赛事 × 每项 20–30 支球队，一次请求跑不完（上游限流约 1 req/s）。
 * 调用方带 cursor 循环，进度存在 meta 表里，中断后可从 cursor 继续。
 *
 * 安全：只允许本机调用（生产 nginx 只反代公网 Host，本机 curl 127.0.0.1:3100 可以）；
 * 另外可用 `?secret=` 环境变量 INGEST_SECRET 匹配时放行，便于运维手动触发。
 */

import { NextResponse } from "next/server";
import {
  ingestFixturesFromLeague,
  ingestLeaguePayload,
  ingestTeamPayload,
  addCounts,
  type IngestCounts,
} from "@/lib/ingest";
import { getMeta, setMeta } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function getJson(path: string): Promise<unknown | null> {
  try {
    const res = await fetch(`https://www.fotmob.com/api/${path}`, {
      headers: { "User-Agent": UA, Referer: "https://www.fotmob.com/" },
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

interface LeagueRef {
  id: number;
  name: string;
}

/** `allLeagues` 里 popular 与 countries[].leagues 都可能重复，按 id 去重。 */
function flattenLeagues(data: unknown): LeagueRef[] {
  const out = new Map<number, LeagueRef>();
  const walk = (v: unknown) => {
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.id === "number" && typeof o.name === "string") {
      out.set(o.id, { id: o.id, name: o.name });
    }
    for (const key of ["popular", "leagues", "countries"]) {
      const arr = o[key];
      if (Array.isArray(arr)) arr.forEach(walk);
    }
  };
  walk(data);
  return [...out.values()];
}

/** 联赛积分榜里的球队 id（table[].data.table.all 或 fixtures 里出现过的 id）。 */
function teamsFromLeague(data: unknown): number[] {
  const ids = new Set<number>();
  const rows = (data as { table?: { data?: { table?: { all?: { id?: number }[] } } }[] })?.table;
  for (const t of rows ?? []) {
    for (const r of t.data?.table?.all ?? []) if (typeof r.id === "number") ids.add(r.id);
  }
  return [...ids];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 模块级缓存：434 项赛事列表 15 分钟取一次，避免每次都打 allLeagues。 */
let ALL: { at: number; list: LeagueRef[] } | null = null;
const ALL_TTL = 15 * 60_000;

async function withLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const item = items[i++];
        await fn(item);
      }
    }),
  );
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const host = url.hostname;
  const allowed =
    host === "127.0.0.1" ||
    host === "localhost" ||
    (process.env.INGEST_SECRET && url.searchParams.get("secret") === process.env.INGEST_SECRET);
  if (!allowed) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const cursor = Math.max(0, Number(url.searchParams.get("cursor") ?? "0"));
  const fixturesOnly = url.searchParams.get("fixturesOnly") === "1";
  const refresh = url.searchParams.get("refresh") === "1";
  const limit = Math.min(10, Math.max(1, Number(url.searchParams.get("limit") ?? "4")));

  if (!ALL || Date.now() - ALL.at > ALL_TTL) {
    const all = await getJson("data/allLeagues");
    if (!all) {
      if (!ALL) return NextResponse.json({ error: "allLeagues failed" }, { status: 502 });
    } else {
      ALL = { at: Date.now(), list: flattenLeagues(all) };
    }
  }
  const leagues = ALL ? ALL.list : [];

  // 上游后的联赛顺序可能变化，用 id 作为稳定主键记录进度，而不是下标。
  const doneKey = (id: number) => `seedall:${id}`;
  let processed = 0;
  let counts: IngestCounts = { leagues: 0, teams: 0, players: 0 };
  let matchCount = 0;

  const slice: LeagueRef[] = [];
  let scan = cursor;
  let scanned = 0;
  while (scan < leagues.length && slice.length < limit && scanned < leagues.length) {
    const lg = leagues[scan % leagues.length];
    if (refresh || !getMeta(doneKey(lg.id))) slice.push(lg);
    scan++;
    scanned++;
  }

  await withLimit(slice, 2, async (lg) => {
    const leagueData = await getJson(`data/leagues?id=${lg.id}`);
    if (leagueData) {
      addCounts(counts, ingestLeaguePayload(leagueData, String(lg.id)));
      const fx = ingestFixturesFromLeague(leagueData, lg.id);
      addCounts(counts, fx);
      matchCount += fx.matches;
      const teamIds = fixturesOnly ? [] : teamsFromLeague(leagueData);
      await withLimit(teamIds, 2, async (tid) => {
        const teamData = await getJson(`data/teams?id=${tid}`);
        if (teamData) addCounts(counts, ingestTeamPayload(teamData));
        await sleep(250);
      });
    }
    setMeta(doneKey(lg.id), "1");
    processed++;
    await sleep(300);
  });

  return NextResponse.json({
    total: leagues.length,
    cursor,
    nextCursor: scan % Math.max(1, leagues.length),
    done: slice.length === 0,
    processed,
    matches: matchCount,
    counts,
  });
}