/**
 * 验证码邮件发送（server-only）。
 *
 * 三种实现，用环境变量切换：
 *   MAIL_PROVIDER=console  （默认）只把验证码写进服务器日志，零依赖；自用阶段可直接从日志拿码
 *   MAIL_PROVIDER=smtp     走 SMTP（QQ 邮箱授权码 / 阿里云邮件推送 / 163 都行）
 *   MAIL_PROVIDER=off      不发送（接口仍返回成功，但验证码只落库，便于压测）
 *
 * SMTP 需要的环境变量：
 *   SMTP_HOST=smtp.qq.com   SMTP_PORT=465   SMTP_SECURE=1
 *   SMTP_USER=xxx@qq.com    SMTP_PASS=<授权码>
 *   MAIL_FROM="One Football <xxx@qq.com>"
 *
 * 阿里云邮件推送（建议正式用，免费 200 封/天）：
 *   SMTP_HOST=smtpdm.aliyun.com  SMTP_PORT=465  SMTP_SECURE=1
 *   SMTP_USER=<发信地址>          SMTP_PASS=<控制台生成的 SMTP 密码>
 *   MAIL_FROM="One Football <noreply@你的域名>"
 *
 * 端口提醒：阿里云 ECS 封了 25 端口，465/587 都实测可达。
 *
 * 多通道兜底（推荐）：`.data/mail.json` 里用 `chain` 配置优先级，前一个失败/超额自动降级：
 *   { "chain": ["aliyun-dm", "smtp"],
 *     "dailyLimit": 150,                       // 阿里云当天发到这个数就不再走它（免费额度 200/天）
 *     "accessKeyId": "...", "accessKeySecret": "...", "accountName": "noreply@bwin369.fun",
 *     "smtp": { "host": "smtp.qq.com", "port": 465, "secure": true,
 *               "user": "xxx@qq.com", "pass": "<授权码>", "from": "One Football <xxx@qq.com>" } }
 * 每天发出多少封阿里云邮件记在 meta 表 `mail:dm:<北京日期>`，进程重启不清零。
 */

import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import { getMeta, setMeta } from "./db";

export type MailProvider = "console" | "smtp" | "smtp2" | "smtp3" | "aliyun-dm" | "off";

export interface MailResult {
  ok: boolean;
  provider: MailProvider;
  /** 发送失败时的原因（不抛错，页面照常提示「验证码已发送」由调用方决定） */
  error?: string;
}

let cached: { key: string; transport: Transporter } | null = null;

interface MailConfig {
  provider?: string;
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  from?: string;
  /** 阿里云邮件推送（API 方式，不需要 SMTP 密码） */
  accessKeyId?: string;
  accessKeySecret?: string;
  accountName?: string;
  fromAlias?: string;
  regionId?: string;
  /** 多通道优先级，例如 ["aliyun-dm","smtp"]；缺省用 provider 单通道 */
  chain?: string[];
  /** 阿里云每天最多发多少封（达到后自动降级到下一个通道），默认 150 */
  dailyLimit?: number;
  /** 备用 SMTP（QQ/163 授权码等），与顶层 host/user/pass 等价；chain 里叫 "smtp" */
  smtp?: { host?: string; port?: number; secure?: boolean; user?: string; pass?: string; from?: string };
  /** 第二、三个 SMTP 账号（多邮箱分流/容灾）；chain 里分别叫 "smtp2" / "smtp3" */
  smtps?: Array<{ host?: string; port?: number; secure?: boolean; user?: string; pass?: string; from?: string }>;
}

let fileConfig: MailConfig | null | undefined;

/**
 * 可选的配置文件 `.data/mail.json`（不进仓库、rsync --delete 也不会删 .data）。
 * 这样换 SMTP 凭据不用重新构建，运维改一个 JSON 再 `pm2 restart` 就行。
 *   { "provider": "smtp", "host": "smtpdm.aliyun.com", "port": 465,
 *     "user": "noreply@example.com", "pass": "***", "from": "One Football <noreply@example.com>" }
 */
