/**
 * Round 44 视觉/布局回归检查（零依赖，真 Chrome + CDP）
 *
 * 用法：
 *   node scripts/test-round44-layout.mjs --base=http://localhost:3101 [--shots=/tmp/r44-after]
 *
 * 覆盖（对应 docs/round-44/01-home-layout-visual.md 的边界合约）：
 *   A. lg 断点（1112×834）：右栏下限 = 280px（不再是 368px），中栏因此变宽
 *   B. xl 断点（1280/1440）：右栏仍为 368px，与改动前一致
 *   C. 390×844：零横向溢出
 *   D. 精确规格：比分 19px/800、联赛名 --fm-ink-4(139,150,168)/500、
 *      首屏「正在进行」#ff6f8f(255,111,143)/30px + 8px 脉冲点、「覆盖赛事」17px rgba(255,255,255,.75)、
 *      直播 chip 日间 #b3294f/rgba(200,54,95,.12)、暗色 #ff9db3/rgba(255,111,143,.18)
 *   E. 头卡遮罩渐变左深右透（起点 #15213a）
 */
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? true] : [a, true];
  }),
);
const BASE = (args.base || "http://localhost:3101").replace(/\/$/, "");
const SHOTS = args.shots ? String(args.shots) : "";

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
      const t = setTimeout(() => rej(new Error("timeout")), 20000);
      ws.addEventListener("open", () => {
        clearTimeout(t);
        res();
      });
      ws.addEventListener("error", () => rej(new Error("ws error")));
    });
    c.ws.addEventListener("message", (ev) => c._on(ev));
    return c;
  }
  _on(ev) {
    let m;
    try {
      m = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data));
    } catch {
      return;
    }
    if (m.id != null) {
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result || {});
      return;
    }
    for (const f of this.listeners.get(m.method) || []) {
      try {
        f(m.params || {}, m.sessionId);
      } catch {}
    }
  }
  on(m, f) {
    if (!this.listeners.has(m)) this.listeners.set(m, new Set());
    this.listeners.get(m).add(f);
    return () => this.listeners.get(m)?.delete(f);
  }
  send(method, params = {}, sessionId) {
    const id = ++this.seq;
    const p = { id, method, params };
    if (sessionId) p.sessionId = sessionId;
    return new Promise((res, rej) => {
      this.pending.set(id, { resolve: res, reject: rej });
      try {
        this.ws.send(JSON.stringify(p));
      } catch (e) {
        this.pending.delete(id);
        rej(e);
      }
    });
  }
  close() {
    try {
      this.ws?.close();
    } catch {}
  }
}

const results = [];
const check = (name, cond, detail = "") => {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " —— " + detail : ""}`);
};
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

const port = 10200 + Math.floor(Math.random() * 300);
const ud = `/tmp/r44-layout-profile-${port}`;
rmSync(ud, { recursive: true, force: true });
mkdirSync(ud, { recursive: true });
if (SHOTS) {
  rmSync(SHOTS, { recursive: true, force: true });
  mkdirSync(SHOTS, { recursive: true });
}
const chrome = spawn(
  "/usr/bin/google-chrome",
  [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--no-first-run",
    "--disable-dev-shm-usage",
    "--hide-scrollbars",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${ud}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

let info;
for (let i = 0; i < 75; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`);
    if (r.ok) {
      info = await r.json();
      break;
    }
  } catch {}
  await sleep(200);
}
if (!info) {
  console.error("chrome 启动失败");
  process.exit(2);
}
const cdp = await CDP.connect(info.webSocketDebuggerUrl);
const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
const send = (m, p = {}) => cdp.send(m, p, sessionId);
await send("Page.enable");
await send("Runtime.enable");
const errors = [];
cdp.on("Runtime.exceptionThrown", (p, s) => {
  if (s === sessionId) errors.push(p?.exceptionDetails?.text || "exception");
});
const evalJs = async (expr, timeout = 45000) => {
  const r = await send("Runtime.evaluate", {
    expression: expr,
    returnByValue: true,
    awaitPromise: true,
    timeout,
  });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || "eval");
  return r.result?.value;
};
const metrics = async (w, h, mobile = false) =>
  send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
const nav = async (path = "/") => {
  await send("Page.navigate", { url: `${BASE}${path}?r44check=${Date.now()}` });
  await sleep(900);
  for (let i = 0; i < 120; i++) {
    const hydrated = await evalJs(
      `!!document.querySelector("main") && Object.keys(document.querySelector("main")).some(k => k.startsWith("__reactFiber$"))`,
      5000,
    ).catch(() => false);
    if (hydrated) break;
    await sleep(250);
  }
  await sleep(600);
};
const shot = async (name) => {
  if (!SHOTS) return;
  const { data } = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  writeFileSync(join(SHOTS, name), Buffer.from(data, "base64"));
  console.log("saved", join(SHOTS, name));
};
const gridMetrics = () =>
  evalJs(`(function(){
    var grid = document.querySelector('div[class*="lg:grid-cols-"]');
    if (!grid) return null;
    var kids = Array.from(grid.children).map(function(el){ return Math.round(el.getBoundingClientRect().width); });
    var sw = document.documentElement.scrollWidth, iw = window.innerWidth;
    return { widths: kids, sw: sw, iw: iw, gridW: Math.round(grid.getBoundingClientRect().width) };
  })()`);

