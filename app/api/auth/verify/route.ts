import {
  clientIp,
  isSecureRequest,
  isValidEmail,
  listFavourites,
  normalizeEmail,
  sessionCookie,
  verifyCode,
} from "@/lib/auth";

/**
 * 校验验证码并登录。
 *
 * POST /api/auth/verify  { "email": "a@b.com", "code": "123456" }
 *   - 200 { ok, user, favourites } + Set-Cookie: of_session
 *   - 400 { error: "invalid_format" | "not_found" | "expired" | "too_many_attempts" | "mismatch" }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ERROR_STATUS: Record<string, number> = {
  invalid_format: 400,
  not_found: 400,
  expired: 410,
  too_many_attempts: 429,
  mismatch: 400,
};

const ERROR_MESSAGE: Record<string, string> = {
  invalid_format: "请输入 6 位数字验证码",
  not_found: "验证码已失效，请重新获取",
  expired: "验证码已过期，请重新获取",
  too_many_attempts: "尝试次数过多，请重新获取验证码",
  mismatch: "验证码不正确",
};

export async function POST(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const record = body !== null && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const email = normalizeEmail(typeof record.email === "string" ? record.email : "");
  const code = typeof record.code === "string" ? record.code.trim() : "";
  if (!isValidEmail(email)) {
    return Response.json({ error: "invalid_email", message: "邮箱格式不正确" }, { status: 400 });
  }

  const result = verifyCode(email, code, req.headers.get("user-agent"), clientIp(req.headers));
  if (!result.ok) {
    return Response.json(
      { error: result.error, message: ERROR_MESSAGE[result.error] ?? "登录失败" },
      { status: ERROR_STATUS[result.error] ?? 400 },
    );
  }

  const favourites = listFavourites(result.user.id);
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  headers.append("Set-Cookie", sessionCookie(result.token, isSecureRequest(req.headers)));
  return new Response(JSON.stringify({ ok: true, user: result.user, favourites }), {
    status: 200,
    headers,
  });
}

/** GET /api/auth/verify —— 不提供，避免误用（保持同一路由的 405 语义）。 */
export async function GET(): Promise<Response> {
  return Response.json({ error: "method_not_allowed" }, { status: 405 });
}
