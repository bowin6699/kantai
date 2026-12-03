#!/usr/bin/env node
/**
 * lib/fmSnapshot.ts（「今天」快照 ≤120s 新鲜度门槛）与 lib/localMatchTime.ts
 * （本地镜像 updated_at 毫秒/秒兼容格式化）的离线单测。不联网、不碰真实缓存。
 *
 * 覆盖：
 *   ① 新鲜快照 + `{ maxAgeMs: 120000 }` 返回 body，常量导出正确；
 *   ② mtime 121s 前 → 过期返回 null；119s 前 → 仍新鲜；
 *   ③ 历史日期 key 不传 opts、mtime 6 天前 → 返回 body（默认 7 天不受影响）；
 *   ④ 历史日期 key 不传 opts、mtime 8 天前 → null；
 *   ⑤ `FM_SNAPSHOT=0` → null（测完恢复原值）；
 *   ⑥ `formatLocalMirrorUpdatedAt`：毫秒值输出北京时间 11/27 23:44、秒值与毫秒值
 *      一致、非法值（null/0/负数/garbage）统一回退「未知」。
 *
 * 关键点：`SNAPSHOT_DIR` 在 lib/fmSnapshot.ts 模块加载时就解析，所以必须先设置
 * `FM_SNAPSHOT_DIR` 指向 os.tmpdir() 下的临时目录，再 import 被测模块；
 * 测试结束删除临时目录，绝不读写 `.data/fm-cache`。
 *
 * 运行：node scripts/test-fm-snapshot.mjs
 * 退出码：0 全过 / 1 有失败
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// ------------------------------------------------------- 先定目录，再导入模块
const TEST_DIR = await mkdtemp(path.join(tmpdir(), "fm-snapshot-test-"));
process.env.FM_SNAPSHOT_DIR = TEST_DIR;

const originalSnapshotFlag = process.env.FM_SNAPSHOT;
delete process.env.FM_SNAPSHOT; // 默认走「开启」路径；⑤ 里临时关闭

// Node 原生跑 .ts 会打 MODULE_TYPELESS_PACKAGE_JSON / Type Stripping 提示；
// 这是测试进程的 ESM 加载细节，和被测逻辑无关，导入期间临时压掉保持输出干净。
const emitWarning = process.emitWarning.bind(process);
process.emitWarning = (warning, ...args) => {
  const code = typeof args[0] === "string" ? args[0] : args[0]?.code;
  const text = typeof warning === "string" ? warning : (warning?.message ?? "");
  if (code === "MODULE_TYPELESS_PACKAGE_JSON" || /Type Stripping/i.test(text)) return;
  emitWarning(warning, ...args);
};

const fmSnapshotUrl = new URL("../lib/fmSnapshot.ts", import.meta.url);
const { readSnapshot, TODAY_SNAPSHOT_MAX_AGE_MS } = await import(fmSnapshotUrl.href);
const localMatchTimeUrl = new URL("../lib/localMatchTime.ts", import.meta.url);
const { formatLocalMirrorUpdatedAt } = await import(localMatchTimeUrl.href);
process.emitWarning = emitWarning;

// ------------------------------------------------------------------- 测试框架
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const DAY_MS = 24 * 60 * 60 * 1000;
const TODAY_KEY = "data/matches?date=20261202";
const HISTORY_KEY = "data/matches?date=20261126";
const BODY_TODAY = '{"leagues":[{"id":47,"name":"Premier League"}]}';
const BODY_HISTORY = '{"leagues":[]}';

/** 与 lib/fmSnapshot.ts 的 fileFor() 同一存储方案：<sha1(key)>.json。 */
function snapshotFile(key) {
  const hash = createHash("sha1").update(key).digest("hex");
  return path.join(TEST_DIR, `${hash}.json`);
}

/** 直接写快照文件（可选把 mtime 改成指定时刻），用于模拟新鲜/陈旧快照。 */
async function writeSnapshot(key, body, mtimeMs) {
  const file = snapshotFile(key);
  await writeFile(file, body, "utf8");
  if (mtimeMs !== undefined) {
    const at = new Date(mtimeMs);
    await utimes(file, at, at);
  }
  return file;
}

// ========================================================== readSnapshot 门槛
test("[常量] TODAY_SNAPSHOT_MAX_AGE_MS = 120000", () => {
  assert.equal(TODAY_SNAPSHOT_MAX_AGE_MS, 120_000);
});

test("[readSnapshot] 新鲜快照 + maxAgeMs:120000 返回 body", async () => {
  await writeSnapshot(TODAY_KEY, BODY_TODAY);
  const got = await readSnapshot(TODAY_KEY, { maxAgeMs: TODAY_SNAPSHOT_MAX_AGE_MS });
  assert.equal(got, BODY_TODAY);
});

