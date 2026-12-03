#!/usr/bin/env node
/**
 * 全页截图 CLI（无需下载 Chromium：复用本机 Electron 应用的内核）
 *
 * 用法：
 *   node scripts/shot.mjs <url> <outfile> [width] [height] [--mobile] [--settle=ms] [--dsf=2]
 *
 * 例：
 *   node scripts/shot.mjs http://localhost:3000/ /tmp/qa-shots/home.png
 *   node scripts/shot.mjs http://localhost:3000/ /tmp/qa-shots/m/home.png --mobile
 *   node scripts/shot.mjs http://localhost:3000/leagues/47/table out.png 1440 1000
 *
 * 默认 1280x900 / deviceScaleFactor 2 / 全页截图。
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const MOBILE_W = 390;
const MOBILE_H = 844;

function usage(msg) {
  if (msg) console.error('错误：' + msg);
  console.error('用法: node scripts/shot.mjs <url> <outfile> [width] [height] [--mobile] [--settle=ms] [--dsf=n]');
  process.exit(2);
}

const argv = process.argv.slice(2);
const flags = argv.filter((a) => a.startsWith('--'));
const pos = argv.filter((a) => !a.startsWith('--'));

const isMobile = flags.includes('--mobile');
const settleFlag = flags.find((f) => f.startsWith('--settle='));
const dsfFlag = flags.find((f) => f.startsWith('--dsf='));
const viewportOnly = flags.includes('--viewport');
const lightMode = flags.includes('--light');
const evalFileFlag = flags.find((f) => f.startsWith('--eval-file='));
const scrollFlag = flags.find((f) => f.startsWith('--scroll='));
const hoverFlag = flags.find((f) => f.startsWith('--hover='));
const auditSelectorFlag = flags.find((f) => f.startsWith('--audit-selector='));
const auditLimitFlag = flags.find((f) => f.startsWith('--audit-limit='));
const evalHoverFlag = flags.find((f) => f.startsWith('--eval-hover-file='));

if (pos.length < 2) usage('缺少 url 或 outfile');

let url = pos[0];
if (!/^https?:\/\//i.test(url)) url = 'http://localhost:3000' + (url.startsWith('/') ? url : '/' + url);
const outfile = path.resolve(pos[1]);
const width = Number(pos[2]) || (isMobile ? MOBILE_W : 1280);
const height = Number(pos[3]) || (isMobile ? MOBILE_H : 900);

const engine =
  process.env.QA_SHOT_ENGINE ||
  [
    path.join(os.homedir(), '.cache/qa-shot/Shot.app/Contents/MacOS/Electron'),
    '/tmp/qa-engine/Shot.app/Contents/MacOS/Electron',
  ].find((p) => existsSync(p));

if (!engine) {
  console.error('未找到截图内核。请先运行: bash scripts/setup-browser.sh');
  process.exit(3);
}

const config = {
  url,
  out: outfile,
  width: isMobile && !pos[2] ? MOBILE_W : width,
  height: isMobile && !pos[3] ? MOBILE_H : height,
  dsf: dsfFlag ? Number(dsfFlag.split('=')[1]) : 2,
  settle: settleFlag ? Number(settleFlag.split('=')[1]) : 2500,
  ...(viewportOnly ? { viewportOnly: true } : {}),
  ...(lightMode ? { colorScheme: 'light' } : {}),
  ...(scrollFlag ? { scrollTo: Number(scrollFlag.split('=')[1]) } : {}),
  ...(hoverFlag ? { hover: hoverFlag.slice('--hover='.length) } : {}),
  ...(flags.includes('--hover-audit') ? { hoverAudit: true } : {}),
  ...(auditSelectorFlag ? { auditSelector: auditSelectorFlag.slice('--audit-selector='.length) } : {}),
  ...(auditLimitFlag ? { auditLimit: Number(auditLimitFlag.split('=')[1]) } : {}),
  evalOnly: flags.includes('--eval-only'),
  ...(evalFileFlag
    ? { eval: readFileSync(evalFileFlag.split('=').slice(1).join('='), 'utf8') }
    : {}),
  ...(evalHoverFlag
    ? { evalHover: readFileSync(evalHoverFlag.split('=').slice(1).join('='), 'utf8') }
    : {}),
  ...(isMobile ? { userAgent: IPHONE_UA } : {}),
};

const env = { ...process.env };
// 本机全局设置了 ELECTRON_RUN_AS_NODE=1，会让 Electron 退化成纯 Node，必须去掉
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
  process.stdout.write(d);
});
child.stderr.on('data', (d) => {
  const s = d.toString();
  // Electron 会往 stderr 打大量无关日志，只在出问题时保留
  if (/ERROR|Error:|Unhandled/.test(s)) process.stderr.write(s);
});

const timer = setTimeout(() => {
  console.error('超时 60s，强制结束');
  child.kill('SIGKILL');
}, 60000);

child.on('exit', (code) => {
  clearTimeout(timer);
  if (code === 0 && /^OK /m.test(out)) process.exit(0);
  console.error('截图失败，退出码 ' + code);
  process.exit(1);
});