function loadFileConfig(): MailConfig | null {
  if (fileConfig !== undefined) return fileConfig;
  try {
    const raw = readFileSync(path.resolve(".data/mail.json"), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    fileConfig = parsed !== null && typeof parsed === "object" ? (parsed as MailConfig) : null;
  } catch {
    fileConfig = null;
  }
  return fileConfig;
}

function cfg(key: "host" | "user" | "pass" | "from"): string {
  const envKey = { host: "SMTP_HOST", user: "SMTP_USER", pass: "SMTP_PASS", from: "MAIL_FROM" }[key];
  const file = loadFileConfig();
  const fromFile = file?.[key];
  if (typeof fromFile === "string" && fromFile.trim()) return fromFile.trim();
  return (process.env[envKey] ?? "").trim();
}

function smtpTransport(creds: SmtpCreds): Transporter {
  const { host, port, secure, user, pass } = creds;
  const key = `${host}:${port}:${secure}:${user}`;
  if (cached && cached.key === key) return cached.transport;
  const transport = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    // 服务器在境外/云上，连接超时给短一点，避免页面卡住
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12000,
  });
  cached = { key, transport };
  return transport;
}

/* ------------------------------ 阿里云邮件推送（API） ------------------------------
 * 为什么不用 SMTP：DirectMail 的 SMTP 密码只能在控制台「发信地址 → 设置 SMTP 密码」
 * 里点出来，没有对应 API；而 SingleSendMail 用 AccessKey 签名即可发送，适合无人值守。
 * 参数见 https://help.aliyun.com/zh/direct-mail/developer-reference/api-dm-2015-11-23-singlesendmail
 */

/** RFC3986 编码（阿里云 RPC 签名要求；encodeURIComponent 不会转义 !'()*）。 */
function percentEncode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function dmCfg(key: "accessKeyId" | "accessKeySecret" | "accountName" | "fromAlias" | "regionId"): string {
  const file = loadFileConfig();
  const fromFile = file?.[key];
  if (typeof fromFile === "string" && fromFile.trim()) return fromFile.trim();
  const envKey = {
    accessKeyId: "ALIYUN_DM_ACCESS_KEY_ID",
    accessKeySecret: "ALIYUN_DM_ACCESS_KEY_SECRET",
    accountName: "ALIYUN_DM_ACCOUNT",
    fromAlias: "ALIYUN_DM_FROM_ALIAS",
    regionId: "ALIYUN_DM_REGION",
  }[key];
  return (process.env[envKey] ?? "").trim();
}

async function aliyunDmSend(to: string, subject: string, text: string): Promise<MailResult> {
  const accessKeyId = dmCfg("accessKeyId");
  const accessKeySecret = dmCfg("accessKeySecret");
  const accountName = dmCfg("accountName");
  if (!accessKeyId || !accessKeySecret || !accountName) {
    return { ok: false, provider: "aliyun-dm", error: "缺少阿里云 AccessKey / 发信地址配置" };
  }

  const params: Record<string, string> = {
    Action: "SingleSendMail",
    Format: "JSON",
    Version: "2015-11-23",
    AccessKeyId: accessKeyId,
    SignatureMethod: "HMAC-SHA1",
    SignatureVersion: "1.0",
    SignatureNonce: randomUUID(),
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    RegionId: dmCfg("regionId") || "cn-hangzhou",
    AccountName: accountName,
    AddressType: "1",
    ReplyToAddress: "false",
    ToAddress: to,
    Subject: subject,
    TextBody: text,
  };
  const alias = dmCfg("fromAlias");
  if (alias) params.FromAlias = alias;
  const from = cfg("from");
  if (from && from.includes("<") && from.includes(">")) {
    const aliasInFrom = from.slice(0, from.indexOf("<")).trim();
    if (aliasInFrom) params.FromAlias = aliasInFrom;
  }

  const canonical = Object.keys(params)
    .sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(params[key] as string)}`)
    .join("&");
  const stringToSign = ["POST", percentEncode("/"), percentEncode(canonical)].join("&");
  const signature = createHmac("sha1", `${accessKeySecret}&`)
    .update(stringToSign)
    .digest("base64");

  try {
    const response = await fetch("https://dm.aliyuncs.com/", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": "onefootball/1.0 (+mailer)",
      },
      body: `${canonical}&Signature=${percentEncode(signature)}`,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const payload = (await response.json().catch(() => null)) as
      | { RequestId?: string; EnvId?: string; Code?: string; Message?: string }
      | null;
    if (response.ok && payload && !payload.Code) {
      return { ok: true, provider: "aliyun-dm" };
    }
    const message = payload?.Message ?? payload?.Code ?? `HTTP ${response.status}`;
    console.error(`[mail:aliyun-dm] failed to ${to}: ${message}`);
    return { ok: false, provider: "aliyun-dm", error: message };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[mail:aliyun-dm] failed to ${to}: ${message}`);
    return { ok: false, provider: "aliyun-dm", error: message };
  }
}

