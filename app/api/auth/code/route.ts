import {
  CODE_TTL_MS,
  checkCodeRequestLimits,
  clientIp,
  isValidEmail,
  issueCode,
  normalizeEmail,
} from "@/lib/auth";
import { codeMailText, mailChain, mailStatus, sendMail } from "@/lib/mail";

/**
 * 请求登录验证码。
 *
 * POST /api/auth/code  { "email": "a@b.com" }
 *   - 200 { ok, provider, expiresIn, devCode? }
 *   - 400 invalid_email
 *   - 429 { error: "too_soon" | "hourly_limit" | "daily_limit" | "ip_limit", retryAfter }
 *
 * devCode 只在「请求来自本机」时返回，方便在服务器上自测整条链路；
 * 线上真实用户拿不到（他们从邮件里看）。
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function tooMany(error: string, retryAfter: number): Response {
  return Response.json(
    { error, retryAfter },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );
}

export async function POST(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const emailRaw =
    body !== null && typeof body === "object" && typeof (body as { email?: unknown }).email === "string"
      ? (body as { email: string }).email
      : "";
  const email = normalizeEmail(emailRaw);
  if (!isValidEmail(email)) {
    return Response.json({ error: "invalid_email" }, { status: 400 });
  }

  const ip = clientIp(req.headers);
  const limited = checkCodeRequestLimits(email, ip);
  if (limited) return tooMany(limited.reason, limited.retryAfterSeconds);

  const { code, expiresAt } = issueCode(email, ip);
  const minutes = Math.round(CODE_TTL_MS / 60000);
  const mail = await sendMail(email, "看台 登录验证码", codeMailText(code, minutes));

  const host = (req.headers.get("host") ?? "").split(":")[0];
  const devCode = host === "127.0.0.1" || host === "localhost" ? code : undefined;

  // console 模式本就「不发信」，不算失败；其他 provider 发信失败必须让用户知道，
  // 否则前端会提示「已发送」而用户永远收不到邮件。
  if (!mail.ok && !mailChain().includes("console")) {
    return Response.json(
      { ok: false, error: "mail_failed", provider: mail.provider, mailError: mail.error },
      { status: 502 },
    );
  }

  return Response.json({
    ok: true,
    provider: mail.provider,
    mailOk: mail.ok,
    mailError: mail.error,
    expiresIn: Math.max(0, Math.round((expiresAt - Date.now()) / 1000)),
    devCode,
    mail: mailStatus(),
  });
}
