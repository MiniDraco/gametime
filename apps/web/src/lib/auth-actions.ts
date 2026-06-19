/**
 * Server actions for the login + register forms.
 *
 * NextAuth v5's recommended pattern is to call `signIn()` from a server action
 * rather than rely on the legacy form-post-to-callback path. This wrapper
 * additionally surfaces the failure reason so the form can render an error.
 */
"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { signIn, signOut } from "./auth";
import { AuthError } from "next-auth";
import { rateLimit, auditRateLimit } from "./rate-limit";

export async function signInAction(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/lobby");

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "0.0.0.0";
  const ok = await rateLimit({ key: `login:${email}:${ip}`, capacity: 5, refillPerSec: 1 / 30 });
  if (!ok) {
    await auditRateLimit({ key: `login:${email}`, ip, endpoint: "/api/auth/signin" });
    redirect(`/login?error=too+many+attempts&next=${encodeURIComponent(next)}`);
  }

  try {
    const totp = String(formData.get("totp") ?? "");
    await signIn("credentials", { email, password, totp, redirect: false });
  } catch (e) {
    if (e instanceof AuthError) {
      // NextAuth v5 puts our subclass `code` on the `code` field
      // (or wraps and re-exposes via `cause`). Prefer code, fall back to type.
      const code = (e as AuthError & { code?: string }).code ?? e.type;
      redirect(`/login?error=${encodeURIComponent(code)}&next=${encodeURIComponent(next)}`);
    }
    throw e;
  }
  redirect(next);
}

export async function signOutAction(): Promise<void> {
  await signOut({ redirect: false });
  redirect("/");
}

export async function registerAction(formData: FormData): Promise<void> {
  // Re-uses the /api/auth/register validation by calling the route via fetch
  // would be wasteful; instead we duplicate the post here. Single source of
  // truth lives in the route — keep this thin.
  const res = await fetch(
    `${process.env.APP_URL ?? "http://localhost:3000"}/api/auth/register`,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(formData as unknown as Record<string, string>),
    },
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    redirect(`/register?error=${encodeURIComponent(body.error ?? "register_failed")}`);
  }
  redirect("/login?registered=1");
}
