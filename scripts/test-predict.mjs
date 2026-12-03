#!/usr/bin/env node
/**
 * 赛前预测模型离线校验脚本。
 *
 *   node scripts/test-predict.mjs
 *
 * 做的事：
 * 1. 把 erasable-TS 的 `lib/db.ts` / `lib/predict.ts` 复制成临时 `.mts` 再动态 import
 *    （仓库用路径别名 `@/lib/db`，Node 直接跑 TS 时替换成相对路径即可）；
 * 2. 用真实 SQLite 数据构建模型，对 3 + 2 场不同类型的未开赛场次打印胜平负概率、
 *    最可能比分、预期进球、大 2.5 球概率，并断言概率和为 1、强弱关系符合预期；
 * 3. 校验接口语义：已完赛 / 已取消 / 不存在的比赛必须返回 ok:false；
 * 4. 校验性能：首次预测（含构建模型）与热预测平均耗时都必须 < 300ms；
 * 5. 用 2026-09-01 作时间切点做一次离线回测（准确率 / logloss / Brier），
 *    并和「常量主平客基线」对比，确认模型确实有信息量。
 *
 * 不修改任何文件，不访问网络；数据库路径默认 <repo>/.data/onefootball.db，
 * 也可以用 ONEFOOTBALL_DB 覆盖。
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbPath = process.env.ONEFOOTBALL_DB ?? path.join(repoRoot, ".data", "onefootball.db");

if (!fs.existsSync(dbPath)) {
  console.error(`找不到本地数据库：${dbPath}`);
  console.error("请先准备 .data/onefootball.db（或用 ONEFOOTBALL_DB 指定路径）。");
  process.exit(1);
}

process.chdir(repoRoot);
process.env.ONEFOOTBALL_DB = dbPath;

/* ------------------------------------------------------------------ *
 * 把两条 TS 源文件复制到临时目录，绕开 Next 的路径别名
 * ------------------------------------------------------------------ */

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "onefootball-predict-"));
const dbMirror = path.join(tempDir, "db.mts");
const predictMirror = path.join(tempDir, "predict.mts");

fs.writeFileSync(dbMirror, fs.readFileSync(path.join(repoRoot, "lib", "db.ts"), "utf8"));
fs.writeFileSync(
  predictMirror,
  fs
    .readFileSync(path.join(repoRoot, "lib", "predict.ts"), "utf8")
    .replaceAll('"@/lib/db"', '"./db.mts"'),
);

const predictModule = await import(pathToFileURL(predictMirror).href);
const dbModule = await import(pathToFileURL(dbMirror).href);

const {
  PREDICT_PARAMS,
  PREDICTION_DISCLAIMER,
  buildModelFromMatches,
  clearPredictionCache,
  datasetVersion,
  getMatchPrediction,
  loadCompletedMatches,
  predictWithModel,
} = predictModule;
const { closeDb, getDb, getMatch, getTeam } = dbModule;

const pct = (value) => `${(value * 100).toFixed(1)}%`;
const scoreText = (score) => `${score.home}-${score.away} (${(score.probability * 100).toFixed(1)}%)`;
const teamName = (teamId) => {
  const team = getTeam(teamId);
  return team?.zh_name || team?.name || String(teamId);
};

console.log("== One Football 赛前预测模型 · 离线校验 ==");
console.log(`数据库：${dbPath}`);
console.log(`数据版本：${datasetVersion()}`);
console.log(
  "参数：" +
    `模型 ${PREDICT_PARAMS.model} · K=${PREDICT_PARAMS.eloK} · 初始分=${PREDICT_PARAMS.eloInitial} · ` +
    `主场加成=${PREDICT_PARAMS.homeAdvantage} · 半衰期=${PREDICT_PARAMS.halfLifeDays}天 · ` +
    `收缩=${PREDICT_PARAMS.shrinkMatches}场 · Elo权重=${PREDICT_PARAMS.blendElo}`,
);

/* ------------------------------------------------------------------ *
 * 1. 代表性比赛
 * ------------------------------------------------------------------ */

const CASES = [
  { matchId: 5881226, type: "强队主场打弱队（极端强弱）" }, // 德甲：拜仁 vs 科隆
  { matchId: 5795517, type: "势均力敌" }, // 英超：布伦特福德 vs 埃弗顿
  { matchId: 5881236, type: "强队客场" }, // 德甲：汉堡 vs 拜仁
  { matchId: 5795522, type: "强队主场（中等差距）" }, // 英超：曼城 vs 富勒姆
  { matchId: 5795523, type: "强队客场（强强对话）" }, // 英超：纽卡斯尔 vs 阿森纳
];

const results = new Map();

