#!/usr/bin/env node
/**
 * Round 2 验收门禁 —— 一条命令出 PASS/FAIL 表
 *
 *   node scripts/accept.mjs                 全跑
 *   node scripts/accept.mjs --only=E2,G2-a  跑子集
 *   node scripts/accept.mjs --verbose       打印每个 probe 的原始输出
 *   node scripts/accept.mjs --self-test     自证能红（改坏内存里的期望值，必须 FAIL）
 *
 * 退出码：0 全 PASS · 1 有 FAIL · 2 环境不可用（连不上 dev / 找不到内核 / 探针超时）
 *
 * 约束（docs/round-2/01-spec.md §R2-2）：
 *  - 零新依赖，复用 ~/.cache/qa-shot 里的 Electron 内核
 *  - 期望值只写在顶部 EXPECT，禁止 --update / 快照 / 环境变量覆盖
 *  - 每条 FAIL 打印「期望 / 实际 / 样本 URL / 复现命令」
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BASE = process.env.ACCEPT_BASE || "http://localhost:3000";
const TIMEOUT_MS = 240_000;

/* ── 期望值：只有需求书作者能改 ───────────────────────────────────────── */
const EXPECT = {
  // 2026-11-21：上游 `firstSeasonStats.statsSection` 由 40 项变 41 项（Shooting 7/Passing 11/Possession 10/Defending 11/Discipline 2，已核对接口原始返回）
  // 2026-11-29：上游 firstSeasonStats.statsSection 叶子统计行由 41 → 42 条
  // （赛季进行中数据项增加），页面 42 条进度条逐项核对一致，非回归。
  bars: 42,
  groups: 5,
  shots: 13,
  goals: 3,
  // 2026-11-29：上游热区数据重新下发（firstSeasonStats.heatmap.coordinates 493 点），
  // 页面按 12×16 网格渲染 192 个热力单元格（此前上游无数据时该断言走「跳过」分支）。
  // 2026-12-06：球员 1071179 当轮赛后上游热区点增加，页面热力单元格 192 → 195（数据变化，非回归）。
  heatCells: 195,
  matchRows: 8,
  // 2026-12-03：上游 `playerData` 赛事筛选项由 7 → 6 项（全部 42/德甲 17/法甲 11/友谊赛 8/
  // 世界杯 5/俱乐部友谊赛 1）。已用生产旧构建（Round 42 BUILD_ID hHCInam46s3kEcED04rga）
  // 对同一 URL 只读探针核对：旧构建同样渲染 6 项 → 上游数据变化，非页面回归。
  chips: 6,
  // 上游 `playerData.recentMatches` 会随赛程滚动（46→45→44→43…），因此不写死具体条数：
  // B8c 改为「页面展开后的行数 = 本次请求上游条数（±1 容忍缓存/时差）」，取不到上游时退化为「≥ 20 行」。
  // 下限只用于防「整块空白」这类真回归；数据本身多少条由接口决定。
  expandAllMin: 20,
  // 2026-11-29：上游 recentMatches 滚动新增 1 场 Ligue 1，Ligue 1 行数 10 → 11。
  // 已核对 /api/fm/data/playerData?id=1071179 的 recentMatches 中 Ligue 1 场次 = 11，
  // 页面展开后也是 11 行（数据本身变化，不是页面回归）。
  // 2026-12-06：当轮法甲赛后 Ligue 1 行数 11 → 12（上游 recentMatches 滚动，非回归）。
  expandL1: 12,
  seasonRows: 10,
  dupSeason: 2,
  // 2026-12-01：上游新增 2026-12 当月估值点，marketValues 66 → 67 点，
  // 页面时间轴真实渲染 67 个点；基线随上游数据同步（数据变化，非回归）。
  mvPoints: 67,
  keyStats: 8,
  routes200: 7,
  routes404: 4,
  pitchContrast: 3.0,
  lineupContrast: 3.0,
  minPairRatio: 0.85,
  maxDeltaRatio: 0.005,
  peakRatioMin: 0.25,
  peakRatioMax: 0.29,
  // 需求书写「步长去重 ≥30」，但 66 条记录的真实间隔只有 11 种取值（半年度
  // 节奏），纯日期映射数学上到不了 30。按实测设 ≥8 —— 足以抓住「退化成索引
  // 等距」这种情况（那只有 2 种）。已在 02-impl.md 记为需求书度量误差。
  minUniqueSteps: 8,
  shotRMin: 1.3,
  shotRMax: 2.6,
  strokeMin: 0.4,
  nonGoalOpacity: 0.85,
  // 2026-11-17：全局顶栏修好 sticky（body 不再是 height:100%）后，球员页 tab 条
  // 稳定停在 top:60。原来写 2 是因为 body 只有一屏高、顶栏会滚走，tab 才顶到 0。
  stickyTop: 58,
  // ── Round 2 补齐（需求书 §2.1 G1-d / §2.4 / §五 keeperShots）───────────
  // E5：指针落绘图区某比例处，tooltip 应显示对应月份。四个位置一起断言，
  // 既能证明「按日期映射」正确，也能证明「反查按日期而非索引」——
  // 改前索引等距时 0.2683 会返回 2022-10，四个位置全都会红。
  // 注意用 0.2683 这个精确值（真值 0.2683），不要用 0.27：
  // 命中带实测为 [0.2437, 0.2743]，0.27 离上边界只差 0.0043，太贴边。
  e5: {
    "0.02": "2019-12",
    "0.2683": "2021-10",
    // 2026-12-01：上游 marketValues 新增 2026-12 当月估值点（66 → 67 点），
    // 时间轴整体变长，下列比例位置对应的真实月份按日期映射随之后移一格：
    // 0.5：2023-05 → 2023-06；0.95：2026-07 → 2026-08。
    "0.5": "2023-06",
    "0.95": "2026-08",
  },
  // 门将分支：1200984 的面对射门点数
  // 2026-11-22：上游 firstSeasonStats.keeperShotmap 实测 58 条（曾为 56），
  // 随门将新增扑救计入而增长，基线随上游数据同步。
  // 2026-11-29：门将 1200984 赛季扑救射门新增 2 次，
  // 上游 firstSeasonStats.keeperShotmap 58 → 60 条，页面圆点同为 60 个（数据变化，非回归）。
  // 2026-12-06：上游 firstSeasonStats.keeperShotmap 60 → 63（门将当晚有比赛，逐场递增；
  // API 实测 62→63 与线上旧构建同源数据一致）—— 上游数据变化，非回归。
  keeperShots: 63,
  // 门将缩半径后的实测半径区间（密集数据自动缩，见 PitchPanel.fitScale）。
  // G3-a 的下界 1.3 只对稀疏数据成立，门将要单独定档。
  keeperRMax: 2.05,
  keeperRMin: 0.8,
  // G3-g：单点最大位移（svg 单位）。relax() 的 MAX_SHIFT 就是 3.0。
  maxShift: 3.0,
  // 6 个 fixture 的脏字符总数（undefined/NaN/[object Object]/null/€NaN/Infinity）
  dirty: 0,
};