try {
  // ---------- A. lg 断点 1112×834 ----------
  await metrics(1112, 834);
  await nav("/");
  let g = await gridMetrics();
  check("A1 1112 三栏存在", !!g && g.widths.length === 3, JSON.stringify(g));
  check("A2 1112 左栏 212px 不变", g && near(g.widths[0], 212), `left=${g?.widths?.[0]}`);
  check("A3 1112 右栏 280px（lg 下限，不再 368）", g && near(g.widths[2], 280), `right=${g?.widths?.[2]}`);
  check("A4 1112 中栏明显变宽（≥490，改动前为 412）", g && g.widths[1] >= 490, `middle=${g?.widths?.[1]}`);
  check("A5 1112 零横向溢出", g && g.sw <= g.iw + 1, `sw=${g?.sw} iw=${g?.iw}`);

  // 精确规格断言（日间）
  const spec = await evalJs(`(function(){
    function cs(sel){ var el = document.querySelector(sel); return el ? getComputedStyle(el) : null; }
    var score = cs('.score-pill--list');
    var league = cs('.fm-grouphead .t-title');
    var heroLive = cs('.fm-hero-stat-num--live');
    var heroComps = cs('.fm-hero-stat-num--comps');
    var dot = document.querySelector('.fm-hero-pulse-dot');
    var dotBox = dot ? dot.getBoundingClientRect() : null;
    var scrim = document.querySelector('.fm-hero-card');
    var scrimBefore = scrim ? getComputedStyle(scrim, '::before').backgroundImage : '';
    return {
      scoreFont: score ? score.fontSize : null,
      scoreWeight: score ? score.fontWeight : null,
      scoreColor: score ? score.color : null,
      leagueColor: league ? league.color : null,
      leagueWeight: league ? league.fontWeight : null,
      heroLiveColor: heroLive ? heroLive.color : null,
      heroLiveFont: heroLive ? heroLive.fontSize : null,
      heroCompsColor: heroComps ? heroComps.color : null,
      heroCompsFont: heroComps ? heroComps.fontSize : null,
      dot: dotBox ? { w: dotBox.width, h: dotBox.height } : null,
      scrim: scrimBefore
    };
  })()`);
  // 0 场直播时（--live 类不渲染）用同 class 探针校验 CSS 契约，不放过规格断言
  const liveProbe = await evalJs(`(function(){
    var heroLive = document.querySelector('.fm-hero-stat-num--live');
    var dot = document.querySelector('.fm-hero-pulse-dot');
    if (!heroLive) {
      heroLive = document.createElement('span');
      heroLive.className = 'fm-hero-stat-num fm-hero-stat-num--live';
      heroLive.textContent = '1';
      document.body.appendChild(heroLive);
    }
    if (!dot) {
      dot = document.createElement('span');
      dot.className = 'fm-hero-pulse-dot';
      document.body.appendChild(dot);
    }
    var s = getComputedStyle(heroLive);
    var d = getComputedStyle(dot);
    var b = dot.getBoundingClientRect();
    var otp = { color: s.color, size: s.fontSize, dotW: b.width, dotH: b.height, dotAnim: d.animationName };
    heroLive.remove(); dot.remove();
    return otp;
  })()`);
  const hasLive = await evalJs(`!!document.querySelector('.fm-hero-stat-num--live')`);
  check("D1 比分 19px", spec.scoreFont === "19px", spec.scoreFont);
  check("D2 比分字重 800", spec.scoreWeight === "800", spec.scoreWeight);
  check("D3 联赛名 #8b96a8(139,150,168)", spec.leagueColor === "rgb(139, 150, 168)", spec.leagueColor);
  check("D4 联赛名字重 500", spec.leagueWeight === "500", spec.leagueWeight);
  check(
    "D5「正在进行」#ff6f8f + 30px",
    liveProbe.color === "rgb(255, 111, 143)" && liveProbe.size === "30px",
    `${liveProbe.color}/${liveProbe.size}${hasLive ? "（真实直播数据）" : "（0 场直播，探针校验 CSS 契约）"}`,
  );
  check(
    "D6「覆盖赛事」17px rgba(255,255,255,.75)",
    spec.heroCompsFont === "17px" && spec.heroCompsColor === "rgba(255, 255, 255, 0.75)",
    `${spec.heroCompsFont}/${spec.heroCompsColor}`,
  );
  check(
    "D7 脉冲点 8×8 + 呼吸动画",
    near(liveProbe.dotW, 8, 0.6) && near(liveProbe.dotH, 8, 0.6) && liveProbe.dotAnim === "fm-hero-breath",
    JSON.stringify(liveProbe),
  );
  check("D8 头卡遮罩左深右透（#15213a 起）", /15213a|21, 33, 58/.test(String(spec.scrim)), String(spec.scrim).slice(0, 70));
  await shot("after-1112-day.png");

  // 日间直播 chip 颜色（若无直播行则注入契约元素校验 CSS）
  const lightChip = await evalJs(`(function(){
    var live = document.querySelector('[data-status-chip="live"]');
    var ft = document.querySelector('[data-status-chip="ft"]');
    var probe = document.createElement('span');
    probe.className = 'status-chip status-chip--live';
    probe.style.display = 'inline-flex';
    document.body.appendChild(probe);
    var pcs = getComputedStyle(probe);
    var out = { live: null, ft: null };
    if (live) { var s = getComputedStyle(live); out.live = { color: s.color, bg: s.backgroundColor }; }
    else out.live = { color: pcs.color, bg: pcs.backgroundColor, injected: true };
    if (ft) { var f = getComputedStyle(ft); out.ft = { color: f.color, bg: f.backgroundColor }; }
    probe.remove();
    return out;
  })()`);
  check(
    "D9 日间直播 chip #b3294f / rgba(200,54,95,.12)",
    lightChip.live.color === "rgb(179, 41, 79)" && lightChip.live.bg === "rgba(200, 54, 95, 0.12)",
    JSON.stringify(lightChip.live),
  );
  if (lightChip.ft) {
    check("D10 完场 chip 文字 --fm-ink-3(100,112,132)", lightChip.ft.color === "rgb(100, 112, 132)", JSON.stringify(lightChip.ft));
  }

  // 暗色模式 chip
  await evalJs(`document.documentElement.classList.add('dark'); localStorage.setItem('fm-theme','dark');`);
  await sleep(400);
  const darkChip = await evalJs(`(function(){
    var live = document.querySelector('[data-status-chip="live"]');
    var probe = document.createElement('span');
    probe.className = 'status-chip status-chip--live';
    document.body.appendChild(probe);
    var pcs = getComputedStyle(probe);
    var out = live ? { color: getComputedStyle(live).color, bg: getComputedStyle(live).backgroundColor } : { color: pcs.color, bg: pcs.backgroundColor, injected: true };
    probe.remove();
    return out;
  })()`);
  check(
    "D11 暗色直播 chip #ff9db3 / rgba(255,111,143,.18)",
    darkChip.color === "rgb(255, 157, 179)" && darkChip.bg === "rgba(255, 111, 143, 0.18)",
    JSON.stringify(darkChip),
  );
  await shot("after-1112-dark.png");

  // ---------- B. xl 断点 ----------
  // 断点边界：1279 仍属 lg（右栏 280），1280 起进入 xl（右栏 368）
  for (const w of [1279, 1280, 1440]) {
    await metrics(w, 900);
    await evalJs(`document.documentElement.classList.remove('dark'); localStorage.removeItem('fm-theme');`);
    await nav("/");
    g = await gridMetrics();
    if (w === 1279) {
      // 1279 仍属 lg：右栏 = clamp(280, 25%, 430)，随 25% 浮动但必然 < 旧的 368 下限
      check(
        "B 1279 仍属 lg：右栏 280–368 之间（下限已降）",
        !!g && g.widths[2] >= 280 && g.widths[2] < 368,
        `right=${g?.widths?.[2]}`,
      );
    } else {
      check(`B ${w} 右栏 368px（xl 不变）`, !!g && near(g.widths[2], 368), `right=${g?.widths?.[2]}`);
    }
    check(`B ${w} 左栏 212px`, !!g && near(g.widths[0], 212), `left=${g?.widths?.[0]}`);
    check(`B ${w} 零横向溢出`, !!g && g.sw <= g.iw + 1, `sw=${g?.sw} iw=${g?.iw}`);
    if (w === 1280) await shot("after-1280-day.png");
  }

  // ---------- C. 移动端 ----------
  await metrics(390, 844, true);
  await nav("/");
  g = await gridMetrics();
  const mob = await evalJs(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
  check("C1 390×844 零横向溢出", mob.sw <= mob.iw + 1, `sw=${mob.sw} iw=${mob.iw}`);
  await shot("after-390-day.png");

  check("E1 0 console error", errors.length === 0, errors.slice(0, 2).join(" | "));
} catch (e) {
  check("脚本执行", false, String(e));
} finally {
  const pass = results.filter((r) => r.ok).length;
  const fail = results.length - pass;
  console.log(`\nSUMMARY pass=${pass} fail=${fail} total=${results.length}`);
  if (SHOTS) writeFileSync(join(SHOTS, "results.json"), JSON.stringify(results, null, 2));
  cdp.close();
  chrome.kill();
  process.exit(fail === 0 ? 0 : 1);
}
