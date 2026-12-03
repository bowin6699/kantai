/**
 * 球员生涯数据回填（player_career）：按本地 `players` 表的 id 顺序逐批抓
 * `data/playerData?id=…`，字段级瘦身 + 压缩后写入本地 SQLite。
 *
 * 存储格式见 `lib/careerDb.ts`：`z1:` + base64(deflate(JSON))，一名老将约
 * 3–5 KB/条（原始 JSON 18–27 KB）。球员页被浏览时也会惰性写入同一张表
 * （见 `app/players/[id]/[[...tab]]/page.tsx` 的 archivePlayerData）。
 *
 * 为什么放进 HTTP 路由：与 seed-history 同一思路——服务器上由夜间脚本用本机
 * curl 串行循环调用，进程随 Next.js 走；cursor 按球员 id 推进、幂等（已入库的
 * 球员直接跳过），中断后从 cursor 继续。
 *
 *   curl -s "http://127.0.0.1:3100/api/db/seed-careers?cursor=0&limit=5"
 *
 * 参数：
 *   cursor  从 id 大于 cursor 的球员开始（响应里的 cursor 即下一次要传的值）
 *   limit   每批最多处理多少名球员（默认 5，最大 25）
 *   refresh 1 = 已有存档也重新抓取覆盖
 *
 * 限速：请求之间 sleep 1000ms；403/429 退避 15s × 重试次数并返回 blocked
 * （cursor 不动，稍后从同一名球员重试）；404/空 payload 记 meta
 * `seedpc:err:{id}` 后跳过；连续 10 个 5xx 判定上游整体故障，返回 blocked。
 *
 * 安全：与 seed-all / seed-history 相同——只允许本机 Host（127.0.0.1 /
 * localhost / ::1），或带 `x-ingest-secret` 头 / `?secret=` 且等于 INGEST_SECRET。
 */

import { NextResponse } from "next/server";
import { getDb, setMeta } from "@/lib/db";
import {
  careerPayloadJsonBytes,
  encodeCareerPayload,
  hasPlayerCareer,
  slimCareer,
  upsertPlayerCareer,
} from "@/lib/careerDb";
import { FM_ORIGIN, UA } from "@/lib/fotmob";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const FETCH_TRIES = 3;
const REQUEST_GAP_MS = 1_000;
const BACKOFF_403_MS = 15_000;
const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 25;
/** 连续多少个 5xx 判定「上游整体故障」——单个 5xx 可能只是这个球员没有数据。 */
const OUTAGE_STREAK = 10;

interface PlayerDbRow {
  id: number;
  name: string | null;
}

interface FetchResult {
  ok: boolean;
  text: string;
  parsed: unknown;
  error: string;
  /** 403/429 等限流 / 网络问题：调用方应保留 cursor 稍后重试。 */
  retryable: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function positiveInt(raw: string | null, fallback: number): number {
  const value = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** null 安全的对象窄化：strict 模式下从 unknown 里安全取字段用。 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function authorized(request: Request, url: URL): boolean {
  const hostname = url.hostname.toLowerCase();
  if (
    hostname === "127.0.0.1" ||
    hostname === "localhost" ||
    hostname === "[::1]" ||
    hostname === "::1"
  ) {
    return true;
  }
  const secret = process.env.INGEST_SECRET?.trim();
  if (!secret) return false;
  return (
    request.headers.get("x-ingest-secret") === secret ||
    url.searchParams.get("secret") === secret
  );
}

/** 抓一名球员的 playerData；403/429 退避 15s，其它错误小退避，共 3 次。 */
async function fetchPlayerData(playerId: number): Promise<FetchResult> {
  const url = `${FM_ORIGIN}/api/data/playerData?id=${playerId}`;
  let lastError = "unknown";
  let retryable = false;

  for (let attempt = 0; attempt < FETCH_TRIES; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": UA,
          Accept: "application/json, text/plain, */*",
          Referer: `${FM_ORIGIN}/`,
          "Accept-Language": "en-US,en;q=0.9",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      });

      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
        // 403/429 是限流，稍后重试；5xx 可能是该球员没有数据，也可能是上游整体故障，
        // 由调用方按「连续 10 个 5xx」区分，这里只做有限重试。
        retryable = response.status === 403 || response.status === 429;
        await sleep(
          response.status === 403 || response.status === 429
            ? BACKOFF_403_MS * (attempt + 1)
            : 600 * (attempt + 1),
        );
        continue;
      }

