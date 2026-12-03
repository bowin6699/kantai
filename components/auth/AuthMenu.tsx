"use client";

/**
 * 顶栏账号入口：未登录显示「登录」，已登录显示头像首字母 + 菜单。
 *
 * 登录流程（邮箱验证码，无密码）：
 *   1) 输入邮箱 → POST /api/auth/code
 *   2) 输入 6 位验证码 → POST /api/auth/verify（成功会 Set-Cookie: of_session）
 *   3) 本地关注与云端关注取并集后回写（登录前加过的队不丢）
 *
 * 自用阶段如果服务器还没配 SMTP，验证码会打进服务器日志；本机调试时接口会
 * 直接返回 devCode 并自动填进输入框，省得去翻日志。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2, LogOut, Mail, Star, UserRound } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { mergeFavourites, type Fav } from "@/lib/favourites";

interface PublicUser {
  id: number;
  email: string;
  nickname: string | null;
}

type Step = "email" | "code";

const AUTH_KEY = "of:auth";

export function AuthMenu() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  // 首屏读取当前会话（Cookie 存在就自动登录）
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        const data = (await res.json()) as { user: PublicUser | null; favourites?: Fav[] };
        if (cancelled) return;
        setUser(data.user);
        if (data.user) {
          localStorage.setItem(AUTH_KEY, "1");
          if (Array.isArray(data.favourites)) mergeFavourites(data.favourites);
        } else {
          localStorage.removeItem(AUTH_KEY);
        }
      } catch {
        /* 网络抖动时按未登录处理 */
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (step === "code") codeRef.current?.focus();
  }, [step]);

  const reset = useCallback(() => {
    setStep("email");
    setCode("");
    setError(null);
    setHint(null);
  }, []);

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    setHint(null);
    try {
      const res = await fetch("/api/auth/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        retryAfter?: number;
        devCode?: string;
        provider?: string;
      };
      if (!res.ok || !data.ok) {
        if (res.status === 429) {
          setError(`请求太频繁，请 ${data.retryAfter ?? 60} 秒后再试`);
        } else if (data.error === "invalid_email") {
          setError("邮箱格式不正确");
        } else if (data.error === "mail_failed") {
          setError("邮件发送失败，请稍后重试（或联系我们）");
        } else {
          setError("发送失败，请稍后再试");
        }
        return;
      }
      setStep("code");
      if (data.devCode) {
        setCode(data.devCode);
        setHint("本机调试：验证码已自动填入");
      } else if (data.provider === "console") {
        setHint("验证码已生成（服务器尚未配置发信服务，验证码在服务器日志里）");
      } else {
        setHint("验证码已发送，请查收邮件（10 分钟内有效）");
      }
    } catch {
      setError("网络异常，请稍后再试");
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), code: code.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        user?: PublicUser;
        favourites?: Fav[];
        message?: string;
      };
      if (!res.ok || !data.ok || !data.user) {
        setError(data.message ?? "验证码不正确");
        return;
      }
      setUser(data.user);
      localStorage.setItem(AUTH_KEY, "1");
      // 登录成功：本地关注与云端并集，避免「登录后原来的关注消失」
      const merged = mergeFavourites(data.favourites ?? []);
      void fetch("/api/favourites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: merged }),
      }).catch(() => {});
      setOpen(false);
      reset();
    } catch {
      setError("网络异常，请稍后再试");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    localStorage.removeItem(AUTH_KEY);
    setUser(null);
  };

  if (!ready) {
    // 占位骨架与登录/头像按钮同宽，避免会话请求返回时挤压导航（1280–1440 常见）
    return <div aria-hidden className="h-[34px] w-[44px] shrink-0 sm:w-[70px]" />;
  }

  if (!user) {
    return (
      <>
        <button
          onClick={() => {
            reset();
            setOpen(true);
          }}
          aria-label="登录"
          title="登录 / 注册"
          className="flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 fs-14 font-semibold transition-colors hover:bg-[var(--fm-hover)] min-w-[44px] sm:min-w-[68px]"
          style={{ color: "var(--fm-ink-2)" }}
        >
          <UserRound size={16} strokeWidth={2} />
          <span className="hidden sm:inline">登录</span>
        </button>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="sm:max-w-[380px]">
            <DialogTitle className="flex items-center gap-2 fs-16 font-semibold">
              <Mail size={17} strokeWidth={2.1} />
              邮箱验证码登录
            </DialogTitle>
            <DialogDescription className="fs-14 leading-relaxed">
              不用注册密码：输入邮箱 → 收 6 位验证码 → 登录。登录后关注的球队和联赛会同步到云端。
            </DialogDescription>

            {step === "email" ? (
              <form
                className="mt-1 space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!busy) void sendCode();
                }}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="auth-email" className="fs-14">
                    邮箱
                  </Label>
                  <Input
                    id="auth-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-9"
                  />
                </div>
                {error && <p className="fs-14" style={{ color: "var(--fm-red-text)" }}>{error}</p>}
                <Button type="submit" disabled={busy || !email.trim()} className="h-9 w-full">
                  {busy ? <Loader2 size={16} className="animate-spin" /> : "发送验证码"}
                </Button>
              </form>
            ) : (
              <form
                className="mt-1 space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!busy) void verify();
                }}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="auth-code" className="fs-14">
                    验证码（已发至 {email.trim()}）
                  </Label>
                  <Input
                    id="auth-code"
                    ref={codeRef}
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="6 位数字"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    className="h-9 text-center fs-20 tracking-[0.4em]"
                  />
                </div>
                {hint && <p className="fs-14" style={{ color: "var(--fm-ink-3)" }}>{hint}</p>}
                {error && <p className="fs-14" style={{ color: "var(--fm-red-text)" }}>{error}</p>}
                <Button type="submit" disabled={busy || code.length !== 6} className="h-9 w-full">
                  {busy ? <Loader2 size={16} className="animate-spin" /> : "登录"}
                </Button>
                <button
                  type="button"
                  onClick={() => void sendCode()}
                  disabled={busy}
                  className="w-full text-center fs-14 underline-offset-2 hover:underline disabled:opacity-50"
                  style={{ color: "var(--fm-ink-3)" }}
                >
                  没收到？重新发送
                </button>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </>
    );
  }

  const initial = (user.email[0] ?? "U").toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full fs-14 font-semibold text-[var(--fm-on-ink)] transition-opacity hover:opacity-85"
          style={{ background: "var(--color-brand)" }}
          title={user.email}
        >
          {initial}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[200px]">
        <DropdownMenuLabel className="truncate fs-14" style={{ color: "var(--fm-ink-3)" }}>
          {user.email}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/favourites" className="cursor-pointer">
            <Star size={14} strokeWidth={2} />
            我的关注
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings" className="cursor-pointer">
            <Check size={14} strokeWidth={2} />
            账号与设置
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => void logout()}
          className="cursor-pointer"
          style={{ color: "var(--fm-red-text)" }}
        >
          <LogOut size={14} strokeWidth={2} />
          退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
