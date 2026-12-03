/**
 * 邮箱验证码登录 + 关注云同步的存储层（server-only）。
 *
 * 设计取舍（自用站，够用且不引入外部服务）：
 *  - 用户身份只有邮箱，没有密码；验证码 6 位、10 分钟有效、一次性。
 *  - 验证码只存 sha256(secret:email:code)，库里看不到明文；secret 存在 meta 表，
 *    所以备份数据库也不会泄漏「能直接算出验证码」的盐。
 *  - 会话 token 32 字节随机，库里只存 sha256；Cookie HttpOnly + SameSite=Lax，
 *    https 下自动加 Secure。
 *  - 频率限制用事件表做滑动窗口：同邮箱 60 秒 1 次 / 1 小时 5 次 / 1 天 10 次，
 *    同 IP 1 小时 10 次。超过直接返回 retryAfter，不发信、不落码。
 *
 * 表都是惰性创建的（和 lib/coachDb.ts / lib/careerDb.ts 的风格一致），
 * 这样本地跑测试不会因为迁移而报错。
 */

import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { getDb, getMeta, setMeta, transaction } from "./db";

export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = "of_session";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_EMAIL_LEN = 160;

let ensured = false;

function ensureAuth(): void {
  if (ensured) return;
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      last_login_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS email_codes (
      email TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      user_agent TEXT
    );
    CREATE TABLE IF NOT EXISTS auth_events (
      kind TEXT NOT NULL,
      key TEXT NOT NULL,
      ts INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS favourites (
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      ref_id INTEGER NOT NULL,
      name TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, kind, ref_id)
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_auth_events ON auth_events(kind, key, ts);
    CREATE INDEX IF NOT EXISTS idx_favourites_user ON favourites(user_id);
  `);
  ensured = true;
}

function hash(salt: string, ...parts: (string | number)[]): string {
  return createHash("sha256").update([salt, ...parts].join(":"), "utf8").digest("hex");
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** 用于给验证码加盐的站点密钥；首次使用时生成并持久化到 meta 表。 */
function siteSecret(): string {
  ensureAuth();
  const cached = globalStore.__ofAuthSecret;
  if (cached) return cached;
  let secret = getMeta("auth:secret");
  if (!secret) {
    secret = randomBytes(24).toString("hex");
    setMeta("auth:secret", secret);
  }
  globalStore.__ofAuthSecret = secret;
  return secret;
}

const globalStore = globalThis as unknown as { __ofAuthSecret?: string };

export function isValidEmail(email: string): boolean {
  return email.length <= MAX_EMAIL_LEN && EMAIL_RE.test(email);
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) return email;
  const head = name.slice(0, 2);
  return `${head}${name.length > 2 ? "***" : "*"}@${domain}`;
}

/* ---------------------------------------------------------------- *
 * 频率限制
 * ---------------------------------------------------------------- */

export type LimitHit = { retryAfterSeconds: number; reason: string };

function countSince(kind: string, key: string, since: number): number {
  const row = getDb()
    .prepare("SELECT COUNT(*) AS c FROM auth_events WHERE kind = ? AND key = ? AND ts >= ?")
    .get(kind, key, since) as { c: number | bigint } | undefined;
  return row ? Number(row.c) : 0;
}

function recordEvent(kind: string, key: string, at = Date.now()): void {
  getDb().prepare("INSERT INTO auth_events (kind, key, ts) VALUES (?, ?, ?)").run(kind, key, at);
}

/** 请求验证码前调用；返回 null 表示放行。 */
export function checkCodeRequestLimits(email: string, ip: string): LimitHit | null {
  ensureAuth();
  const now = Date.now();
  const lastReq = getDb()
    .prepare("SELECT MAX(ts) AS t FROM auth_events WHERE kind = 'code' AND key = ?")
    .get(email) as { t: number | bigint | null } | undefined;
  const last = lastReq?.t == null ? null : Number(lastReq.t);
  if (last != null && now - last < 60_000) {
    return { retryAfterSeconds: Math.ceil((60_000 - (now - last)) / 1000), reason: "too_soon" };
  }
  if (countSince("code", email, now - 60 * 60 * 1000) >= 5) {
    return { retryAfterSeconds: 3600, reason: "hourly_limit" };
  }
  if (countSince("code", email, now - 24 * 60 * 60 * 1000) >= 10) {
    return { retryAfterSeconds: 86400, reason: "daily_limit" };
  }
  if (ip && countSince("code_ip", ip, now - 60 * 60 * 1000) >= 10) {
    return { retryAfterSeconds: 3600, reason: "ip_limit" };
  }
  return null;
}

/* ---------------------------------------------------------------- *
 * 验证码
 * ---------------------------------------------------------------- */

export interface IssuedCode {
  code: string;
  expiresAt: number;
}

/** 生成并落库一条验证码（调用方负责先过频率限制 + 发信）。 */
export function issueCode(email: string, ip: string): IssuedCode {
  ensureAuth();
  const now = Date.now();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expiresAt = now + CODE_TTL_MS;
  const codeHash = hash(siteSecret(), email, code);
  transaction(() => {
    getDb()
      .prepare(
        `INSERT INTO email_codes (email, code_hash, expires_at, attempts, created_at)
         VALUES (?, ?, ?, 0, ?)
         ON CONFLICT(email) DO UPDATE SET
           code_hash = excluded.code_hash,
           expires_at = excluded.expires_at,
           attempts = 0,
           created_at = excluded.created_at`,
      )
      .run(email, codeHash, expiresAt, now);
    recordEvent("code", email, now);
    if (ip) recordEvent("code_ip", ip, now);
    pruneAuthEvents(now);
  });
  return { code, expiresAt };
}

function pruneAuthEvents(now: number): void {
  try {
    getDb()
      .prepare("DELETE FROM auth_events WHERE ts < ?")
      .run(now - 2 * 24 * 60 * 60 * 1000);
  } catch {
    /* 清理失败不影响主流程 */
  }
}

export type VerifyFailure =
  | "invalid_format"
  | "not_found"
  | "expired"
  | "too_many_attempts"
  | "mismatch";

export interface VerifyOk {
  ok: true;
  token: string;
  user: PublicUser;
}

export type VerifyResult = VerifyOk | { ok: false; error: VerifyFailure };

export interface PublicUser {
  id: number;
  email: string;
  nickname: string | null;
  createdAt: number;
}

/** 校验验证码；成功时创建会话并返回明文 token（库里只存 hash）。 */
export function verifyCode(
  email: string,
  code: string,
  userAgent: string | null,
  ip: string,
): VerifyResult {
  ensureAuth();
  if (!/^\d{6}$/.test(code)) return { ok: false, error: "invalid_format" };
  const now = Date.now();
  const row = getDb()
    .prepare("SELECT code_hash, expires_at, attempts FROM email_codes WHERE email = ?")
    .get(email) as
    | { code_hash: string; expires_at: number | bigint; attempts: number | bigint }
    | undefined;
  if (!row) return { ok: false, error: "not_found" };
  const expiresAt = Number(row.expires_at);
  const attempts = Number(row.attempts);
  if (expiresAt < now) {
    getDb().prepare("DELETE FROM email_codes WHERE email = ?").run(email);
    return { ok: false, error: "expired" };
  }
  if (attempts >= CODE_MAX_ATTEMPTS) {
    getDb().prepare("DELETE FROM email_codes WHERE email = ?").run(email);
    return { ok: false, error: "too_many_attempts" };
  }
  const expected = Buffer.from(row.code_hash, "hex");
  const actual = Buffer.from(hash(siteSecret(), email, code), "hex");
  const same = expected.length === actual.length && timingSafeEqual(expected, actual);
  if (!same) {
    getDb().prepare("UPDATE email_codes SET attempts = attempts + 1 WHERE email = ?").run(email);
    recordEvent("verify_fail", email, now);
    if (ip) recordEvent("verify_fail_ip", ip, now);
    return { ok: false, error: "mismatch" };
  }

  // 验证码一次性：先删掉，再建用户/会话
  const token = randomBytes(32).toString("base64url");
  const tokenHash = sha256(token);
  const expiresAtSession = now + SESSION_TTL_MS;
  const user = transaction(() => {
    getDb().prepare("DELETE FROM email_codes WHERE email = ?").run(email);
    const existing = getDb()
      .prepare("SELECT id, email, created_at FROM users WHERE email = ?")
      .get(email) as { id: number | bigint; email: string; created_at: number | bigint } | undefined;
    let id: number;
    if (existing) {
      id = Number(existing.id);
      getDb().prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(now, id);
    } else {
      const result = getDb()
        .prepare("INSERT INTO users (email, created_at, last_login_at) VALUES (?, ?, ?)")
        .run(email, now, now);
      id = Number(result.lastInsertRowid);
    }
    getDb()
      .prepare(
        "INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)",
      )
      .run(tokenHash, id, now, expiresAtSession, userAgent ?? null);
    // 顺手清掉过期会话
    getDb().prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
    return { id, email, createdAt: now };
  });

  return {
    ok: true,
    token,
    user: { id: user.id, email: user.email, nickname: null, createdAt: user.createdAt },
  };
}

/* ---------------------------------------------------------------- *
 * 会话
 * ---------------------------------------------------------------- */

export function hashSessionToken(token: string): string {
  return sha256(token);
}

export interface SessionUser extends PublicUser {
  sessionExpiresAt: number;
}

/** 用明文 token 找用户；过期/不存在返回 null。 */
export function userBySessionToken(token: string | null | undefined): SessionUser | null {
  if (!token || token.length < 20) return null;
  ensureAuth();
  const tokenHash = sha256(token);
  const row = getDb()
    .prepare(
      `SELECT s.expires_at AS session_expires_at, u.id, u.email, u.created_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as
    | { session_expires_at: number | bigint; id: number | bigint; email: string; created_at: number | bigint }
    | undefined;
  if (!row) return null;
  const expiresAt = Number(row.session_expires_at);
  if (expiresAt < Date.now()) {
    getDb().prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return null;
  }
  return {
    id: Number(row.id),
    email: row.email,
    nickname: null,
    createdAt: Number(row.created_at),
    sessionExpiresAt: expiresAt,
  };
}

export function deleteSession(token: string | null | undefined): void {
  if (!token) return;
  ensureAuth();
  getDb().prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
}

/* ---------------------------------------------------------------- *
 * 关注（球队 / 联赛）云同步
 * ---------------------------------------------------------------- */

export type FavKind = "team" | "league";

export interface FavRow {
  kind: FavKind;
  id: number;
  name: string | null;
}

export function listFavourites(userId: number): FavRow[] {
  ensureAuth();
  const rows = getDb()
    .prepare("SELECT kind, ref_id, name FROM favourites WHERE user_id = ? ORDER BY created_at ASC")
    .all(userId) as { kind: string; ref_id: number | bigint; name: string | null }[];
  return rows
    .filter((r) => r.kind === "team" || r.kind === "league")
    .map((r) => ({ kind: r.kind as FavKind, id: Number(r.ref_id), name: r.name }));
}

/** 用给定列表覆盖云端关注（登录合并时用并集，避免丢数据）。 */
export function replaceFavourites(userId: number, items: FavRow[]): FavRow[] {
  ensureAuth();
  const now = Date.now();
  transaction(() => {
    getDb().prepare("DELETE FROM favourites WHERE user_id = ?").run(userId);
    const stmt = getDb().prepare(
      "INSERT OR REPLACE INTO favourites (user_id, kind, ref_id, name, created_at) VALUES (?, ?, ?, ?, ?)",
    );
    for (const item of items.slice(0, 500)) {
      if (item.kind !== "team" && item.kind !== "league") continue;
      if (!Number.isFinite(item.id)) continue;
      stmt.run(userId, item.kind, Math.trunc(item.id), item.name ?? null, now);
    }
  });
  return listFavourites(userId);
}

export function addFavourite(userId: number, kind: FavKind, id: number, name: string | null): void {
  ensureAuth();
  getDb()
    .prepare("INSERT OR REPLACE INTO favourites (user_id, kind, ref_id, name, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(userId, kind, Math.trunc(id), name, Date.now());
}

export function removeFavourite(userId: number, kind: FavKind, id: number): void {
  ensureAuth();
  getDb()
    .prepare("DELETE FROM favourites WHERE user_id = ? AND kind = ? AND ref_id = ?")
    .run(userId, kind, Math.trunc(id));
}

/** 只暴露给运维/调试：当前用户数与会话数。 */
export function authStats(): { users: number; sessions: number } {
  ensureAuth();
  const u = getDb().prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number | bigint };
  const s = getDb().prepare("SELECT COUNT(*) AS c FROM sessions WHERE expires_at > ?").get(Date.now()) as {
    c: number | bigint;
  };
  return { users: Number(u.c), sessions: Number(s.c) };
}

/* ---------------------------------------------------------------- *
 * Cookie 辅助（路由层用；不依赖 next/headers，方便单测）
 * ---------------------------------------------------------------- */

export function tokenFromCookieHeader(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) {
      const value = rest.join("=").trim();
      return value || null;
    }
  }
  return null;
}

export function sessionCookie(token: string, secure: boolean): string {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const attrs = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function clearSessionCookie(secure: boolean): string {
  const attrs = [`${SESSION_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function clientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return headers.get("x-real-ip")?.trim() ?? "";
}

export function isSecureRequest(headers: Headers): boolean {
  return (headers.get("x-forwarded-proto") ?? "").split(",")[0].trim() === "https";
}
