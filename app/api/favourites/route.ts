import {
  addFavourite,
  listFavourites,
  replaceFavourites,
  tokenFromCookieHeader,
  userBySessionToken,
  type FavKind,
  type FavRow,
} from "@/lib/auth";

/**
 * 关注（球队 / 联赛）云同步。
 *
 *   GET    /api/favourites               → { items }
 *   POST   /api/favourites  { items:[…] } → 并集覆盖（登录合并本地关注时用）→ { items }
 *   POST   /api/favourites  { add:{kind,id,name} } / { remove:{kind,id} } → { items }
 *   DELETE /api/favourites?kind=team&id=9825 → { items }
 *
 * 未登录一律 401（客户端继续用 localStorage，不报错、不弹窗）。
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function liveUser(req: Request) {
  return userBySessionToken(tokenFromCookieHeader(req.headers.get("cookie")));
}

function unauthorized(): Response {
  return Response.json({ error: "unauthorized", items: [] }, { status: 401 });
}

export async function GET(req: Request): Promise<Response> {
  const user = liveUser(req);
  if (!user) return unauthorized();
  return Response.json({ items: listFavourites(user.id) }, { headers: { "Cache-Control": "no-store" } });
}

function parseKind(value: unknown): FavKind | null {
  return value === "team" || value === "league" ? value : null;
}

export async function POST(req: Request): Promise<Response> {
  const user = liveUser(req);
  if (!user) return unauthorized();
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const record = body !== null && typeof body === "object" ? (body as Record<string, unknown>) : {};

  if (Array.isArray(record.items)) {
    const items: FavRow[] = [];
    for (const raw of record.items) {
      if (raw === null || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const kind = parseKind(item.kind);
      const id = Number(item.id);
      if (!kind || !Number.isFinite(id)) continue;
      items.push({ kind, id: Math.trunc(id), name: typeof item.name === "string" ? item.name : null });
    }
    return Response.json({ items: replaceFavourites(user.id, items) });
  }

  if (record.add && typeof record.add === "object") {
    const item = record.add as Record<string, unknown>;
    const kind = parseKind(item.kind);
    const id = Number(item.id);
    if (!kind || !Number.isFinite(id)) return Response.json({ error: "invalid_item" }, { status: 400 });
    addFavourite(user.id, kind, Math.trunc(id), typeof item.name === "string" ? item.name : null);
    return Response.json({ items: listFavourites(user.id) });
  }

  if (record.remove && typeof record.remove === "object") {
    const item = record.remove as Record<string, unknown>;
    const kind = parseKind(item.kind);
    const id = Number(item.id);
    if (!kind || !Number.isFinite(id)) return Response.json({ error: "invalid_item" }, { status: 400 });
    replaceFavourites(
      user.id,
      listFavourites(user.id).filter((f) => !(f.kind === kind && f.id === Math.trunc(id))),
    );
    return Response.json({ items: listFavourites(user.id) });
  }

  return Response.json({ error: "invalid_body" }, { status: 400 });
}

export async function DELETE(req: Request): Promise<Response> {
  const user = liveUser(req);
  if (!user) return unauthorized();
  const url = new URL(req.url);
  const kind = parseKind(url.searchParams.get("kind"));
  const id = Number(url.searchParams.get("id"));
  if (!kind || !Number.isFinite(id)) return Response.json({ error: "invalid_item" }, { status: 400 });
  replaceFavourites(
    user.id,
    listFavourites(user.id).filter((f) => !(f.kind === kind && f.id === Math.trunc(id))),
  );
  return Response.json({ items: listFavourites(user.id) });
}
