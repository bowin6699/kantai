"use client";

/**
 * 设置页里的「账号」区块：显示登录状态、邮箱、退出登录。
 * 登录入口在顶栏（AuthMenu），这里不重复做一套表单。
 */

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface PublicUser {
  id: number;
  email: string;
  nickname: string | null;
}

export function AccountSection() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = (await res.json()) as { user: PublicUser | null };
      setUser(data.user);
      if (data.user) localStorage.setItem("of:auth", "1");
      else localStorage.removeItem("of:auth");
    } catch {
      /* 忽略 */
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await Promise.resolve();
      await load();
    })();
  }, [load]);

  const logout = async () => {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      localStorage.removeItem("of:auth");
      setUser(null);
    } catch {
      /* 忽略 */
    } finally {
      setBusy(false);
    }
  };

  if (!ready) {
    return (
      <div role="status" aria-busy="true" className="flex items-center gap-2 px-5 py-3 fs-14 text-ink-3">
        <Loader2 size={14} aria-hidden className="motion-safe:animate-spin" />
        读取账号状态…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="space-y-2 px-5 py-3 fs-14 text-ink-3">
        <p>当前未登录。点右上角「登录」，用邮箱验证码登录后即可把关注的球队/联赛同步到云端。</p>
        <p className="fs-14 text-ink-4">
          不需要密码：验证码 6 位、10 分钟有效、一次性。
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
      <div className="min-w-0 fs-14">
        <p className="truncate font-semibold text-ink">{user.nickname ?? user.email}</p>
        <p className="fs-14 text-ink-4">
          {user.nickname ? user.email : "已登录"} · 关注已同步到云端
        </p>
      </div>
      {/* size="sm" 视觉 32px，按钮基础件已用 fm-hit-y 把纵向命中区扩到 44 */}
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={() => void logout()}
      >
        {busy ? (
          <>
            <Loader2 size={14} aria-hidden className="motion-safe:animate-spin" />
            <span className="sr-only">正在退出</span>
          </>
        ) : (
          "退出登录"
        )}
      </Button>
    </div>
  );
}
