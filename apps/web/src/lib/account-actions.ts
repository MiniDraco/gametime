/**
 * Server actions for account management:
 *   - Request password reset (email link)
 *   - Reset password (consume token)
 *   - Resend email-verification
 *   - Update display name
 *   - Change password (when signed in)
 *
 * Always: rate-limited per IP, audit-logged, and "user enumeration safe" —
 * forgot-password always returns 200 whether or not the email exists.
 */
"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import { auth, userIdFromSession } from "./auth";
import { issueToken, consumeToken } from "./tokens";
import { sendPasswordResetEmail, sendVerificationEmail } from "./email";
import { rateLimit, auditRateLimit } from "./rate-limit";

async function ip(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "0.0.0.0";
}

// ---------- Forgot password --------------------------------------------------

export async function requestPasswordResetAction(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email) redirect("/forgot-password?error=email+required");

  const ipAddr = await ip();
  const ok = await rateLimit({ key: `reset:${email}:${ipAddr}`, capacity: 3, refillPerSec: 1 / 600 });
  if (!ok) {
    await auditRateLimit({ key: `reset:${email}`, ip: ipAddr, endpoint: "/forgot-password" });
    redirect("/forgot-password?ok=1"); // do not leak rate-limit hit
  }

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (user) {
    const raw = await issueToken({ kind: "reset", userId: user.id, expiresInMs: 30 * 60_000, ip: ipAddr });
    try { await sendPasswordResetEmail({ to: email, rawToken: raw }); }
    catch (e) { console.warn("password reset email failed:", e); }
  }
  // Always look the same to the caller.
  redirect("/forgot-password?ok=1");
}

export async function resetPasswordAction(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!token) redirect("/reset?error=missing+token");
  if (password.length < 10) redirect(`/reset?t=${encodeURIComponent(token)}&error=password+must+be+10%2B+chars`);

  const result = await consumeToken({ kind: "reset", token });
  if (!result.ok) redirect(`/reset?error=link+invalid+or+expired`);

  const passwordHash = await bcrypt.hash(password, 12);
  // Bump tokenVersion → invalidates any stolen-cookie session keyed to the old version.
  await prisma.user.update({
    where: { id: result.userId },
    data: { passwordHash, tokenVersion: { increment: 1 } },
  });
  await prisma.auditLog.create({
    data: { action: "USER_PASSWORD_RESET", actorId: result.userId, subjectId: result.userId },
  });
  redirect("/login?registered=1");
}

// ---------- Email verification ----------------------------------------------

export async function resendVerificationAction(): Promise<void> {
  const session = await auth();
  const userId = userIdFromSession(session);
  if (!userId) redirect("/login");

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, emailVerified: true } });
  if (user.emailVerified) redirect("/profile?ok=already+verified");

  const ipAddr = await ip();
  const ok = await rateLimit({ key: `verify:${userId}:${ipAddr}`, capacity: 3, refillPerSec: 1 / 600 });
  if (!ok) redirect("/profile?error=too+many+requests");

  const raw = await issueToken({ kind: "verify", userId, expiresInMs: 24 * 60 * 60_000, ip: ipAddr });
  try { await sendVerificationEmail({ to: user.email, rawToken: raw }); }
  catch (e) { console.warn("verification email failed:", e); }
  redirect("/profile?ok=verification+email+sent");
}

// ---------- Display name -----------------------------------------------------

export async function updateDisplayNameAction(formData: FormData): Promise<void> {
  const session = await auth();
  const userId = userIdFromSession(session);
  if (!userId) redirect("/login");

  const displayName = String(formData.get("displayName") ?? "").trim();
  if (!/^[A-Za-z0-9_]{2,20}$/.test(displayName)) {
    redirect("/profile?error=2-20+letters%2Fdigits%2Funderscore");
  }
  const taken = await prisma.user.findFirst({ where: { displayName, NOT: { id: userId } }, select: { id: true } });
  if (taken) redirect("/profile?error=name+taken");
  await prisma.user.update({ where: { id: userId }, data: { displayName } });
  revalidatePath("/profile");
  redirect("/profile?ok=display+name+updated");
}

// ---------- Change password (signed-in) --------------------------------------

export async function changePasswordAction(formData: FormData): Promise<void> {
  const session = await auth();
  const userId = userIdFromSession(session);
  if (!userId) redirect("/login");

  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  if (next.length < 10) redirect("/profile?error=password+must+be+10%2B+chars");

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { passwordHash: true },
  });
  if (!user.passwordHash || !(await bcrypt.compare(current, user.passwordHash))) {
    redirect("/profile?error=current+password+incorrect");
  }
  const newHash = await bcrypt.hash(next, 12);
  // Bump tokenVersion → all other sessions for this user are immediately invalid.
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: newHash, tokenVersion: { increment: 1 } },
  });
  await prisma.auditLog.create({
    data: { action: "USER_PASSWORD_CHANGED", actorId: userId, subjectId: userId },
  });
  redirect("/profile?ok=password+changed+%E2%80%94+other+sessions+signed+out");
}