function normalizeProvider(raw: string): MailProvider | null {
  const value = raw.trim().toLowerCase();
  if (value === "smtp" || value === "smtp2" || value === "smtp3") return value as MailProvider;
  if (value === "off" || value === "console" || value === "aliyun-dm") return value as MailProvider;
  if (value === "aliyun" || value === "directmail" || value === "dm") return "aliyun-dm";
  return null;
}

/** 实际尝试顺序：chain 优先，其次 provider，最后默认 console。 */
export function mailChain(): MailProvider[] {
  const file = loadFileConfig();
  const out: MailProvider[] = [];
  const push = (raw: string | undefined) => {
    const p = raw ? normalizeProvider(raw) : null;
    if (p && !out.includes(p)) out.push(p);
  };
  if (Array.isArray(file?.chain)) for (const item of file.chain) push(typeof item === "string" ? item : "");
  push(file?.provider);
  push(process.env.MAIL_PROVIDER);
  if (out.length === 0) {
    if (cfg("host") && cfg("user") && cfg("pass")) return ["smtp"];
    return ["console"];
  }
  return out;
}

/** 阿里云邮件推送的每日成功计数（北京时间分界，存 meta 表）。 */
function dmDailyKey(): string {
  const beijing = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return `mail:dm:${beijing}`;
}

