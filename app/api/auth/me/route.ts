import {
  clearSessionCookie,
  isSecureRequest,
  listFavourites,
  tokenFromCookieHeader,
  userBySessionToken,
} from "@/lib/auth";

/**
 * 当前登录状态 + 云端关注。
 *
 * GET /api/auth/me
 *   - 200 { user: {...} | null, favourites: [{kind,id,name}] }
 * 客户端（TopNav 的账号菜单、/favourites 页）用它判断是否已登录。
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const token = tokenFromCookieHeader(req.headers.get("cookie"));
  const user = userBySessionToken(token);
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (!user) {
    // token 过期/无效时顺手清掉 cookie，避免每次请求都带着废 token
    if (token) headers.append("Set-Cookie", clearSessionCookie(isSecureRequest(req.headers)));
    return Response.json({ user: null, favourites: [] }, { headers });
  }
  return Response.json(
    {
      user: { id: user.id, email: user.email, nickname: user.nickname, createdAt: user.createdAt },
      favourites: listFavourites(user.id),
    },
    { headers },
  );
}