for (const [index, testCase] of CASES.entries()) {
  const match = getMatch(testCase.matchId);
  assert.ok(match, `比赛 ${testCase.matchId} 不存在`);
  const matchName = `${teamName(match.home_id)} vs ${teamName(match.away_id)}`;
  const outcome = getMatchPrediction(testCase.matchId);

  assert.equal(outcome.ok, true, `${matchName}（${testCase.type}）应能预测：${JSON.stringify(outcome)}`);
  const prediction = outcome.prediction;

  // 基本不变量
  const sum = prediction.homeWin + prediction.draw + prediction.awayWin;
  assert.ok(Math.abs(sum - 1) < 1e-9, `概率和应为 1，实际 ${sum}`);
  for (const value of [prediction.homeWin, prediction.draw, prediction.awayWin]) {
    assert.ok(value >= 0 && value <= 1, `概率越界：${value}`);
  }
  assert.equal(prediction.topScorelines.length, 3, "应给出 3 个最可能比分");
  for (let i = 1; i < prediction.topScorelines.length; i++) {
    assert.ok(
      prediction.topScorelines[i - 1].probability >= prediction.topScorelines[i].probability,
      "最可能比分应按概率降序",
    );
  }
  assert.ok(prediction.over25 >= 0 && prediction.over25 <= 1, "大 2.5 球概率越界");
  assert.ok(
    Number.isFinite(prediction.expectedGoals.home) && prediction.expectedGoals.home > 0,
    "主队预期进球无效",
  );
  assert.ok(
    Number.isFinite(prediction.expectedGoals.away) && prediction.expectedGoals.away > 0,
    "客队预期进球无效",
  );
  assert.equal(prediction.disclaimer, PREDICTION_DISCLAIMER, "预测结果必须带免责声明");

  results.set(testCase.matchId, prediction);

  console.log(`\n[${index + 1}] ${testCase.type} · ${matchName}（matchId ${testCase.matchId}）`);
  console.log(
    `    主胜 ${pct(prediction.homeWin)} | 平局 ${pct(prediction.draw)} | 客胜 ${pct(prediction.awayWin)}` +
      ` | 概率和 ${sum.toFixed(12)}`,
  );
  console.log(
    `    最可能比分 ${scoreText(prediction.topScorelines[0])}；其他：` +
      prediction.topScorelines
        .slice(1)
        .map(scoreText)
        .join("、"),
  );
  console.log(
    `    预期进球 ${prediction.expectedGoals.home.toFixed(2)} - ${prediction.expectedGoals.away.toFixed(2)}` +
      ` | 大 2.5 球 ${pct(prediction.over25)} | Elo ${prediction.elo.home} vs ${prediction.elo.away}`,
  );
}

// 强弱关系断言：模型必须能区分「强主场」「势均力敌」「强客场」。
const strongHome = results.get(5881226);
assert.ok(
  strongHome.homeWin > 0.75,
  `强队主场打弱队的主胜概率应 > 75%，实际 ${pct(strongHome.homeWin)}`,
);
assert.ok(
  strongHome.homeWin > 0.85,
  `极端强弱的主胜概率应 > 85%，实际 ${pct(strongHome.homeWin)}`,
);

const balanced = results.get(5795517);
assert.ok(
  Math.abs(balanced.homeWin - balanced.awayWin) < 0.2,
  `势均力敌场次的主客胜概率差应 < 20 个百分点，实际 ${pct(balanced.homeWin)} vs ${pct(balanced.awayWin)}`,
);
assert.ok(balanced.draw > 0.2, `势均力敌场次的平局概率应 > 20%，实际 ${pct(balanced.draw)}`);

const strongAway = results.get(5881236);
assert.ok(
  strongAway.awayWin > 0.6,
  `强队客场作战的客胜概率应 > 60%，实际 ${pct(strongAway.awayWin)}`,
);

console.log("\n强弱关系断言全部通过：极端强弱主胜 > 85%、势均力敌主客差 < 20pp、强队客场客胜 > 60%。");

/* ------------------------------------------------------------------ *
 * 2. 接口语义：已完赛 / 已取消 / 不存在
 * ------------------------------------------------------------------ */

console.log("\n== 接口语义校验 ==");
const firstFinished = getDb()
  .prepare(
    "SELECT id FROM matches WHERE status = 'FT' AND home_score IS NOT NULL AND utc_time IS NOT NULL ORDER BY utc_time DESC LIMIT 1",
  )
  .get();
const finishedOutcome = getMatchPrediction(firstFinished.id);
assert.equal(finishedOutcome.ok, false, "已完赛的比赛不应给出赛前预测");
assert.equal(finishedOutcome.reason, "match_started");

const cancelled = getDb().prepare("SELECT id FROM matches WHERE status = 'cancelled' LIMIT 1").get();
if (cancelled) {
  const cancelledOutcome = getMatchPrediction(cancelled.id);
  assert.equal(cancelledOutcome.ok, false, "已取消的比赛不应给出赛前预测");
  assert.equal(cancelledOutcome.reason, "match_cancelled");
}

const missingOutcome = getMatchPrediction(987654321);
assert.equal(missingOutcome.ok, false, "不存在的比赛不应给出预测");
assert.equal(missingOutcome.reason, "match_not_found");
console.log("已完赛 → match_started；已取消 → match_cancelled；不存在 → match_not_found。");

