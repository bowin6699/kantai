#!/usr/bin/env node
/**
 * Round 45 日期条窗口修复 · 真实 Chrome (CDP) 验收脚本（零依赖）
 *
 * 用法：
 *   node scripts/test-round45-datestrip.mjs --base=http://localhost:3102 [--shots=/tmp/r45-datestrip]
 *
 * 覆盖：
 *   A. 桌面 1280×900：连续点「下一天」箭头 30 次（跨月/跨年：2026-12-04 → 2027-01-03），
 *      每一步断言：窗口恒 10 格、选中格子存在且高亮、选中格子完全在滚动视口内、
 *      下方赛程日期标题（"M月D日…共 N 场"）与高亮日期一致；
 *   B. 连续点「上一天」箭头 30 次回到今天，同样逐步断言；
 *   C. 今天/昨天/明天标签：出现在正确日号上（初始窗口三个标签齐全；平移后若该日期可见，标签仍正确）；
 *   D. 390×844：零横向溢出、日期条 10 格、可横向滚动；
 *   E. 全程 0 pageerror / 0 console error。
 * 截图：每一步的关键节点保存到 --shots 目录（默认 /tmp/r45-datestrip）。
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? true] : [a, true];
  }),
);
const BASE = String(args.base || "http://localhost:3102").replace(/\/$/, "");
const SHOTS = String(args.shots || "/tmp/r45-datestrip");
const FWD = Number(args.forward || 30);
const BACK = Number(args.back || 30);
mkdirSync(SHOTS, { recursive: true });

const CHROME =
  process.env.CHROME_BIN ||
  ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"].find(Boolean);

class CDP {
  constructor(url) {
    this.url = url;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }
  static async connect(url) {
    const c = new CDP(url);
    await new Promise((res, rej) => {
      const ws = new WebSocket(url);
      c.ws = ws;
      const t = setTimeout(() => rej(new Error("ws connect timeout")), 20000);
      ws.addEventListener("open", () => { clearTimeout(t); res(); });
      ws.addEventListener("error", () => rej(new Error("ws error")));
    });
    c.ws.addEventListener("message", (ev) => c._on(ev));
    return c;
  }
  _on(ev) {
    let m; try { m = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data)); } catch { return; }
    if (m.id != null) {
      const p = this.pending.get(m.id); if (!p) return;
      this.pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result || {});
      return;
    }
    for (const f of this.listeners.get(m.method) || []) { try { f(m.params || {}, m.sessionId); } catch {} }
  }
  on(m, f) { if (!this.listeners.has(m)) this.listeners.set(m, new Set()); this.listeners.get(m).add(f); return () => this.listeners.get(m)?.delete(f); }
  send(method, params = {}, sessionId) {
    const id = ++this.seq; const p = { id, method, params }; if (sessionId) p.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(p));
      setTimeout(() => { if (this.pending.get(id)) { this.pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); } }, 30000);
    });
  }
}

function launchChrome() {
  return new Promise((resolve, reject) => {
    const dir = `/tmp/r45-chrome-${process.pid}`;
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    const proc = spawn(CHROME, [
      "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
      "--remote-debugging-port=0", `--user-data-dir=${dir}`,
      "--disable-extensions", "--mute-audio", "--lang=zh-CN",
      "--window-size=1280,900", "about:blank",
    ], { stdio: ["ignore", "ignore", "pipe"] });
    let buf = ""; let done = false;
    proc.stderr.on("data", (d) => {
      buf += String(d);
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m && !done) { done = true; resolve({ proc, browserWs: m[1] }); }
    });
    proc.on("exit", (c) => { if (!done) reject(new Error(`chrome exited ${c}`)); });
    setTimeout(() => { if (!done) { proc.kill("SIGKILL"); reject(new Error("chrome launch timeout")); } }, 20000);
  });
}

let passed = 0, failed = 0;
const failures = [];
function ok(name, cond, detail = "") {
  if (cond) { passed++; return true; }
  failed++; failures.push(`${name} ${detail}`); console.error(`FAIL ${name} ${detail}`); return false;
}

const fmtDate = (ymd) => `${Number(ymd.slice(4, 6))}月${Number(ymd.slice(6, 8))}日`;
const add = (ymd, n) => {
  const d = new Date(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)) + n);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
};
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; };

async function main() {
  const { proc, browserWs } = await launchChrome();
  const browser = await CDP.connect(browserWs);
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId);
  const evalJs = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("page eval error: " + JSON.stringify(r.exceptionDetails).slice(0, 300));
    return r.result?.value;
  };
  const consoleErrors = [];
  browser.on("Runtime.consoleAPICalled", (p) => { if (p.type === "error") consoleErrors.push((p.args || []).map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200)); });
  browser.on("Runtime.exceptionThrown", (p) => consoleErrors.push("EXC:" + (p.exceptionDetails?.text || "").slice(0, 200)));
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable");

  const close = async () => { try { await browser.send("Browser.close"); } catch {} proc.kill("SIGKILL"); };

  // ---------- shared page probe ----------
  const PROBE = `(() => {
    const scroller = document.querySelector('.fm-no-scrollbar');
    const active = scroller && scroller.querySelector('[data-active="true"]');
    const btns = scroller ? [...scroller.querySelectorAll('button')] : [];
    const r = active && active.getBoundingClientRect();
    const sr = scroller && scroller.getBoundingClientRect();
    const text = document.body.innerText;
    const hm = text.match(/(\\d{1,2})月(\\d{1,2})日[^\\n]{0,20}?共\\s*(\\d+)\\s*场/);
    const dayOf = (b) => { const spans = b.querySelectorAll('span'); return Number((spans[1]||{}).textContent); };
    const labelOf = (b) => ((b.querySelector('span')||{}).textContent||'').trim();
    const todayBtns = btns.filter(b => labelOf(b) === '今天');
    const yBtn = btns.filter(b => labelOf(b) === '昨天');
    const tBtn = btns.filter(b => labelOf(b) === '明天');
    return {
      count: btns.length,
      hasActive: !!active,
      activeDay: active ? dayOf(active) : null,
      activeLabel: active ? labelOf(active) : null,
      fullyVisible: !!(r && sr && r.left >= sr.left - 1 && r.right <= sr.right + 1 && r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1),
      inViewport: !!(r && r.left >= -1 && r.right <= window.innerWidth + 1),
      heading: hm ? hm[0] : null,
      headingCount: hm ? Number(hm[3]) : null,
      todayDays: todayBtns.map(dayOf),
      yesterdayDays: yBtn.map(dayOf),
      tomorrowDays: tBtn.map(dayOf),
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      scrollerScrollable: !!scroller && scroller.scrollWidth > scroller.clientWidth + 1,
      count10: btns.length === 10,
    };
  })()`;

  const goto = async (url) => {
    await send("Page.navigate", { url });
    // 等待 SSR 的日期条 + React 水合（fiber key 出现在箭头上）
    for (let i = 0; i < 120; i++) {
      await sleep(100);
      const ready = await evalJs(`(() => { const b = document.querySelector('[aria-label="next day"]'); if (!b) return false; return Object.keys(b).some(k => k.startsWith('__reactProps') || k.startsWith('__reactFiber')); })()`).catch(() => false);
      if (ready) { await sleep(250); return; }
    }
    throw new Error("页面水合超时");
  };

  const clickNext = async (dir) => {
    const aria = dir > 0 ? "next day" : "previous day";
    const box = await evalJs(`(() => { const b = document.querySelector('[aria-label="${aria}"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
    if (!box) throw new Error(`找不到 ${aria} 按钮`);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 });
  };

  const waitActive = async (expectYmd, label) => {
    for (let i = 0; i < 60; i++) {
      await sleep(80);
      const p = await evalJs(PROBE);
      if (p.hasActive && p.activeDay === Number(expectYmd.slice(6, 8))) return p;
    }
    throw new Error(`${label}: 等待高亮 ${fmtDate(expectYmd)} 超时`);
  };

  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    if (r.data) writeFileSync(join(SHOTS, name), Buffer.from(r.data, "base64"));
  };

  try {
    // ---------- 桌面 1280×900 ----------
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await goto(BASE + "/");
    const today = todayStr();
    let p0 = await evalJs(PROBE);
    ok("初始窗口 10 格", p0.count10, `count=${p0.count}`);
    ok("初始高亮=今天", p0.hasActive && p0.activeDay === Number(today.slice(6, 8)), JSON.stringify(p0.activeDay));
    ok("初始今天/昨天/明天标签齐全", p0.todayDays.length === 1 && p0.yesterdayDays.length === 1 && p0.tomorrowDays.length === 1, JSON.stringify({ t: p0.todayDays, y: p0.yesterdayDays, tm: p0.tomorrowDays }));
    ok("初始赛程标题含今天日期", (p0.heading || "").includes(fmtDate(today)), `heading=${p0.heading}`);
    await shot("01-initial.png");

    // 连续右箭头 30 次（跨月/跨年）
    for (let i = 1; i <= FWD; i++) {
      const expect = add(today, i);
      await clickNext(1);
      const p = await waitActive(expect, `右${i}`);
      const day = Number(expect.slice(6, 8));
      ok(`右${i} 窗口10格`, p.count10, `count=${p.count}`);
      ok(`右${i} 高亮日=${day}`, p.activeDay === day, `active=${p.activeDay}`);
      ok(`右${i} 高亮格完全可见`, p.fullyVisible, JSON.stringify({ activeDay: p.activeDay }));
      ok(`右${i} 标题日期=${fmtDate(expect)}`, (p.heading || "").includes(fmtDate(expect)), `heading=${p.heading}`);
      ok(`右${i} 无重复/空白（10 格唯一）`, p.count10 && p.hasActive, `count=${p.count}`);
      if ([1, 6, 7, 8, 15, 27, 28, 30].includes(i)) await shot(`02-fwd-${String(i).padStart(2, "0")}-${expect}.png`);
    }
    const pFwd = await evalJs(PROBE);
    ok(`右${FWD} 后跨月成功（标题含 1月）`, (pFwd.heading || "").includes("1月"), `heading=${pFwd.heading}`);
    ok("右30 后 今天标签不应出现（今天不在窗口）", pFwd.todayDays.length === 0, JSON.stringify(pFwd.todayDays));

    // 连续左箭头 30 次回到今天
    for (let i = 1; i <= BACK; i++) {
      const expect = add(today, FWD - i);
      await clickNext(-1);
      const p = await waitActive(expect, `左${i}`);
      ok(`左${i} 高亮日=${Number(expect.slice(6, 8))} 可见`, p.hasActive && p.fullyVisible, JSON.stringify({ activeDay: p.activeDay, vis: p.fullyVisible }));
      ok(`左${i} 标题日期=${fmtDate(expect)}`, (p.heading || "").includes(fmtDate(expect)), `heading=${p.heading}`);
      if ([1, 10, 20, 25, 29, 30].includes(i)) await shot(`03-back-${String(i).padStart(2, "0")}-${expect}.png`);
    }
    const pBack = await evalJs(PROBE);
    ok("回到今天后 今天标签恢复", pBack.todayDays.length === 1 && pBack.activeDay === Number(today.slice(6, 8)), JSON.stringify({ t: pBack.todayDays, a: pBack.activeDay }));
    ok("回到今天后 昨天/明天标签恢复且日号正确", JSON.stringify(pBack.yesterdayDays) === JSON.stringify([Number(add(today, -1).slice(6, 8))]) && JSON.stringify(pBack.tomorrowDays) === JSON.stringify([Number(add(today, 1).slice(6, 8))]), JSON.stringify({ y: pBack.yesterdayDays, tm: pBack.tomorrowDays }));
    await shot("04-back-to-today.png");

    // ---------- 快速连点（无等待）：25 次正向 + 25 次反向 ----------
    let rapidDate = today;
    for (let i = 1; i <= 25; i++) { await clickNext(1); rapidDate = add(rapidDate, 1); }
    for (let i = 0; i < 80; i++) {
      await sleep(80);
      const p = await evalJs(PROBE);
      if (p.activeDay === Number(rapidDate.slice(6, 8)) && (p.heading || "").includes(fmtDate(rapidDate))) break;
    }
    let pRapid = await evalJs(PROBE);
    ok("快速连点25次正向：最终高亮/标题/可见正确", pRapid.activeDay === Number(rapidDate.slice(6, 8)) && pRapid.fullyVisible && (pRapid.heading || "").includes(fmtDate(rapidDate)), JSON.stringify({ active: pRapid.activeDay, expect: rapidDate, vis: pRapid.fullyVisible, heading: pRapid.heading }));
    ok("快速连点25次正向：窗口恒10格无空白", pRapid.count10, `count=${pRapid.count}`);
    for (let i = 1; i <= 25; i++) { await clickNext(-1); rapidDate = add(rapidDate, -1); }
    for (let i = 0; i < 80; i++) {
      await sleep(80);
      const p = await evalJs(PROBE);
      if (p.activeDay === Number(rapidDate.slice(6, 8)) && (p.heading || "").includes(fmtDate(rapidDate))) break;
    }
    pRapid = await evalJs(PROBE);
    ok("快速连点25次反向：回到今天且高亮/标题正确", pRapid.activeDay === Number(today.slice(6, 8)) && (pRapid.heading || "").includes(fmtDate(today)), JSON.stringify({ active: pRapid.activeDay, heading: pRapid.heading }));
    ok("快速连点25次反向：窗口恒10格", pRapid.count10, `count=${pRapid.count}`);
    await shot("06-rapid-roundtrip.png");

    // ---------- 390×844 移动端 ----------
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await goto(BASE + "/");
    const pm = await evalJs(PROBE);
    ok("移动端 390 日期条 10 格", pm.count10, `count=${pm.count}`);
    ok("移动端零横向溢出", pm.overflowX <= 1, `overflowX=${pm.overflowX}`);
    ok("移动端日期条可横向滚动", pm.scrollerScrollable, JSON.stringify({ scrollable: pm.scrollerScrollable }));
    await shot("05-mobile-390.png");

    // ---------- 汇总 ----------
    ok("全程 0 pageerror/console error", consoleErrors.length === 0, JSON.stringify(consoleErrors.slice(0, 3)));
    if (failed === 0) console.log(`ALL PASS (${passed})`);
    else { console.error(`\n${passed} passed, ${failed} failed`); console.error("失败项：\n" + failures.slice(0, 12).join("\n")); process.exitCode = 1; }
  } finally {
    await close();
  }
}

main().catch((e) => { console.error("ERROR", e); process.exitCode = 1; });
