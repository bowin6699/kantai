import {
  clearSessionCookie,
  deleteSession,
  isSecureRequest,
  tokenFromCookieHeader,
} from "@/lib/auth";

/**
 * 退出登录：删除会话并清 Cookie。
 * POST /api/auth/logout  →  { ok: true }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  deleteSession(tokenFromCookieHeader(req.headers.get("cookie")));
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  headers.append("Set-Cookie", clearSessionCookie(isSecureRequest(req.headers)));
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}