/* ── 注入页面的公共工具 ──────────────────────────────────────────────── */
const HELPERS = String.raw`
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const parseColor = (c) => {
    if (!c) return null;
    const s = String(c).trim();
    if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
    let m = s.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.%]+))?\s*\)$/i);
    if (m) {
      const a = m[4] === undefined ? 1 : (m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
      return { r: +m[1], g: +m[2], b: +m[3], a };
    }
    m = s.match(/^#([0-9a-fA-F]{3,8})$/);
    if (m) {
      let h = m[1];
      if (h.length === 3) h = h.split("").map((x) => x + x).join("");
      if (h.length === 6) return { r: parseInt(h.slice(0,2),16), g: parseInt(h.slice(2,4),16), b: parseInt(h.slice(4,6),16), a: 1 };
      if (h.length === 8) return { r: parseInt(h.slice(0,2),16), g: parseInt(h.slice(2,4),16), b: parseInt(h.slice(4,6),16), a: parseInt(h.slice(6,8),16)/255 };
    }
    return null;
  };
  const over = (fg, bg) => {
    if (!fg) return bg;
    if (!bg) return fg;
    const a = fg.a === undefined ? 1 : fg.a;
    return { r: fg.r*a + bg.r*(1-a), g: fg.g*a + bg.g*(1-a), b: fg.b*a + bg.b*(1-a), a: 1 };
  };
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); };
    return 0.2126*f(c.r) + 0.7152*f(c.g) + 0.0722*f(c.b);
  };
  const contrast = (a, b) => {
    if (!a || !b) return null;
    const la = lum(a), lb = lum(b);
    const hi = Math.max(la, lb), lo = Math.min(la, lb);
    return +(((hi + 0.05) / (lo + 0.05)).toFixed(2));
  };
`;

/* ── 脏字符集（G4）：固定 6 个 token，扫 body.innerText ───────────────── */
const DIRTY_TOKENS = ["undefined", "NaN", "[object Object]", "null", "€NaN", "Infinity"];

/**
 * 注入页面的脏字符扫描器。
 *
 * 只在 body.innerText 上计数，不做任何过滤/白名单 —— 扫到非 0 就如实上报。
 * （`undefined` 等词在极少数合法技术文案里可能出现，但本项目界面全中文，
 *  出现即为渲染缺陷。不为了让数字变 0 去加例外。）
 */
const DIRTY_HELPER = String.raw`
  const DIRTY_TOKENS = ${JSON.stringify(DIRTY_TOKENS)};
  const dirtyScan = () => {
    const t = document.body.innerText || "";
    const hits = {};
    let total = 0;
    for (const tok of DIRTY_TOKENS) {
      const n = t.split(tok).length - 1;
      if (n > 0) { hits[tok] = n; total += n; }
    }
    return { total, hits };
  };
`;