      const text = await response.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        lastError = "unexpected payload (invalid JSON)";
        retryable = true; // 可能是被拦后返回的挑战页，稍后再试
        await sleep(1_500 * (attempt + 1));
        continue;
      }

      // 未知 / 非法 id 上游返回 `null`（不是 404）；这不是可重试错误。
      if (parsed === null || typeof parsed === "undefined") {
        return { ok: false, text, parsed: null, error: "empty payload (null)", retryable: false };
      }
      if (!asRecord(parsed) || typeof asRecord(parsed)?.id !== "number") {
        lastError = "unexpected payload (missing id)";
        retryable = true;
        await sleep(1_500 * (attempt + 1));
        continue;
      }
      return { ok: true, text, parsed, error: "", retryable: false };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      retryable = true;
      await sleep(2_000 * (attempt + 1));
    }
  }

  return { ok: false, text: "", parsed: null, error: lastError, retryable };
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (!authorized(request, url)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const started = Date.now();
  const cursor = Math.max(0, Number.parseInt(url.searchParams.get("cursor") ?? "0", 10) || 0);
  const limit = clamp(positiveInt(url.searchParams.get("limit"), DEFAULT_LIMIT), 1, MAX_LIMIT);
  const refresh = url.searchParams.get("refresh") === "1";

  const db = getDb();
  const total = Number((db.prepare("SELECT COUNT(*) AS n FROM players").get() as { n: number } | undefined)?.n ?? 0);
  const rows = db
    .prepare("SELECT id, name FROM players WHERE id > ? ORDER BY id ASC LIMIT ?")
    .all(cursor, limit) as unknown as PlayerDbRow[];

  let index = cursor;
  let processed = 0;
  let saved = 0;
  let skipped = 0;
  let failed = 0;
  let blocked = false;
  let errorStreak = 0;
  let rawBytes = 0;
  let slimBytes = 0;
  let decodedBytes = 0;
  const failures: { playerId: number; error: string }[] = [];

  for (const row of rows) {
    if (!refresh && hasPlayerCareer(row.id)) {
      skipped += 1;
      processed += 1;
      index = row.id;
      continue;
    }

    const fetched = await fetchPlayerData(row.id);
    if (!fetched.ok) {
      failed += 1;
      failures.push({ playerId: row.id, error: fetched.error });
      console.warn(`[db/seed-careers] ${row.id} failed: ${fetched.error}`);

      if (fetched.retryable) {
        // 限流 / 网络：cursor 停在上一名处理完的球员，稍后从同一名重试。
        blocked = true;
        break;
      }

      if (/^HTTP 5\d\d$/.test(fetched.error)) {
        errorStreak += 1;
        if (errorStreak >= OUTAGE_STREAK) {
          blocked = true;
          break;
        }
      } else {
        errorStreak = 0;
        setMeta(`seedpc:err:${row.id}`, fetched.error);
      }

      processed += 1;
      index = row.id;
      if (index < Number.MAX_SAFE_INTEGER) await sleep(REQUEST_GAP_MS);
      continue;
    }

    try {
      const record = asRecord(fetched.parsed);
      const slim = slimCareer(fetched.parsed);
      const encoded = encodeCareerPayload(slim);
      const name =
        typeof record?.name === "string" && record.name.trim()
          ? record.name.trim()
          : row.name?.trim() || String(row.id);
      if (!upsertPlayerCareer(row.id, name, encoded)) {
        throw new Error("upsert rejected (invalid id / empty payload)");
      }
      const jsonBytes = careerPayloadJsonBytes(slim);
      setMeta(
        `seedpc:${row.id}`,
        JSON.stringify({ size: encoded.length, decodedBytes: jsonBytes, rawBytes: fetched.text.length, at: Date.now() }),
      );
      saved += 1;
      rawBytes += fetched.text.length;
      slimBytes += encoded.length;
      decodedBytes += jsonBytes;
      errorStreak = 0;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      failures.push({ playerId: row.id, error: message });
      setMeta(`seedpc:err:${row.id}`, message);
    }

    processed += 1;
    index = row.id;
    if (index < Number.MAX_SAFE_INTEGER) await sleep(REQUEST_GAP_MS);
  }

  const maxIdRow = db.prepare("SELECT MAX(id) AS max_id FROM players").get() as { max_id: number | null } | undefined;
  const done = index >= (maxIdRow?.max_id ?? 0);
  const partial = !done && !blocked;

  return NextResponse.json({
    done,
    cursor: index,
    nextCursor: index,
    processed,
    saved,
    skipped,
    failed,
    total,
    blocked,
    partial,
    refresh,
    rawBytes,
    slimBytes,
    decodedBytes,
    failures,
    elapsedMs: Date.now() - started,
  });
}
