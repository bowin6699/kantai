"use client";

import { useCallback, useEffect, useState } from "react";

export type FavKind = "team" | "league";
export interface Fav {
  kind: FavKind;
  id: number;
  name: string;
}

const KEY = "of-favourites";
const EVT = "of-favourites-change";

function read(): Fav[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? (JSON.parse(raw) as Fav[]) : [];
    return Array.isArray(arr) ? arr.filter((f) => f && f.id) : [];
  } catch {
    return [];
  }
}

function write(list: Fav[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(EVT));
  pushRemote(list);
}

/**
 * 已登录时把关注列表同步到云端（未登录直接跳过，不报错）。
 * 用 fire-and-forget + keepalive，保证「点完星标立刻切页面」也不会丢请求。
 */
function pushRemote(list: Fav[]) {
  if (typeof window === "undefined") return;
  if (localStorage.getItem("of:auth") !== "1") return;
  void fetch("/api/favourites", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: list }),
    keepalive: true,
  }).catch(() => {
    /* 云端同步失败不影响本地关注 */
  });
}

/**
 * 登录后合并「本地 + 云端」关注：按 kind:id 去重，写回 localStorage 并返回合并结果。
 * 云端没有的本地项也算数（换设备前加的队不会丢）。
 */
export function mergeFavourites(remote: Fav[]): Fav[] {
  const map = new Map<string, Fav>();
  for (const item of [...read(), ...remote]) {
    if (!item || !item.id) continue;
    if (item.kind !== "team" && item.kind !== "league") continue;
    map.set(`${item.kind}:${item.id}`, item);
  }
  const merged = [...map.values()];
  write(merged);
  return merged;
}

export function useFavourites() {
  const [list, setList] = useState<Fav[]>([]);

  useEffect(() => {
    // 延后一帧再 setState：react-hooks/set-state-in-effect 不允许在 effect 体里同步 setState。
    void (async () => {
      await Promise.resolve();
      setList(read());
    })();
    const sync = () => setList(read());
    window.addEventListener(EVT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const isFav = useCallback(
    (kind: FavKind, id: number) => list.some((f) => f.kind === kind && f.id === id),
    [list],
  );

  const toggle = useCallback((fav: Fav) => {
    const cur = read();
    const exists = cur.some((f) => f.kind === fav.kind && f.id === fav.id);
    write(exists ? cur.filter((f) => !(f.kind === fav.kind && f.id === fav.id)) : [...cur, fav]);
  }, []);

  const remove = useCallback((kind: FavKind, id: number) => {
    write(read().filter((f) => !(f.kind === kind && f.id === id)));
  }, []);

  return { list, isFav, toggle, remove };
}