test("[readSnapshot] mtime 119s 前仍算新鲜（≤120s）", async () => {
  await writeSnapshot(TODAY_KEY, BODY_TODAY, Date.now() - 119_000);
  const got = await readSnapshot(TODAY_KEY, { maxAgeMs: TODAY_SNAPSHOT_MAX_AGE_MS });
  assert.equal(got, BODY_TODAY);
});

test("[readSnapshot] mtime 121s 前 → 过期返回 null", async () => {
  await writeSnapshot(TODAY_KEY, BODY_TODAY, Date.now() - 121_000);
  const got = await readSnapshot(TODAY_KEY, { maxAgeMs: TODAY_SNAPSHOT_MAX_AGE_MS });
  assert.equal(got, null, "121s > 120s，陈旧快照不能当实时比分顶上");
});

test("[readSnapshot] 历史 key 不传 opts，mtime 6 天前 → body（默认 7 天）", async () => {
  await writeSnapshot(HISTORY_KEY, BODY_HISTORY, Date.now() - 6 * DAY_MS);
  assert.equal(await readSnapshot(HISTORY_KEY), BODY_HISTORY);
  // 同一份 6 天文件若走「今天」门槛则必须过期 —— 门禁只影响传参调用，不改默认。
  assert.equal(
    await readSnapshot(HISTORY_KEY, { maxAgeMs: TODAY_SNAPSHOT_MAX_AGE_MS }),
    null,
  );
});

test("[readSnapshot] 历史 key 不传 opts，mtime 8 天前 → null", async () => {
  await writeSnapshot(HISTORY_KEY, BODY_HISTORY, Date.now() - 8 * DAY_MS);
  assert.equal(await readSnapshot(HISTORY_KEY), null);
});

test("[readSnapshot] 不存在的 key → null", async () => {
  assert.equal(await readSnapshot("data/matches?date=19000101"), null);
});

test("[readSnapshot] FM_SNAPSHOT=0 → null（测完恢复原值）", async () => {
  await writeSnapshot(TODAY_KEY, BODY_TODAY);
  process.env.FM_SNAPSHOT = "0";
  try {
    assert.equal(await readSnapshot(TODAY_KEY, { maxAgeMs: TODAY_SNAPSHOT_MAX_AGE_MS }), null);
  } finally {
    if (originalSnapshotFlag === undefined) delete process.env.FM_SNAPSHOT;
    else process.env.FM_SNAPSHOT = originalSnapshotFlag;
  }
});

// ==================================================== formatLocalMirrorUpdatedAt
test("[formatLocalMirrorUpdatedAt] 毫秒时间戳 → 北京时间 11/27 23:44", () => {
  // 1795794259563 = 2026-11-27T15:44:19.563Z = 北京时间 11/27 23:44。
  const zh = formatLocalMirrorUpdatedAt(1795794259563);
  assert.match(zh, /11\/27/, `应显示北京时间日期，实际：${zh}`);
  assert.match(zh, /23:44/, `应显示北京时间时分，实际：${zh}`);
});

test("[formatLocalMirrorUpdatedAt] 秒级时间戳与毫秒值输出一致", () => {
  assert.equal(
    formatLocalMirrorUpdatedAt(1795794259),
    formatLocalMirrorUpdatedAt(1795794259563),
  );
});

test("[formatLocalMirrorUpdatedAt] 数字字符串按时间戳处理", () => {
  assert.match(formatLocalMirrorUpdatedAt("1795794259563"), /11\/27/);
});

test("[formatLocalMirrorUpdatedAt] null/undefined/0/负数/garbage → 未知", () => {
  for (const bad of [null, undefined, 0, -1, "", "garbage", Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(formatLocalMirrorUpdatedAt(bad), "未知", `非法值 ${String(bad)} 应回退「未知」`);
  }
});

// ==================================================================== 运行器
let passed = 0;
const failures = [];

try {
  for (const { name, fn } of tests) {
    try {
      await fn();
      passed += 1;
      console.log(`  \u2713 ${name}`);
    } catch (err) {
      failures.push({ name, err });
      console.error(`  \u2717 ${name}`);
      console.error(`    ${err?.message ?? err}`);
    }
  }
} finally {
  // 恢复环境变量并清掉临时目录，进程内测试不留下任何垃圾。
  if (originalSnapshotFlag === undefined) delete process.env.FM_SNAPSHOT;
  else process.env.FM_SNAPSHOT = originalSnapshotFlag;
  await rm(TEST_DIR, { recursive: true, force: true });
}

console.log("");
if (failures.length > 0) {
  console.error(`失败 ${failures.length} 条，通过 ${passed}/${tests.length} 条`);
  for (const { name, err } of failures) {
    console.error(`\n--- ${name} ---\n${err?.stack ?? err}`);
  }
  process.exitCode = 1;
} else {
  console.log(`全部通过：通过 ${passed}/${tests.length} 条`);
}