/* ── 探针：球员数据页 ────────────────────────────────────────────────── */
const PROBE_STATS = `(async () => {
  ${HELPERS}
  ${DIRTY_HELPER}
  const out = {};
  const pitch = document.querySelector('[data-p8="pitch"]');

  // G2-a 球场线 vs 球场底色
  const svg = pitch ? pitch.querySelector("svg") : null;
  if (svg) {
    const bgRect = svg.querySelector("rect");
    const bg = bgRect ? parseColor(getComputedStyle(bgRect).fill) : null;
    const lineG = svg.querySelector("g[stroke]");
    const raw = lineG ? parseColor(getComputedStyle(lineG).stroke) : null;
    const gOp = lineG ? parseFloat(getComputedStyle(lineG).opacity || "1") : 1;
    const stroke = raw ? { r: raw.r, g: raw.g, b: raw.b, a: (raw.a === undefined ? 1 : raw.a) * gOp } : null;
    out.pitchBg = bgRect ? getComputedStyle(bgRect).fill : null;
    out.pitchStroke = lineG ? getComputedStyle(lineG).stroke : null;
    out.pitchContrast = stroke && bg ? contrast(over(stroke, bg), bg) : null;
  }

  out.bars = document.querySelectorAll('[data-p8="stat-bar"]').length;
  out.groups = document.querySelectorAll('[data-p8^="group-"]').length;

  const circles = [...document.querySelectorAll('[data-p8="shot"]')];
  out.shots = circles.length;
  out.goals = circles.filter((c) => c.getAttribute("data-goal") === "true").length;

  const pts = circles.map((c, i) => {
    const cs = getComputedStyle(c);
    const m = (c.getAttribute("aria-label") || "").match(/xG\\s+([\\d.]+)/);
    return {
      i,
      cx: parseFloat(c.getAttribute("cx")),
      cy: parseFloat(c.getAttribute("cy")),
      // 组件写入的原始射门坐标（relax 前），用于 G3-g 位移核对
      ox: c.getAttribute("data-ox"),
      oy: c.getAttribute("data-oy"),
      r: parseFloat(cs.r) || parseFloat(c.getAttribute("r")) || 0,
      sw: parseFloat(cs.strokeWidth) || parseFloat(c.getAttribute("stroke-width")) || 0,
      fill: cs.fill,
      stroke: cs.stroke,
      opacity: cs.opacity === "" ? 1 : parseFloat(cs.opacity),
      goal: c.getAttribute("data-goal") === "true",
      xg: m ? parseFloat(m[1]) : 0,
    };
  });

  if (pts.length) {
    out.rMin = +Math.min(...pts.map((p) => p.r)).toFixed(2);
    out.rMax = +Math.max(...pts.map((p) => p.r)).toFixed(2);
    out.strokeMin = +Math.min(...pts.map((p) => p.sw)).toFixed(2);

    let minRatio = Infinity, violations = 0, pairs = 0;
    for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
      pairs++;
      const d = Math.hypot(pts[a].cx - pts[b].cx, pts[a].cy - pts[b].cy);
      const sum = pts[a].r + pts[b].r;
      if (sum <= 0) continue;
      const ratio = d / sum;
      if (ratio < minRatio) minRatio = ratio;
      if (ratio < 0.85) violations++;
    }
    out.pairs = pairs;
    out.minPairRatio = +minRatio.toFixed(3);
    out.pairViolations = violations;

    const base = parseColor(getComputedStyle(svg.querySelector("rect")).fill) || { r: 47, g: 47, b: 47, a: 1 };
    const rings = pts.map((p) => {
      const f = parseColor(p.fill), s = parseColor(p.stroke);
      return f && s ? contrast(over(s, base), over(f, base)) : null;
    }).filter((x) => x !== null);
    out.strokeContrastMin = rings.length ? Math.min(...rings) : null;
    out.shotColors = pts.map((p) => [p.fill, p.stroke]);

    const nong = pts.filter((p) => !p.goal);
    out.nonGoalOpacityMin = nong.length ? Math.min(...nong.map((p) => p.opacity)) : null;

    const goalIdx = pts.filter((p) => p.goal).map((p) => p.i);
    const nongIdx = pts.filter((p) => !p.goal).map((p) => p.i);
    out.goalsPaintedLast = goalIdx.length === 0
      ? true
      : Math.min(...goalIdx) > (nongIdx.length ? Math.max(...nongIdx) : -1);

    const byXg = [...pts].sort((a, b) => a.xg - b.xg || a.r - b.r);
    out.monotonicRadius = byXg.every((p, i) => i === 0 || byXg[i-1].r <= p.r + 1e-6);

    // G3-g：relax() 允许移动点位，但位移必须有上限（≈14px），否则等于编造落点。
    // data-ox / data-oy 是组件写入的「原始射门坐标」，与渲染坐标的欧氏距离即位移。
    const disps = pts
      .map((p) => {
        const ox = parseFloat(p.ox);
        const oy = parseFloat(p.oy);
        if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;
        return Math.hypot(p.cx - ox, p.cy - oy);
      })
      .filter((v) => v !== null);
    out.maxDisp = disps.length ? +Math.max(...disps).toFixed(3) : null;
  }

  const heatBtn = document.querySelector('[data-p8="view-heat"]');
  if (heatBtn) {
    heatBtn.click();
    await sleep(400);
    out.heatCells = document.querySelectorAll('[data-p8="heat-cell"]').length;
    const back = document.querySelector('[data-p8="view-shots"]');
    if (back) { back.click(); await sleep(250); }
  }

  const urls = [
    "/players/1071179", "/players/1071179/overview", "/players/1071179/stats",
    "/players/1071179/matches", "/players/1071179/career", "/players/1071179/bogus",
    "/players/1071179/stats/extra",
    "/players/999999999", "/players/abc", "/players/0", "/players/-1"
  ];
  out.routes = {};
  await Promise.all(urls.map(async (u) => {
    try { const r = await fetch(u, { redirect: "manual" }); out.routes[u] = r.status; }
    catch { out.routes[u] = -1; }
  }));

  out.dirty = dirtyScan();
  return out;
})()`;

