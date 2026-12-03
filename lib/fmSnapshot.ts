/**
 * 上游响应磁盘快照 —— 限流/上游抖动时的「降级但不报错」层。
 *
 * 为什么需要：令牌桶（lib/upstreamGuard.ts）拿不到令牌时，如果我们直接抛错，
 * 页面会掉进「本地镜像」并显示「本地存档」横幅 —— 那比慢 20 秒更吓人。
 * 有了快照，用户在限流期间看到的只是「几十秒前的数据」，页面和行为完全正常。
 *
 * 存储：`.data/fm-cache/<sha1(key)>.json`，只存 fotmob 的 2xx JSON 原文
 * （新闻列表除外 —— 它要按 lang 做翻译整形）。默认 7 天过期，单条上限 1.5MB。
 *
 * 运维开关：`FM_SNAPSHOT=0` 关闭快照（读写都跳过）。
 */

import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

const SNAPSHOT_DIR = path.resolve(".data/fm-cache");
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 1_500_000;

function enabled(): boolean {
  return process.env.FM_SNAPSHOT !== "0";
}

function fileFor(key: string): string {
  const hash = createHash("sha1").update(key).digest("hex");
  return path.join(SNAPSHOT_DIR, `${hash}.json`);
}

let dirReady: Promise<void> | null = null;

function ensureDir(): Promise<void> {
  if (!dirReady) {
    dirReady = fs.mkdir(SNAPSHOT_DIR, { recursive: true }).then(() => undefined);
    dirReady.catch(() => {
      dirReady = null;
    });
  }
  return dirReady;
}

/**
 * 写入去重：同一个 key 的内容没变就不用重写磁盘。
 * 500 人在线时每个请求都会「成功返回」，没有这层去重会变成持续的小文件写风暴。
 */
const lastWritten = new Map<string, { digest: string; at: number }>();
const REWRITE_MS = 10 * 60_000;
const WRITE_MEMO_MAX = 2_000;

function shouldWrite(key: string, body: string, digest: string, now: number): boolean {
  const prev = lastWritten.get(key);
  if (prev && prev.digest === digest && now - prev.at < REWRITE_MS) return false;
  if (lastWritten.size > WRITE_MEMO_MAX) lastWritten.clear();
  lastWritten.set(key, { digest, at: now });
  return true;
}

/**
 * 保存一份上游 JSON 原文（fire-and-forget，不要 await，不能拖慢响应）。
 * 超过大小上限或写盘失败都静默忽略 —— 快照是可选增强，不能影响主链路。
 */
export function saveSnapshot(key: string, body: string): void {
  if (!enabled() || !body || body.length > MAX_BYTES) return;
  const digest = createHash("sha1").update(body).digest("hex");
  if (!shouldWrite(key, body, digest, Date.now())) return;
  void (async () => {
    try {
      await ensureDir();
      await fs.writeFile(fileFor(key), body, "utf8");
    } catch {
      /* 快照写失败不影响主链路 */
    }
  })();
}

/** 读取快照；不存在/过期/损坏都返回 null。 */
export async function readSnapshot(key: string): Promise<string | null> {
  if (!enabled()) return null;
  try {
    const file = fileFor(key);
    const stat = await fs.stat(file);
    if (!stat.isFile() || Date.now() - stat.mtimeMs > MAX_AGE_MS) return null;
    const body = await fs.readFile(file, "utf8");
    return body.length > 0 ? body : null;
  } catch {
    return null;
  }
}

/** 快照目录统计（给 /api/health/upstream 看，判断快照是否在正常工作）。 */
export async function snapshotStats(): Promise<{ files: number; bytes: number } | null> {
  if (!enabled()) return null;
  try {
    const names = await fs.readdir(SNAPSHOT_DIR);
    let bytes = 0;
    for (const name of names.slice(0, 5000)) {
      try {
        const stat = await fs.stat(path.join(SNAPSHOT_DIR, name));
        if (stat.isFile()) bytes += stat.size;
      } catch {
        /* 单个文件读不到就跳过 */
      }
    }
    return { files: names.length, bytes };
  } catch {
    return null;
  }
}