/* ------------------------------------------------------------------ *
 * 3. 性能：首次（含构建模型）与热预测都要 < 300ms
 * ------------------------------------------------------------------ */

console.log("\n== 性能校验（要求单次预测 < 300ms）==");
clearPredictionCache();
const coldStart = performance.now();
const cold = getMatchPrediction(5881226);
const coldMs = performance.now() - coldStart;
assert.equal(cold.ok, true, "冷启动预测应成功");

const warmRounds = 50;
const warmStart = performance.now();
for (let i = 0; i < warmRounds; i++) getMatchPrediction(5881226);
const warmMs = (performance.now() - warmStart) / warmRounds;

assert.ok(coldMs < 300, `冷启动预测耗时 ${coldMs.toFixed(1)}ms，超过 300ms`);
assert.ok(warmMs < 300, `热预测平均耗时 ${warmMs.toFixed(3)}ms，超过 300ms`);
console.log(
  `冷启动（含全量构建模型）${coldMs.toFixed(1)}ms；热预测平均 ${warmMs.toFixed(3)}ms（${warmRounds} 次）。`,
);

/* ------------------------------------------------------------------ *
 * 4. 回测：2026-09-01 之后完赛的比赛
 * ------------------------------------------------------------------ */

console.log("\n== 回测（模型只用 2026-09-01 之前的赛果）==");
const cutoff = Date.parse("2026-09-01T00:00:00Z");
const nowMs = Date.now();
const allRows = loadCompletedMatches();
const backtestModel = buildModelFromMatches(cutoff, allRows, "backtest");

// 训练期（<= cutoff）的常量主/平/客基线，作为对照。
const baseCounts = { home: 0, draw: 0, away: 0 };
for (const row of allRows) {
  if (row.utcMs > cutoff) continue;
  if (row.homeScore > row.awayScore) baseCounts.home++;
  else if (row.homeScore < row.awayScore) baseCounts.away++;
  else baseCounts.draw++;
}
const baseTotal = baseCounts.home + baseCounts.draw + baseCounts.away;
const naive = [baseCounts.home / baseTotal, baseCounts.draw / baseTotal, baseCounts.away / baseTotal];

let validated = 0;
let correct = 0;
let logloss = 0;
let naiveLogloss = 0;
let brier = 0;

for (const row of allRows) {
  if (row.utcMs <= cutoff || row.utcMs > nowMs) continue;
  const prediction = predictWithModel(backtestModel, {
    id: row.id,
    league_id: row.leagueId,
    utc_time: row.utcTime,
    home_id: row.homeId,
    away_id: row.awayId,
    home_score: row.homeScore,
    away_score: row.awayScore,
    status: "FT",
    round: null,
    updated_at: 0,
  });
  if (!prediction) continue;

  validated++;
  const probabilities = [prediction.homeWin, prediction.draw, prediction.awayWin];
  const actualIndex = row.homeScore > row.awayScore ? 0 : row.homeScore < row.awayScore ? 2 : 1;
  logloss += -Math.log(Math.max(probabilities[actualIndex], 1e-15));
  naiveLogloss += -Math.log(Math.max(naive[actualIndex], 1e-15));
  for (let i = 0; i < 3; i++) {
    brier += (probabilities[i] - (i === actualIndex ? 1 : 0)) ** 2;
  }
  let bestIndex = 0;
  for (let i = 1; i < 3; i++) if (probabilities[i] > probabilities[bestIndex]) bestIndex = i;
  if (bestIndex === actualIndex) correct++;
}

assert.ok(validated > 5000, `回测样本太少：${validated}`);
const accuracy = correct / validated;
const modelLogloss = logloss / validated;
const naiveAvgLogloss = naiveLogloss / validated;
const modelBrier = brier / validated;

assert.ok(
  modelLogloss < naiveAvgLogloss,
  `模型 logloss ${modelLogloss.toFixed(4)} 应优于常量基线 ${naiveAvgLogloss.toFixed(4)}`,
);

console.log(
  `训练期常量基线：主胜 ${pct(naive[0])} / 平局 ${pct(naive[1])} / 客胜 ${pct(naive[2])}`,
);
console.log(
  `验证集 ${validated} 场（有足够历史、2026-09-01 之后完赛）：` +
    `准确率 ${pct(accuracy)} | logloss ${modelLogloss.toFixed(4)} | Brier ${modelBrier.toFixed(4)}`,
);
console.log(
  `对照常量基线 logloss ${naiveAvgLogloss.toFixed(4)} → 模型更优（-${(naiveAvgLogloss - modelLogloss).toFixed(4)}）。`,
);

closeDb();
fs.rmSync(tempDir, { recursive: true, force: true });

console.log("\n全部校验通过 ✓");
console.log(`免责声明：${PREDICTION_DISCLAIMER}。`);
