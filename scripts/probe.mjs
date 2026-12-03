#!/usr/bin/env node
/**
 * DOM 探针：在真实浏览器里跑一段 JS，把结果打回来。
 * 用来核验计算样式、元素几何、是否存在重叠 —— 无需 Puppeteer/Playwright。
 *
 * 用法：
 *   node scripts/probe.mjs <url> '<js 表达式（可为 async，可返回 Promise）>'
 *   node scripts/probe.mjs <url> --file=./probe.js
 *   node scripts/probe.mjs <url> '...' --mobile
 *
 * 例：
 *   node scripts/probe.mjs / 'getComputedStyle(document.body).color'
 *   node scripts/probe.mjs / 'document.querySelectorAll("a").length'
 *   node scripts/probe.mjs /match/1 'JSON.stringify([...document.images].filter(i=>i.naturalWidth===0).length)'
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const argv = process.argv.slice(2);
const flags = argv.filter((a) => a.startsWith('--'));
const pos = argv.filter((a) => !a.startsWith('--'));

const isMobile = flags.includes('--mobile');
const fileFlag = flags.find((f) => f.startsWith('--file='));
const settleFlag = flags.find((f) => f.startsWith('--settle='));

if (pos.length < 2 && !fileFlag) {
  console.error("用法: node scripts/probe.mjs <url> '<js>' [--file=x.js] [--mobile]");
  process.exit(2);
}

let url = pos[0];
if (!/^https?:\/\//i.test(url)) url = 'http://localhost:3000' + (url.startsWith('/') ? url : '/' + url);
const code = fileFlag ? readFileSync(fileFlag.split('=')[1], 'utf8') : pos[1];

const engine =
  process.env.QA_SHOT_ENGINE ||
  [
    path.join(os.homedir(), '.cache/qa-shot/Shot.app/Contents/MacOS/Electron'),
    '/tmp/qa-engine/Shot.app/Contents/MacOS/Electron',
  ].find((p) => existsSync(p));

if (!engine) {
  console.error('未找到浏览器内核。请先运行: bash scripts/setup-browser.sh');
  process.exit(3);
}

const config = {
  url,
  out: '/tmp/qa-shots/_probe.png',
  width: isMobile ? 390 : 1280,
  height: isMobile ? 844 : 900,
  dsf: 1,
  settle: settleFlag ? Number(settleFlag.split('=')[1]) : 2500,
  eval: code,
  ...(isMobile ? { userAgent: IPHONE_UA } : {}),
};

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
env.QA_SHOT_JSON = JSON.stringify(config);
env.QA_SHOT_RUNNER = path.join(__dirname, 'capture-main.cjs');

    // --no-sandbox: 任何外层沙箱（seatbelt 等）托管本进程时，Chromium 自带沙箱会以
    // "sandbox initialization failed: Operation not permitted"（exit 133）静默崩掉；
    // probe.mjs 只回传匹配 ERROR 的 stderr，症状就是「探针没有返回结果」。
const child = spawn(engine, ["--no-sandbox"], { env, stdio: ['ignore', 'pipe', 'pipe'] });

let out = '';
child.stdout.on('data', (d) => {
  out += d.toString();
});
child.stderr.on('data', (d) => {
  const s = d.toString();
  if (/ERROR|Error:|Unhandled/.test(s)) process.stderr.write(s);
});

const timer = setTimeout(() => {
  console.error('超时 60s');
  child.kill('SIGKILL');
}, 60000);

child.on('exit', () => {
  clearTimeout(timer);
  const line = out.split('\n').find((l) => l.startsWith('EVAL '));
  if (!line) {
    console.error('探针没有返回结果');
    process.exit(1);
  }
  const payload = JSON.parse(line.slice(5));
  if (!payload.ok) {
    console.error('JS 抛错: ' + payload.error);
    process.exit(1);
  }
  // 结果优先按 JSON 美化输出
  const v = payload.value;
  if (typeof v === 'string') {
    try {
      console.log(JSON.stringify(JSON.parse(v), null, 2));
    } catch {
      console.log(v);
    }
  } else {
    console.log(JSON.stringify(v, null, 2));
  }
});