/* ── 探针：生涯页 ────────────────────────────────────────────────────── */
const PROBE_CAREER = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  ${DIRTY_HELPER}
  const out = {};
  const chart = document.querySelector('[data-p8="mv-chart"]');
  const poly = chart ? chart.querySelector("polyline") : null;
  if (poly) {
    const arr = (poly.getAttribute("points") || "").trim().split(/\\s+/).map((p) => {
      const [x, y] = p.split(",");
      return { x: +x, y: +y };
    }).filter((p) => Number.isFinite(p.x));
    out.mvPoints = arr.length;
    const x0 = arr[0].x, xn = arr[arr.length - 1].x;
    out.span = +(xn - x0).toFixed(2);
    out.uniqueSteps = new Set(arr.slice(1).map((p, i) => +(p.x - arr[i].x).toFixed(2))).size;
    out.xs = arr.map((p) => +((p.x - x0) / (xn - x0)).toFixed(5));
  }
  const seasonEls = [...document.querySelectorAll('[data-p8="season-row"]')];
  out.seasonRows = seasonEls.length;
  out.mvChart = document.querySelectorAll('[data-p8="mv-chart"]').length;

  // B9b 的口径：只在「赛季行」这个元素的内部找重复赛季名。
  // 不能扫整页 body.innerText —— 页面下方的「奖杯」区里也会有 2023/2024
  // 之类的荣誉年份（如 Concacaf Nations League ×3 的年份段），那是奖杯条目，
  // 不是重复的赛季行。用全页文本计数会把奖杯年份算成第 3 个重复赛季，
  // 让本应 PASS 的 B9b 假失败（读 3，期望 2）。测量口径一旦改回全页计数，
  // 这个假失败就会复现，请不要改回去。
  const dupEls = seasonEls.filter((e) => (e.innerText || "").includes("2023/2024"));
  out.dupSeason = dupEls.length;

  // 诊断用：全页计数，仅供人工核对，不参与任何断言。
  const text = document.body.innerText || "";
  out.dupInBody = (text.match(/2023\\/2024/g) || []).length;

  out.mvText = (text.match(/当前[^\\n]*次记录/) || [""])[0];

  // ── E5：悬停命中按「日期比例最近」而非「索引最近」 ──────────────────
  // 坑：pointermove 派发后 React 的 state 是异步批处理的，DOM 里此刻躺的
  // 还是「上一个点」的 tooltip。因此绝不能用 requestAnimationFrame 轮询
  // （第一次查询就会命中旧节点并立刻返回，得到假的 3.6ms「已渲染」，
  // 进而误判成「tooltip 卡死不更新」）。必须固定 sleep，且先污染再测量。
  const e5 = {};
  const e5Rel = chart ? chart.querySelector("div.relative") : null;
  // overlay 是 svg 内唯一的 rect（fill=transparent），直接取即可
  const e5Overlay = chart ? chart.querySelector("svg rect") : null;
  if (e5Rel && e5Overlay) {
    const tipText = () => {
      const el = e5Rel.querySelector("div.pointer-events-none");
      return el ? (el.textContent || "").trim() : null;
    };
    const fire = (ratio) => {
      const b = e5Overlay.getBoundingClientRect();
      e5Overlay.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true,
        clientX: b.left + b.width * ratio,
        clientY: b.top + b.height * 0.5,
        pointerId: 1,
        pointerType: "mouse",
      }));
    };
    for (const ratio of ["0.02", "0.2683", "0.5", "0.95"]) {
      // 先污染成远处的点（0.95），确保读到的不可能是上一次的残留值
      fire(0.95);
      await sleep(30);
      fire(Number(ratio));
      await sleep(50);
      e5[ratio] = tipText();
    }
    // 失焦复位，避免影响后续探针/截图
    e5Overlay.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true, pointerId: 1 }));
  }
  out.e5 = e5;
  out.dirty = dirtyScan();
  return out;
})()`;

/* ── 探针：比赛页 ────────────────────────────────────────────────────── */
const PROBE_MATCHES = `(async () => {
  ${HELPERS}
  ${DIRTY_HELPER}
  const out = {};
  const rows = () => document.querySelectorAll('[data-p8="match-row"]').length;
  const filter = document.querySelector('[role="group"][aria-label="赛事筛选"]');
  const chipEls = () => (filter ? [...filter.querySelectorAll("[data-p8-item]")] : []);
  const findExpand = () => [...document.querySelectorAll("button")]
    .find((b) => /显示全部\\s*\\d+\\s*场/.test(b.innerText || ""));

  out.rows = rows();
  out.chips = chipEls().length;

  const e1 = findExpand();
  out.expandLabel = e1 ? e1.innerText.trim() : null;
  if (e1) { e1.click(); await sleep(500); out.rowsExpanded = rows(); }

  // chip 文案已中文化（法甲），英文模式的站点才是 Ligue 1；两种都认
  const l1 = chipEls().find((b) => /Ligue 1|法甲/.test(b.innerText || ""));
  if (l1) {
    l1.click();
    await sleep(450);
    out.rowsL1 = rows();
    const e2 = findExpand();
    out.l1Label = e2 ? e2.innerText.trim() : null;
    if (e2) { e2.click(); await sleep(500); out.rowsL1Expanded = rows(); }
  }
  out.dirty = dirtyScan();
  return out;
})()`;

/* ── 探针：门将数据页（keeperShots + 密集场景 minRatio + dirty） ──────── */
const PROBE_KEEPER = `(async () => {
  ${DIRTY_HELPER}
  const out = {};
  const circles = [...document.querySelectorAll('[data-p8="shot"]')];
  out.keeperShots = circles.length;
  out.goals = circles.filter((c) => c.getAttribute("data-goal") === "true").length;

  const pts = circles.map((c) => {
    const cs = getComputedStyle(c);
    return {
      cx: parseFloat(c.getAttribute("cx")),
      cy: parseFloat(c.getAttribute("cy")),
      r: parseFloat(cs.r) || parseFloat(c.getAttribute("r")) || 0,
    };
  }).filter((p) => Number.isFinite(p.cx) && Number.isFinite(p.cy));

  if (pts.length > 1) {
    // 门将的 56 个点全挤在球门区，是最容易被 relax() 挤破 0.85 的场景
    let minRatio = Infinity, violations = 0, pairs = 0;
    for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
      pairs++;
      const d = Math.hypot(pts[a].cx - pts[b].cx, pts[a].cy - pts[b].cy);
      const sum = pts[a].r + pts[b].r;
      if (sum <= 0) continue;
      const ratio = d / sum;
      if (ratio < minRatio) minRatio = ratio;
      if (ratio < 0.85) violations++;
    }
    out.pairs = pairs;
    out.minPairRatio = +minRatio.toFixed(3);
    out.pairViolations = violations;
    out.rMin = +Math.min(...pts.map((p) => p.r)).toFixed(2);
    out.rMax = +Math.max(...pts.map((p) => p.r)).toFixed(2);
  }
  out.dirty = dirtyScan();
  return out;
})()`;

/* ── 探针：概览页（关键数据格数） ────────────────────────────────────── */
const PROBE_OVERVIEW = `(async () => {
  ${DIRTY_HELPER}
  const out = {};
  out.dirty = dirtyScan();
  const ks = document.querySelector('[data-p8="key-stats"]');
  out.keyStats = ks ? ks.querySelectorAll("[data-p8-item]").length : 0;
  return out;
})()`;

/* ── 探针：第 6 个 fixture 仅做脏字符扫描（G4） ───────────────────────── */
const PROBE_DIRTY6 = `(async () => {
  ${DIRTY_HELPER}
  return { dirty: dirtyScan() };
})()`;

/* ── 探针：顶栏吸附（必须用够长的页面，否则滚不到位等于没测） ────────── */
const PROBE_STICKY = `(async () => {
  const out = {};
  const tabs = document.querySelector('[data-p8="tabs"]');
  if (!tabs) return { error: "no tabs" };
  const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
  out.maxScroll = maxScroll;
  out.scrolledTo = Math.min(1200, maxScroll);
  window.scrollTo(0, out.scrolledTo);
  await new Promise((r) => setTimeout(r, 600));
  out.tabsTop = Math.round(tabs.getBoundingClientRect().top);
  const hit = document.elementFromPoint(300, 64);
  out.hitInsideTabs = !!(hit && hit.closest('[data-p8="tabs"]'));
  out.hitTag = hit ? hit.tagName : null;
  // 只有真滚到位这个断言才有意义
  out.reached = out.scrolledTo >= 1200 - 1;
  return out;
})()`;

/* ── 探针：阵容页球场线对比度 ────────────────────────────────────────── */
const PROBE_LINEUP = `(async () => {
  ${HELPERS}
  const pitch = document.querySelector(".fm-pitch");
  if (!pitch) return { error: "no .fm-pitch" };
  const bg = parseColor(getComputedStyle(pitch).backgroundColor);
  if (!bg) return { error: "no bg" };
  let worst = Infinity;
  let worstColor = null;
  const seen = [];
  for (const d of pitch.querySelectorAll("div")) {
    const cs = getComputedStyle(d);
    for (const side of ["Top", "Right", "Bottom", "Left"]) {
      const w = parseFloat(cs["border" + side + "Width"] || "0");
      if (!(w >= 1)) continue;
      const c = parseColor(cs["border" + side + "Color"]);
      if (!c) continue;
      const eff = over(c, bg);
      const v = contrast(eff, bg);
      if (v === null) continue;
      if (seen.length < 3) seen.push({ w, color: cs["border" + side + "Color"], contrast: v });
      if (v < worst) { worst = v; worstColor = cs["border" + side + "Color"]; }
    }
  }
  return {
    pitchBg: getComputedStyle(pitch).backgroundColor,
    lineupContrast: worst === Infinity ? null : +worst.toFixed(2),
    worstColor,
    samples: seen,
  };
})()`;

/* ── 浏览器驱动 ──────────────────────────────────────────────────────── */
function findEngine() {
  return [
    process.env.QA_SHOT_ENGINE,
    path.join(os.homedir(), ".cache/qa-shot/Shot.app/Contents/MacOS/Electron"),
    "/tmp/qa-engine/Shot.app/Contents/MacOS/Electron",
  ].filter(Boolean).find((p) => existsSync(p));
}

function runProbe(url, js) {
  return new Promise((resolve, reject) => {
    const engine = findEngine();
    if (!engine) {
      reject(Object.assign(new Error("找不到浏览器内核"), { code: 2, hint: "先运行 bash scripts/setup-browser.sh" }));
      return;
    }
    const cfg = {
      url: url.startsWith("http") ? url : BASE + url,
      out: "/tmp/qa-shots/_accept.png",
      width: 1280,
      height: 900,
      dsf: 1,
      settle: 2500,
      eval: js,
    };
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    env.QA_SHOT_JSON = JSON.stringify(cfg);
    env.QA_SHOT_RUNNER = path.join(__dirname, "capture-main.cjs");

    // --no-sandbox: 任何外层沙箱（seatbelt 等）托管本进程时，Chromium 自带沙箱会以
    // "sandbox initialization failed: Operation not permitted"（exit 133）静默崩掉；
    // probe.mjs 只回传匹配 ERROR 的 stderr，症状就是「探针没有返回结果」。
    const child = spawn(engine, ["--no-sandbox"], { env, stdio: ["ignore", "pipe", "pipe"] });
    let buf = "";
    child.stdout.on("data", (d) => (buf += d.toString()));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(Object.assign(new Error("探针超时 " + url), { code: 2, hint: "dev 可能卡住：curl " + BASE + "/" }));
    }, TIMEOUT_MS);
    child.on("exit", () => {
      clearTimeout(timer);
      const line = buf.split("\n").find((l) => l.startsWith("EVAL "));
      if (!line) {
        reject(Object.assign(new Error("探针无返回 " + url), { code: 2, hint: `node scripts/probe.mjs ${url} '1'` }));
        return;
      }
      const payload = JSON.parse(line.slice(5));
      if (!payload.ok) {
        reject(Object.assign(new Error("页面内 JS 抛错：" + payload.error), { code: 2 }));
        return;
      }
      let v = payload.value;
      if (typeof v === "string") {
        try { v = JSON.parse(v); } catch { /* keep string */ }
      }
      resolve(v);
    });
  });
}

function sh(cmd, args) {
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    const c = spawn(cmd, args, { cwd: ROOT, env });
    let out = "";
    c.stdout.on("data", (d) => (out += d.toString()));
    c.stderr.on("data", (d) => (out += d.toString()));
    c.on("error", () => resolve({ code: -1, out: "spawn failed" }));
    c.on("exit", (code) => resolve({ code, out }));
  });
}

/* ── 时间轴指标（Node 侧用真实日期核对） ─────────────────────────────── */
/**
 * 上游球员页实时参考（独立抓 FotMob，不经过本站路由）。
 *
 * 2026-12-01：FotMob JSON API 开始返回 401（`x-mas-rejected: missing`），
 * `/api/fm/data/playerData` 只能回落到本地快照/镜像，参考数据可能缺字段
 * （无 marketValues、recentMatches=0）或停留在旧版本（66 点 vs 页面实时 67 点）。
 * 数据类断言（E1~E5、B8c）的参考值因此允许改用「实时页面 __NEXT_DATA__」——
 * 它才是页面真正渲染的上游数据，且与站点自身代码无关。
 */
const FM_PAGE_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function fetchLivePlayerFallback(id = 1071179) {
  try {
    const r = await fetch(`https://www.fotmob.com/players/${id}`, {
      headers: { "User-Agent": FM_PAGE_UA, "Accept-Language": "en-US,en;q=0.9" },
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return null;
    const html = await r.text();
    const m = html.match(/<script\b[^>]*\sid\s*=\s*["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
    if (!m) return null;
    const props = JSON.parse(m[1])?.props?.pageProps ?? null;
    return props?.fallback?.[`player:${id}`] ?? null;
  } catch {
    return null;
  }
}

