/**
 * Electron 主进程截图器（由 scripts/shot.mjs 通过自建 Electron bundle 拉起）
 * 配置从环境变量 QA_SHOT_JSON 读取，不依赖 puppeteer/playwright。
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CFG = JSON.parse(process.env.QA_SHOT_JSON || '{}');
const DPR = CFG.dsf || 2;
const MAX_H = CFG.maxHeight || 16000;

/**
 * 每个实例必须独占一个 userData 目录。
 *
 * 本 bundle 的 CFBundleName 是 "TRAE SOLO CN"，若不定 userData，Electron 会让
 * 所有实例共用 `~/Library/Application Support/TRAE SOLO CN`：里面的
 * `Local Storage/leveldb/LOCK`、`Cookies`、`SingletonLock` 会被多个进程同时写。
 * 症状是某一个实例静默退出、stdout 一条 EVAL 都没有，上层只看到
 * 「探针没有返回结果」（probe.mjs exit 1），完全无法定位。
 *
 * 必须在 app.whenReady() 之前设置，之后设无效。
 * 跑完不删（本机有 delete-shim，会崩），靠系统临时目录自行回收。
 */
if (!CFG.userDataDir) {
  const uniq = `${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const dir = path.join(os.tmpdir(), `qa-shot-${uniq}`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    CFG.userDataDir = dir;
  } catch (e) {
    // 建目录失败也不能让探针整体挂掉，退回默认行为
    CFG.userDataDir = null;
  }
}
if (CFG.userDataDir) {
  app.setPath('userData', CFG.userDataDir);
  // 同一份数据不留给下一个实例，避免 cookie / 缓存串味
  app.setPath('sessionData', CFG.userDataDir);
}

app.commandLine.appendSwitch('force-device-scale-factor', String(DPR));
app.commandLine.appendSwitch('disable-lcd-text');
app.disableHardwareAcceleration();

/**
 * 主题必须由脚本固定，不能依赖浏览器 profile 的残留状态。
 *
 * app 的 ThemeProvider 取主题的顺序是：localStorage["fm-theme"] →
 * `prefers-color-scheme`。需求书 §一 明确「本轮所有对比度均在暗色下测量，
 * html.class = "dark"」，但脚本此前从未固定过主题 —— 之前之所以一直是暗色，
 * 是因为旧的共享 profile 里恰好残留了 fm-theme=dark。一旦 userData 隔离
 * （每个实例全新 profile），就会退回系统偏好，在默认亮色的机器上拿到
 * 亮色色值（G2-a 5.06→4.48、G3-c 4.02→3.71），导致同一份代码跑出两套数字。
 *
 * 修法：把 prefers-color-scheme 固定为 dark（Chromium 原生支持该开关），
 * 使探针结果与机器/缓存无关。需要测亮色时显式传 CFG.colorScheme = "light"。
 */
const COLOR_SCHEME = CFG.colorScheme === 'light' ? 'light' : 'dark';
app.commandLine.appendSwitch('force-color-profile', 'srgb');
app.commandLine.appendSwitch('blink-settings', `preferredColorScheme=${COLOR_SCHEME === 'dark' ? 0 : 1}`);

if (CFG.userDataDir) log('USERDATA ' + CFG.userDataDir);
log('COLORSCHEME ' + COLOR_SCHEME);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(...a) {
  process.stdout.write(a.join(' ') + '\n');
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: CFG.width,
    height: CFG.height,
    show: false,
    webPreferences: {
      backgroundThrottling: false,
      offscreen: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setBackgroundThrottling(false);

  // 网络空闲判定：统计未完成的请求数
  let inflight = 0;
  let lastActivity = Date.now();
  const ses = win.webContents.session;
  ses.webRequest.onBeforeRequest((d, cb) => {
    inflight++;
    lastActivity = Date.now();
    cb({});
  });
  const dec = () => {
    inflight = Math.max(0, inflight - 1);
    lastActivity = Date.now();
  };
  ses.webRequest.onCompleted(dec);
  ses.webRequest.onErrorOccurred(dec);

  if (CFG.userAgent) win.webContents.setUserAgent(CFG.userAgent);

  await win.loadURL(CFG.url);
  win.webContents.setUserAgent(CFG.userAgent || win.webContents.getUserAgent());

  // 等网络空闲 + 至少 800ms
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (inflight === 0 && Date.now() - lastActivity > 500 && Date.now() - t0 > 800) break;
    await sleep(100);
  }
  // 等客户端 fetch 渲染
  await sleep(CFG.settle != null ? CFG.settle : 2500);

  // 滚一遍触发懒加载图片，再回顶部
  await win.webContents.executeJavaScript(`(async () => {
    const step = Math.round(innerHeight * 0.8);
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise(r => setTimeout(r, 60));
    }
    window.scrollTo(0, 0);
    await new Promise(r => setTimeout(r, 250));
  })()`);
  await sleep(600);

  if (CFG.scrollTo) {
    await win.webContents.executeJavaScript(`window.scrollTo(0, ${Number(CFG.scrollTo)})`);
    await sleep(700);
  }

  if (CFG.eval) {
    const out = await win.webContents.executeJavaScript(
      `(async () => { try { const v = await (${CFG.eval}); return JSON.stringify({ ok: true, value: v }); } catch (e) { return JSON.stringify({ ok: false, error: String(e && e.message || e) }); } })()`,
    );
    log('EVAL ' + out);
    if (CFG.evalOnly) {
      app.quit();
      return;
    }
    await sleep(400);
  }

  const raw = await win.webContents.executeJavaScript(`JSON.stringify({
    dpr: window.devicePixelRatio,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    scrollY: window.scrollY,
    scrollWidth: Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0),
    scrollHeight: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)
  })`);
  const m = JSON.parse(raw);
  log('METRICS ' + raw);

  // 真实鼠标悬停：把指针移到目标元素中心，等过渡跑完再截图（--hover=selector）
  if (CFG.hover) {
    try {
      const rect = await win.webContents.executeJavaScript(`(() => {
        const el = document.querySelector(${JSON.stringify(CFG.hover)});
        if (!el) return null;
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()`);
      if (rect) {
        win.webContents.sendInputEvent({ type: 'mouseMove', x: rect.x, y: rect.y });
        await new Promise((r) => setTimeout(r, 550));
        console.log('HOVER ' + JSON.stringify(rect));
      } else {
        console.log('HOVER_MISS ' + CFG.hover);
      }
    } catch (e) {
      console.log('HOVER_ERR ' + (e && e.message));
    }
  }

  // ── 悬停稳定性审计（--hover-audit）───────────────────────────────────────
  // 真实鼠标移入 → 等过渡 → 量元素中心点 / 父级 / 兄弟节点 / 页面滚动是否变化。
  // 用途：抓「transform 覆盖 translate 导致元素位移」「position:relative 让绝对定位元素
  // 掉回文档流导致整块跳动」这类只有真实 hover 才会暴露的问题。
  if (CFG.hoverAudit) {
    const AUDIT_SEL =
      CFG.auditSelector ||
      'a[href],button:not(:disabled),[role="button"],[role="tab"],summary,tr[data-srow],[data-srow]';
    const LIMIT = CFG.auditLimit || 25;
    const exec = (code) => win.webContents.executeJavaScript(code);
    const total = await exec(`(() => {
      const SEL = ${JSON.stringify(AUDIT_SEL)};
      const arr = [];
      for (const el of document.querySelectorAll(SEL)) {
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') continue;
        let up = el.parentElement, nested = false;
        while (up) { if (up.matches(SEL)) { nested = true; break; } up = up.parentElement; }
        if (nested) continue;
        arr.push(el);
      }
      window.__ofAudit = arr;
      return arr.length;
    })()`);
    const measure = () => exec(`(() => {
      const el = window.__ofAudit[window.__ofAuditIdx];
      if (!el) return null;
      const rr = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { cx: +(r.left + r.width / 2).toFixed(2), cy: +(r.top + r.height / 2).toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2) }; };
      let root = el.parentElement;
      if (root) root = root.parentElement;
      return JSON.stringify({
        label: el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''),
        text: ((el.getAttribute('aria-label') || el.textContent || '') + '').trim().slice(0, 28),
        self: rr(el),
        parent: rr(el.parentElement),
        next: rr(el.nextElementSibling),
        after: rr(root ? root.nextElementSibling : null),
        hovered: el.matches(':hover'),
        centerDelta: (() => { const r = el.getBoundingClientRect(); return { dx: +(r.left + r.width / 2 - (window.__ofAuditBefore ? window.__ofAuditBefore.cx : 0)).toFixed(2), dy: +(r.top + r.height / 2 - (window.__ofAuditBefore ? window.__ofAuditBefore.cy : 0)).toFixed(2) }; })(),
        scrollY: Math.round(window.scrollY),
        scrollX: Math.round(window.scrollX),
      });
    })()`);
    const results = [];
    for (let i = 0; i < total && results.length < LIMIT; i++) {
      await exec(`window.__ofAuditIdx = ${i}; (() => {
        const el = window.__ofAudit[${i}];
        if (el) el.scrollIntoView({ block: 'center', inline: 'center' });
        return true;
      })()`);
      await sleep(320);
      const beforeRaw = await measure();
      if (!beforeRaw) continue;
      const before = JSON.parse(beforeRaw);
      if (!before.self) continue;
      // 记录基线中心点供 centerDelta 计算
      await exec(`window.__ofAuditBefore = ${JSON.stringify({ cx: before.self.cx, cy: before.self.cy })};`);
      win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(before.self.cx), y: Math.round(before.self.cy) });
      await sleep(420);
      const afterRaw = await measure();
      // 移开鼠标，避免影响下一个元素
      win.webContents.sendInputEvent({ type: 'mouseMove', x: 4, y: 4 });
      await sleep(140);
      if (!afterRaw) continue;
      const after = JSON.parse(afterRaw);
      const d = (a, b) => (a && b ? +(a - b).toFixed(2) : 0);
      results.push({
        label: before.label,
        text: before.text,
        hovered: after.hovered,
        out: {
          dx: d(after.self.cx, before.self.cx),
          dy: d(after.self.cy, before.self.cy),
          w: d(after.self.w, before.self.w),
          h: d(after.self.h, before.self.h),
        },
        parent: { dx: d(after.parent && after.parent.cx, before.parent && before.parent.cx), dy: d(after.parent && after.parent.cy, before.parent && before.parent.cy) },
        next: { dx: d(after.next && after.next.cx, before.next && before.next.cx), dy: d(after.next && after.next.cy, before.next && before.next.cy) },
        after: { dx: d(after.after && after.after.cx, before.after && before.after.cx), dy: d(after.after && after.after.cy, before.after && before.after.cy) },
        scroll: { dx: after.scrollX - before.scrollX, dy: after.scrollY - before.scrollY },
      });
    }
    console.log('HOVER_AUDIT ' + JSON.stringify({ url: CFG.url, selector: AUDIT_SEL, total, tested: results.length, results }));
  }

  // 悬停之后再执行一次探针（--eval-hover-file）：用于测量 hover 态几何（卡片遮挡、位移）
  if (CFG.evalHover) {
    try {
      const rawHover = await win.webContents.executeJavaScript(
        `(async () => { return (${CFG.evalHover}); })()`
      );
      console.log('EVAL_HOVER ' + (typeof rawHover === 'string' ? rawHover : JSON.stringify(rawHover)));
    } catch (e) {
      console.log('EVAL_HOVER_ERR ' + (e && e.message));
    }
  }

  const clipH = CFG.viewportOnly ? m.innerHeight : Math.min(m.scrollHeight, MAX_H);
  win.webContents.debugger.attach('1.3');
  const shot = await win.webContents.debugger.sendCommand('Page.captureScreenshot', {
    format: 'png',
    // 视口截图必须关掉：开启后 Chromium 会把整个文档铺开渲染，
    // sticky 元素不再吸顶，滚动位置的内容会和吸顶图层叠在一起（截图出现“鬼影”）。
    captureBeyondViewport: !CFG.viewportOnly,
    clip: { x: 0, y: CFG.viewportOnly ? Math.round(m.scrollY) : 0, width: Math.max(m.innerWidth, Math.min(m.scrollWidth, m.innerWidth)), height: clipH, scale: 1 },
  });

  const outPath = path.resolve(CFG.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));

  // 渲染期诊断信息（供 QA 判读）
  const diag = await win.webContents.executeJavaScript(`(() => {
    const imgs = [...document.images];
    const failed = imgs.filter(i => i.complete && i.naturalWidth === 0 && i.currentSrc);
    const pending = imgs.filter(i => !i.complete);
    const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
    const docW = window.innerWidth;
    // 找出横向溢出容器的元素
    const offenders = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > docW + 2 || r.left < -2) {
        offenders.push((el.tagName.toLowerCase()) + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0,2).join('.') : '') + ' [' + Math.round(r.left) + '..' + Math.round(r.right) + ']');
        if (offenders.length >= 6) break;
      }
    }
    return JSON.stringify({
      totalImgs: imgs.length,
      failedImgs: failed.length,
      pendingImgs: pending.length,
      failedSample: failed.slice(0, 4).map(i => i.currentSrc.slice(0, 90)),
      overflowX,
      offenders,
    });
  })()`);
  log('DIAG ' + diag);
  log('OK ' + outPath);
  app.quit();
}).catch((e) => {
  log('ERROR ' + (e && e.message));
  app.exit(1);
});
