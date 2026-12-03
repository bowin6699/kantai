#!/usr/bin/env node
/**
 * Smoke test for lib/imageCache.ts (Node 24 runs the .ts module directly).
 *
 *   node scripts/img-smoke.mjs
 *
 * Picks a real FotMob image URL from the team payload served by the dev proxy,
 * then asserts:
 *   1. the first `fetchAndCache()` call downloads and writes a file,
 *   2. the second call is a cache hit and does not touch the file (mtime),
 *   3. `localImage()`/host filtering behave as specified.
 * Test files are removed afterwards.
 *
 * Notes:
 * - `squad.members` in the team payload carry no `imageUrl` (checked against
 *   team 10260), so the script uses the first `imageUrl` found anywhere in the
 *   payload and falls back to the team crest URL.
 * - Node prints a harmless MODULE_TYPELESS_PACKAGE_JSON warning while loading
 *   the `.ts` module: `package.json` has no `"type": "module"` (editing it is
 *   outside this task's file boundary).
 */

import { rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  fetchAndCache,
  isCacheableImageUrl,
  localImage,
} from "../lib/imageCache.ts";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(ROOT);

const BASE = process.env.IMG_SMOKE_BASE ?? "http://localhost:3000";
const TEAM_ID = 10260;
const FALLBACK_URL = `https://images.fotmob.com/image_resources/logo/teamlogo/${TEAM_ID}.png`;

function fail(message) {
  throw new Error(`IMG_SMOKE_FAIL ${message}`);
}

function assert(condition, message) {
  if (!condition) fail(message);
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) fail(`GET ${url} -> HTTP ${res.status}`);
  return res.json();
}

/** First `imageUrl` string anywhere in the team payload. */
function firstImageUrl(node) {
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== "object") continue;
    if (typeof current.imageUrl === "string" && current.imageUrl.startsWith("https://")) {
      return current.imageUrl;
    }
    for (const value of Object.values(current)) {
      if (value && typeof value === "object") stack.push(value);
    }
  }
  return null;
}

function metaPathFor(filePath) {
  return filePath.replace(/\.[a-z0-9]+$/, ".json");
}

async function removeEntry(result) {
  if (!result) return;
  await rm(result.filePath, { force: true });
  await rm(metaPathFor(result.filePath), { force: true });
}

let first = null;
let second = null;

try {
  /* ------------------------- URL helper assertions ------------------------ */
  assert(
    localImage("https://images.fotmob.com/a.png") ===
      `/api/img?u=${encodeURIComponent("https://images.fotmob.com/a.png")}`,
    "localImage should proxy FotMob URLs",
  );
  assert(localImage("/icon.svg") === "/icon.svg", "localImage should keep relative sources");
  assert(
    localImage("data:image/png;base64,AAAA") === "data:image/png;base64,AAAA",
    "localImage should keep data URLs",
  );
  assert(
    localImage("https://example.com/a.png") === "https://example.com/a.png",
    "localImage should not proxy non-FotMob hosts",
  );
  assert(!isCacheableImageUrl("http://images.fotmob.com/a.png"), "http must be rejected");
  assert(!isCacheableImageUrl("https://fotmob.com.evil.example/a.png"), "lookalike host must be rejected");
  assert(!isCacheableImageUrl("https://notfotmob.com/a.png"), "other hosts must be rejected");
  assert(isCacheableImageUrl(FALLBACK_URL), "FotMob CDN URL must be accepted");

  let rejected = false;
  try {
    await fetchAndCache("https://example.com/a.png");
  } catch {
    rejected = true;
  }
  assert(rejected, "fetchAndCache should reject non-FotMob URLs instead of fetching them");

  /* ----------------------------- pick image ------------------------------ */
  const team = await getJson(`${BASE}/api/fm/data/teams?id=${TEAM_ID}`);
  const url = firstImageUrl(team) ?? FALLBACK_URL;
  console.log(`IMG_SMOKE_URL ${url}`);

  // Reset any pre-existing cache entry so the first call is a real download.
  const warm = await fetchAndCache(url);
  await removeEntry(warm);

  first = await fetchAndCache(url);
  assert(!first.cached, "first call should download (cached=false)");
  assert(first.size > 0, "first call wrote an empty file");
  assert(first.contentType.startsWith("image/"), `unexpected content type ${first.contentType}`);

  const firstStat = await stat(first.filePath);
  assert(firstStat.size === first.size, "reported size differs from file size");

  second = await fetchAndCache(url);
  assert(second.cached, "second call should hit the cache (cached=true)");
  assert(second.filePath === first.filePath, "cache hit used a different path");

  const secondStat = await stat(second.filePath);
  assert(
    secondStat.mtimeMs === firstStat.mtimeMs,
    "second call rewrote the file (mtime changed)",
  );
  assert(second.size === first.size, "size changed between download and cache hit");
  assert(second.contentType === first.contentType, "content type changed between calls");

  console.log(
    `IMG_SMOKE_OK type=${first.contentType} bytes=${first.size} ` +
      `mtime=${new Date(firstStat.mtimeMs).toISOString()} file=${first.filePath}`,
  );
} finally {
  await removeEntry(first);
  await removeEntry(second);
}