export function dmDailySent(): number {
  try {
    const raw = getMeta(dmDailyKey());
    const n = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function dmDailyLimit(): number {
  const file = loadFileConfig();
  const raw = file?.dailyLimit ?? (process.env.MAIL_DM_DAILY_LIMIT ? Number(process.env.MAIL_DM_DAILY_LIMIT) : 150);
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 150;
}

const SMTP_CURSOR_KEY = "mail:smtp:cursor";

function readSmtpCursor(): number {
  try {
    const raw = getMeta(SMTP_CURSOR_KEY);
    const n = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function bumpSmtpCursor(): void {
  try {
    setMeta(SMTP_CURSOR_KEY, String(readSmtpCursor() + 1));
  } catch {
    /* 计数失败不影响发信 */
  }
}

function bumpDmDaily(): void {
  try {
    setMeta(dmDailyKey(), String(dmDailySent() + 1));
  } catch {
    /* 计数失败不影响发信 */
  }
}

export interface MailStatus {
  chain: MailProvider[];
  configured: boolean;
  dmDailySent: number;
  dmDailyLimit: number;
}

export function mailStatus(): MailStatus {
  const chain = mailChain();
  return {
    chain,
    configured: chain.some((p) => providerConfigured(p)),
    dmDailySent: dmDailySent(),
    dmDailyLimit: dmDailyLimit(),
  };
}

export function mailProvider(): MailProvider {
  const chain = mailChain();
  return chain[0] ?? "console";
}

interface SmtpCreds {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

/**
 * SMTP 凭据。
 *   slot 1 → `.data/mail.json` 的 `smtp`（兼容顶层 host/user/pass 与 env）
 *   slot 2/3 → `.data/mail.json` 的 `smtps[0]` / `smtps[1]`（多邮箱分流，互不干扰）
 */
function smtpCreds(slot: 1 | 2 | 3 = 1): SmtpCreds {
  const file = loadFileConfig();
  const sub = slot === 1 ? (file?.smtp ?? {}) : (file?.smtps?.[slot - 2] ?? {});
  const pick = (subValue: string | undefined, key: "host" | "user" | "pass" | "from") => {
    if (typeof subValue === "string" && subValue.trim()) return subValue.trim();
    return cfg(key);
  };
  const host = pick(sub.host, "host");
  const port = Number(sub.port ?? file?.port ?? process.env.SMTP_PORT ?? 465) || 465;
  const secure =
    typeof sub.secure === "boolean"
      ? sub.secure
      : typeof file?.secure === "boolean"
        ? file.secure
        : (process.env.SMTP_SECURE ?? (port === 465 ? "1" : "0")) !== "0";
  const user = pick(sub.user, "user");
  const pass = pick(sub.pass, "pass");
  const from = pick(sub.from, "from") || user;
  return { host, port, secure, user, pass, from };
}

function providerConfigured(p: MailProvider): boolean {
  if (p === "off" || p === "console") return false;
  if (p === "aliyun-dm") return Boolean(dmCfg("accessKeyId") && dmCfg("accessKeySecret") && dmCfg("accountName"));
  const slot = (p === "smtp2" ? 2 : p === "smtp3" ? 3 : 1) as 1 | 2 | 3;
  const creds = smtpCreds(slot);
  return Boolean(creds.host && creds.user && creds.pass);
}

export function mailConfigured(): boolean {
  return mailChain().some((p) => providerConfigured(p));
}

async function smtpSend(
  to: string,
  subject: string,
  text: string,
  provider: "smtp" | "smtp2" | "smtp3" = "smtp",
): Promise<MailResult> {
  const slot = (provider === "smtp2" ? 2 : provider === "smtp3" ? 3 : 1) as 1 | 2 | 3;
  const creds = smtpCreds(slot);
  if (!creds.host || !creds.user || !creds.pass) {
    return { ok: false, provider, error: `SMTP 凭据不完整（${provider}）` };
  }
  try {
    await smtpTransport(creds).sendMail({ from: creds.from || creds.user, to, subject, text });
    return { ok: true, provider };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[mail:${provider}] failed to ${to} via ${creds.host}: ${message}`);
    return { ok: false, provider, error: message };
  }
}

/**
 * 发一封纯文本邮件；按 `chain` 依次尝试，任一成功即返回。
 * 阿里云通道到达每日上限（默认 150）后自动跳到下一个通道，避免把免费额度耗光。
 */
export async function sendMail(to: string, subject: string, text: string): Promise<MailResult> {
  const chain = mailChain();
  if (chain[0] === "off") return { ok: false, provider: "off", error: "mail disabled" };

  // 多个 SMTP 邮箱时轮流用（分流 + 每个账号都保持可用）；只有一个就等价于不轮换。
  const isSmtp = (p: MailProvider) => p === "smtp" || p === "smtp2" || p === "smtp3";
  const smtpIdx: number[] = [];
  chain.forEach((p, i) => {
    if (isSmtp(p) && providerConfigured(p)) smtpIdx.push(i);
  });
  let ordered: MailProvider[] = chain;
  if (smtpIdx.length > 1) {
    const list = smtpIdx.map((i) => chain[i]);
    const cur = readSmtpCursor() % list.length;
    const rotated = [...list.slice(cur), ...list.slice(0, cur)];
    ordered = [...chain];
    smtpIdx.forEach((chainIndex, k) => {
      ordered[chainIndex] = rotated[k];
    });
  }
  let lastError: MailResult = { ok: false, provider: chain[0] ?? "console", error: "no provider" };

  for (const p of ordered) {
    if (p === "off") continue;
    if (p === "console") {
      // 自用/本地：验证码只落在服务器日志里（pm2 logs onefootball | grep 验证码）
      console.log(`[mail:console] to=${to} subject=${subject}\n${text}`);
      return { ok: true, provider: p };
    }
    if (!providerConfigured(p)) {
      // 通道没配凭据就跳过（例如已把 smtp 放进 chain，但还没填授权码）
      lastError = { ok: false, provider: p, error: "provider not configured" };
      continue;
    }
    if (p === "aliyun-dm") {
      const sent = dmDailySent();
      const limit = dmDailyLimit();
      if (sent >= limit) {
        console.warn(`[mail:aliyun-dm] 今日已发 ${sent}/${limit}，跳过并降级到下一个通道`);
        lastError = { ok: false, provider: p, error: `daily limit ${limit} reached` };
        continue;
      }
      const result = await aliyunDmSend(to, subject, text);
      if (result.ok) {
        bumpDmDaily();
        return result;
      }
      lastError = result;
      continue;
    }
    if (p === "smtp" || p === "smtp2" || p === "smtp3") {
      const result = await smtpSend(to, subject, text, p);
      if (result.ok) {
        bumpSmtpCursor();
        return result;
      }
      lastError = result;
      continue;
    }
  }

  console.error(`[mail] all providers failed for ${to}: ${lastError.error ?? "unknown"}`);
  return lastError;
}

/** 登录验证码邮件正文（纯文本，避免被当成营销邮件）。 */
export function codeMailText(code: string, minutes: number): string {
  return [
    "【看台】登录验证码",
    "",
    `你的验证码是：${code}`,
    `有效期 ${minutes} 分钟，仅可使用一次。`,
    "",
    "如果不是你本人操作，请忽略这封邮件。",
  ].join("\n");
}