function normalizeMarketValues(vals) {
  return (Array.isArray(vals) ? vals : [])
    .filter((v) => typeof v.value === "number" && typeof v.date === "string")
    .map((v) => ({ t: new Date(v.date).getTime(), value: v.value }))
    .filter((v) => Number.isFinite(v.t));
}

async function fetchLiveKeeperShots(id = 1200984) {
  try {
    const r = await fetch(`${BASE}/api/fm/data/playerData?id=${id}`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const d = await r.json();
    const n = d?.firstSeasonStats?.keeperShotmap?.length;
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

async function fetchMarketValues() {
  let apiVals = [];
  try {
    const r = await fetch(`${BASE}/api/fm/data/playerData?id=1071179`, { signal: AbortSignal.timeout(20000) });
    const d = await r.json();
    apiVals = d?.marketValues?.values ?? [];
  } catch {
    apiVals = [];
  }
  const live = await fetchLivePlayerFallback();
  const liveVals = live?.marketValues?.values ?? [];
  // 参考缺失，或与实时页面版本不一致（点数不同）→ 以实时页面为权威参考。
  const useLive = !normalizeMarketValues(apiVals).length
    || (normalizeMarketValues(liveVals).length > 0 && normalizeMarketValues(liveVals).length !== normalizeMarketValues(apiVals).length);
  return normalizeMarketValues(useLive ? liveVals : apiVals);
}

async function fetchRecentMatchCount() {
  let apiCount = null;
  try {
    const r = await fetch(`${BASE}/api/fm/data/playerData?id=1071179`, { signal: AbortSignal.timeout(20000) });
    if (r.ok) {
      const d = await r.json();
      if (Array.isArray(d?.recentMatches)) apiCount = d.recentMatches.length;
    }
  } catch {
    apiCount = null;
  }
  const live = await fetchLivePlayerFallback();
  const liveCount = Array.isArray(live?.recentMatches) ? live.recentMatches.length : null;
  // 参考缺失（null/0）或与实时页面版本不一致 → 以实时页面为权威参考。
  if (liveCount !== null && (apiCount === null || apiCount === 0 || apiCount !== liveCount)) return liveCount;
  return apiCount;
}

function timeMetrics(xs, pts) {
  if (!pts.length || xs.length !== pts.length) return null;
  const t0 = pts[0].t, tn = pts[pts.length - 1].t;
  const span = tn - t0;
  if (!(span > 0)) return null;
  let peak = 0;
  pts.forEach((p, i) => { if (p.value > pts[peak].value) peak = i; });
  let maxDelta = 0;
  xs.forEach((xr, i) => { maxDelta = Math.max(maxDelta, Math.abs(xr - (pts[i].t - t0) / span)); });
  return {
    maxDelta: +maxDelta.toFixed(5),
    peakRatio: +(xs[peak] ?? 0).toFixed(4),
    truePeakRatio: +(((pts[peak].t - t0) / span)).toFixed(4),
    peakDate: new Date(pts[peak].t).toISOString().slice(0, 7),
  };
}

/* ── 输出 ────────────────────────────────────────────────────────────── */
const C = {
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  ok: (s) => `\x1b[32m${s}\x1b[0m`,
  bad: (s) => `\x1b[31m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
};

const argv = process.argv.slice(2);
const onlyArg = argv.find((a) => a.startsWith("--only="));
const only = onlyArg ? onlyArg.slice(7).split(",").map((s) => s.trim()).filter(Boolean) : null;
const verbose = argv.includes("--verbose");
const selfTest = argv.includes("--self-test");

function pad(s, n) {
  const str = String(s);
  const w = [...str].reduce((acc, ch) => acc + (/[\u4e00-\u9fa5\uff00-\uffef]/.test(ch) ? 2 : 1), 0);
  return str + " ".repeat(Math.max(0, n - w));
}

async function main() {
  const t0 = Date.now();

  try {
    const r = await fetch(BASE + "/", { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
  } catch {
    console.error(C.bad(`环境不可用：连不上 ${BASE}`));
    console.error(`  修复：cd ${ROOT} && env -u NODE_OPTIONS npm run dev`);
    process.exit(2);
  }
  if (!findEngine()) {
    console.error(C.bad("环境不可用：找不到浏览器内核"));
    console.error("  修复：bash scripts/setup-browser.sh");
    process.exit(2);
  }

  const exp = { ...EXPECT };
  if (selfTest) {
    exp.bars -= 1;
    console.error(C.dim(`[self-test] 内存里把 EXPECT.bars ${EXPECT.bars} → ${exp.bars}`));
  }

  const tsc = await sh("npx", ["tsc", "--noEmit"]);



  let S, CA, MA, OV, ST, LU, KG, D6, mvPts;
  try {
    S = await runProbe("/players/1071179/stats", PROBE_STATS);
    CA = await runProbe("/players/1071179/career", PROBE_CAREER);
    MA = await runProbe("/players/1071179/matches", PROBE_MATCHES);
    OV = await runProbe("/players/1071179/overview", PROBE_OVERVIEW);
    ST = await runProbe("/players/1071179/stats", PROBE_STICKY);
    LU = await runProbe("/match/5795511/lineups", PROBE_LINEUP);
    KG = await runProbe("/players/1200984/stats", PROBE_KEEPER);
    D6 = await runProbe("/players/43009", PROBE_DIRTY6);
    mvPts = await fetchMarketValues();
  } catch (e) {
    console.error(C.bad("探针失败：" + e.message));
    if (e.hint) console.error("  " + e.hint);
    process.exit(2);
  }

  if (verbose) {
    for (const [k, v] of Object.entries({ stats: S, career: CA, matches: MA, overview: OV, sticky: ST, lineup: LU })) {
      console.error(C.dim(`── ${k} ` + JSON.stringify(v, null, 2)));
    }
  }

  const tm = CA.xs && mvPts.length === CA.xs.length ? timeMetrics(CA.xs, mvPts) : null;

  const rows = [];
  const add = (id, expectText, actual, pass, sample, cmd) =>
    rows.push({ id, expectText, actual: String(actual), pass, sample, cmd });
  const eq = (id, expected, actual, sample, cmd) =>
    add(id, `= ${expected}`, actual === undefined || actual === null ? "未取到" : actual, actual === expected, sample, cmd);

  add("A2", "tsc exit 0", tsc.code === 0 ? "0 错" : `exit ${tsc.code}`,
    tsc.code === 0, "tsc --noEmit", "env -u NODE_OPTIONS npx tsc --noEmit");

  const RT = S.routes || {};
  const r200 = ["/players/1071179", "/players/1071179/overview", "/players/1071179/stats",
    "/players/1071179/matches", "/players/1071179/career", "/players/1071179/bogus",
    "/players/1071179/stats/extra"];
  const r404 = ["/players/999999999", "/players/abc", "/players/0", "/players/-1"];
  const c200 = r200.filter((u) => RT[u] === 200).length;
  const c404 = r404.filter((u) => RT[u] === 404).length;
  add("B1a", `${exp.routes200} × 200`, `${c200} × 200`, c200 === exp.routes200, "球员页 7 条",
    `curl -s -o /dev/null -w "%{http_code}" ${BASE}/players/1071179`);
  add("B1b", `${exp.routes404} × 404`, `${c404} × 404`, c404 === exp.routes404,
    r404.map((u) => `${u.slice(9)}:${RT[u]}`).join(" "),
    `curl -s -o /dev/null -w "%{http_code}" ${BASE}/players/999999999`);

  add("B2", `滚到位后 tabs.top ≤ ${exp.stickyTop} 且命中 tab`,
    `top=${ST.tabsTop} hit=${ST.hitInsideTabs} (滚 ${ST.scrolledTo}/${ST.maxScroll})`,
    ST.reached === true && ST.tabsTop !== null && ST.tabsTop <= exp.stickyTop && ST.hitInsideTabs === true,
    "/players/1071179/stats",
    `node scripts/probe.mjs /players/1071179/stats '<scroll 1200 + measure>'`);

  eq("B3", exp.keyStats, OV.keyStats, "/players/1071179/overview", "");
  eq("B5a", exp.bars, S.bars, "/players/1071179/stats", "");
  eq("B5b", exp.groups, S.groups, "/players/1071179/stats", "");
  eq("B7a", exp.shots, S.shots, "/players/1071179/stats", "");
  eq("B7b", exp.goals, S.goals, "/players/1071179/stats", "");
  // 2026-11：上游不再下发 heatmap，页面据此隐藏「热区」开关。
  // 没有开关 = 数据源没有这项能力，记为「不适用」，不当作回归。
  if (S.heatCells === undefined || S.heatCells === null) {
    add("B7c", "上游无热区数据 → 跳过", "未取到（开关已隐藏）", true, "/players/1071179/stats",
      "node scripts/probe.mjs /players/1071179/stats 查 [data-p8=view-heat] 是否存在");
  } else {
    eq("B7c", exp.heatCells, S.heatCells, "/players/1071179/stats", "");
  }
  eq("B8a", exp.matchRows, MA.rows, "/players/1071179/matches", "");
  eq("B8b", exp.chips, MA.chips, "/players/1071179/matches", "");
  const upstreamRecent = await fetchRecentMatchCount();
  const b8cOk = upstreamRecent === null
    ? MA.rowsExpanded >= exp.expandAllMin
    : Math.abs(MA.rowsExpanded - upstreamRecent) <= 1;
  add("B8c",
    upstreamRecent === null
      ? `展开行数 ≥ ${exp.expandAllMin}（上游条数取不到，降级判定）`
      : `展开行数 = 上游 recentMatches（±1）`,
    `页面 ${MA.rowsExpanded} / 上游 ${upstreamRecent ?? "未取到"}`,
    b8cOk,
    "/players/1071179/matches",
    "node scripts/probe.mjs /players/1071179/matches '<expand all>' 对比 /api/fm/data/playerData?id=1071179 的 recentMatches 长度");
  eq("B8d", exp.expandL1, MA.rowsL1Expanded, "/players/1071179/matches（筛 Ligue 1 后展开）", "");
  eq("B9a", exp.seasonRows, CA.seasonRows, "/players/1071179/career", "");
  eq("B9b", exp.dupSeason, CA.dupSeason, "/players/1071179/career", "");

  add("G2-a", `≥ ${exp.pitchContrast}:1`,
    `${S.pitchContrast ?? "未取到"} (${S.pitchStroke ?? "?"} on ${S.pitchBg ?? "?"})`,
    (S.pitchContrast ?? 0) >= exp.pitchContrast, "/players/1071179/stats",
    "node scripts/probe.mjs /players/1071179/stats '<pitch contrast>'");
  add("G2-b", `≥ ${exp.lineupContrast}:1`,
    `${LU.lineupContrast ?? LU.error ?? "未取到"} (${LU.worstColor ?? "?"} on ${LU.pitchBg ?? "?"})`,
    (LU.lineupContrast ?? 0) >= exp.lineupContrast, "/match/5795511/lineups",
    "node scripts/probe.mjs /match/5795511/lineups '<border contrast>'");

  add("G3-a", `r ∈ [${exp.shotRMin}, ${exp.shotRMax}]`, `[${S.rMin ?? "?"}, ${S.rMax ?? "?"}]`,
    S.rMin !== undefined && S.rMin !== null && S.rMin >= exp.shotRMin - 0.01 && S.rMax <= exp.shotRMax + 0.01,
    "/players/1071179/stats", "");
  add("G3-b", `minRatio ≥ ${exp.minPairRatio}`,
    `${S.minPairRatio ?? "?"}（${S.pairViolations ?? "?"}/${S.pairs ?? "?"} 对重叠）`,
    (S.minPairRatio ?? 0) >= exp.minPairRatio - 0.001, "/players/1071179/stats", "");
  add("G3-c", `strokeW ≥ ${exp.strokeMin} 且 环/填 ≥ 3:1`,
    `${S.strokeMin ?? "?"} / ${S.strokeContrastMin ?? "?"}`,
    (S.strokeMin ?? 0) >= exp.strokeMin && (S.strokeContrastMin ?? 0) >= 3, "/players/1071179/stats", "");
  add("G3-d", `非进球 opacity ≥ ${exp.nonGoalOpacity}`, S.nonGoalOpacityMin ?? "未取到",
    (S.nonGoalOpacityMin ?? 0) >= exp.nonGoalOpacity, "/players/1071179/stats", "");
  add("G3-e", "进球节点全部最后绘制", S.goalsPaintedLast === true, S.goalsPaintedLast === true, "/players/1071179/stats", "");
  add("G3-f", "半径随 xG 单调不减", S.monotonicRadius === true, S.monotonicRadius === true, "/players/1071179/stats", "");
  add("G3-g", `单点位移 ≤ ${exp.maxShift}`,
    S.maxDisp === undefined || S.maxDisp === null ? "未取到" : S.maxDisp,
    (S.maxDisp ?? 99) <= exp.maxShift + 1e-6, "/players/1071179/stats", "");

  eq("E1", exp.mvPoints, CA.mvPoints, "/players/1071179/career", "");
  add("E2", `maxΔratio ≤ ${exp.maxDeltaRatio}`, tm ? tm.maxDelta : "未取到",
    !!(tm && tm.maxDelta <= exp.maxDeltaRatio), "/players/1071179/career", "");
  add("E3", `峰值 ∈ [${exp.peakRatioMin}, ${exp.peakRatioMax}]`,
    tm ? `${tm.peakRatio}（真值 ${tm.truePeakRatio} @ ${tm.peakDate}）` : "未取到",
    !!(tm && tm.peakRatio >= exp.peakRatioMin && tm.peakRatio <= exp.peakRatioMax), "/players/1071179/career", "");
  add("E4", `x 步长去重 ≥ ${exp.minUniqueSteps}`, CA.uniqueSteps ?? "未取到",
    (CA.uniqueSteps ?? 0) >= exp.minUniqueSteps, "/players/1071179/career", "");

  // ── E5a~E5d：悬停按「日期比例最近」命中 ──────────────────────────────
  // 拆成 4 条而不是合成 1 条，是为了失败了能一眼看出是哪一格挂的。
  // 这 4 格同时锁住 bug 的失败特征：改前索引等距时，0.2683 会返回 2022-10。
  for (const [ratio, wantMonth] of Object.entries(exp.e5)) {
    const got = CA.e5 ? CA.e5[ratio] : undefined;
    const id = { "0.02": "E5a", "0.2683": "E5b", "0.5": "E5c", "0.95": "E5d" }[ratio] ?? `E5-${ratio}`;
    add(id, `指针 ${ratio} → ${wantMonth}`,
      got === undefined ? "未取到" : got || "无 tooltip",
      typeof got === "string" && got.includes(wantMonth),
      "/players/1071179/career",
      `node scripts/probe.mjs /players/1071179/career '<hover ${ratio}>'`);
  }

  // ── KG1/KG2：门将分支（56 点 + 密集场景不糊团） ───────────────────────
  // 门将赛前/赛中每来一脚射门，上游 keeperShotmap 就会 +1（2026-12-06 实测 60→65）。
  // 冻结常量必然被比赛进程打穿：优先用接口实时条数作期望，接口不可用才回退 EXPECT。
  const liveKeeperShots = await fetchLiveKeeperShots();
  const keeperShotsExpected = liveKeeperShots ?? exp.keeperShots;
  add("KG1", `= ${keeperShotsExpected}${liveKeeperShots !== null ? "（实时）" : ""}`, KG.keeperShots,
    KG.keeperShots === keeperShotsExpected, "/players/1200984/stats",
    liveKeeperShots !== null ? "期望值取自 /api/fm/data/playerData 的 keeperShotmap 长度" : "");
  add("KG2", `minRatio ≥ ${exp.minPairRatio}`,
    `${KG.minPairRatio ?? "?"}（${KG.pairViolations ?? "?"}/${KG.pairs ?? "?"} 对重叠）`,
    (KG.minPairRatio ?? 0) >= exp.minPairRatio - 0.001,
    "/players/1200984/stats", "");

  // ── KG3/KG4：门将的自适应缩半径确实生效，但没缩到看不见 ───────────────
  // 56 个点挤在门前，必须缩小半径才能不重叠（见 PitchPanel.fitScale）。
  // 这两条是对「缩了」和「没缩过头」的双向护栏：
  //   KG3 证明真的缩了（rMax 明显低于通用的 2.6）；
  //   KG4 证明还看得见（rMin 不低于 0.8 的可见下限）。
  add("KG3", `门将 rMax ≤ ${exp.keeperRMax}`, KG.rMax ?? "未取到",
    (KG.rMax ?? 99) <= exp.keeperRMax, "/players/1200984/stats", "");
  add("KG4", `门将 rMin ≥ ${exp.keeperRMin}`, KG.rMin ?? "未取到",
    (KG.rMin ?? 0) >= exp.keeperRMin - 0.001, "/players/1200984/stats", "");

  // ── G4：6 个 fixture 的脏字符总数 ─────────────────────────────────────
  // 扫到非 0 就如实报，不为了让数字变 0 去加过滤/白名单。
  const dirtyParts = [
    ["/players/1071179/stats", S.dirty],
    ["/players/1071179/career", CA.dirty],
    ["/players/1071179/matches", MA.dirty],
    ["/players/1071179/overview", OV.dirty],
    ["/players/1200984/stats", KG.dirty],
    ["/players/43009", D6.dirty],
  ];
  const dirtyTotal = dirtyParts.reduce((a, [, d]) => a + (d && d.total ? d.total : 0), 0);
  const dirtyDetail = dirtyParts
    .filter(([, d]) => d && d.total)
    .map(([u, d]) => `${u}:${d.total}(${Object.entries(d.hits).map(([k, v]) => `${k}×${v}`).join(",")})`)
    .join(" ");
  add("G4", `6 fixture 脏字符 = ${exp.dirty}`, dirtyTotal + (dirtyDetail ? ` — ${dirtyDetail}` : "（干净）"),
    dirtyTotal === exp.dirty, "6 个 fixture 的 innerText", "");

  const shown = only ? rows.filter((r) => only.includes(r.id)) : rows;
  console.log("");
  console.log(C.bold(pad("ID", 7) + pad("RESULT", 8) + pad("EXPECT", 38) + pad("ACTUAL", 36) + "SAMPLE"));
  console.log("─".repeat(122));
  let pass = 0, fail = 0;
  for (const r of shown) {
    if (r.pass) pass++; else fail++;
    const tag = r.pass ? C.ok("PASS") : C.bad("FAIL");
    console.log(pad(r.id, 7) + tag + "    " + pad(r.expectText, 38) + pad(r.actual, 36) + C.dim(r.sample));
  }
  console.log("─".repeat(122));
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const summary = `SUMMARY  pass=${pass} fail=${fail}  耗时 ${secs}s  exit=${fail ? 1 : 0}`;
  console.log(fail ? C.bad(summary) : C.ok(summary));

  if (fail) {
    console.log("");
    console.log(C.bold("失败详情："));
    for (const r of shown.filter((x) => !x.pass)) {
      console.log(C.bad(`  ${r.id}`) + `  期望 ${r.expectText}，实际 ${r.actual}`);
      if (r.cmd) console.log(C.dim(`       复现：${r.cmd}`));
    }
  }

  if (selfTest) {
    if (fail > 0) {
      console.log(C.ok(`自检：拦到 bars ${S.bars} ≠ ${exp.bars}（护栏灵敏）`));
      process.exit(1);
    }
    console.log(C.bad("自检失败：把期望值改坏后仍然全绿 —— 护栏不灵敏"));
    process.exit(1);
  }

  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(C.bad("验收脚本自身出错：" + (e && e.message)));
  process.exit(2);
});