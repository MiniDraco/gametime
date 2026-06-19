"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { auth, userIdFromSession } from "./auth";
import { prisma } from "./prisma";
import { start2faEnrolment, confirm2faEnrolment, disable2fa, verify2fa } from "./two-factor";

async function requireUserId(): Promise<string> {
  const session = await auth();
  const id = userIdFromSession(session);
  if (!id) throw new Error("forbidden");
  return id;
}

export async function start2faAction(): Promise<void> {
  const userId = await requireUserId();
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
  const { otpauthUri, recoveryCodes } = await start2faEnrolment(userId, user.email);

  const cookieStore = await cookies();
  cookieStore.set("2fa_enrolment_uri", otpauthUri, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production",
    maxAge: 600, path: "/profile/2fa",
  });
  cookieStore.set("2fa_recovery_codes", recoveryCodes.join(","), {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production",
    maxAge: 600, path: "/profile/2fa",
  });
  redirect("/profile/2fa");
}

export async function confirm2faAction(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const code = String(formData.get("code") ?? "");
  const ok = await confirm2faEnrolment(userId, code);
  const cookieStore = await cookies();
  if (!ok) redirect("/profile/2fa?error=invalid+code");
  cookieStore.delete("2fa_enrolment_uri");
  cookieStore.delete("2fa_recovery_codes");
  // Bump tokenVersion → any other active sessions are now invalid and must
  // re-auth (with the new 2FA prompt).
  await prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
  await prisma.auditLog.create({
    data: { action: "USER_2FA_ENABLED", actorId: userId, subjectId: userId },
  });
  redirect("/profile/2fa?ok=2FA+enabled");
}

/**
 * Disable 2FA. Requires current password + a fresh TOTP/recovery code so a
 * drive-by attacker (XSS, stale tab) can't silently turn it off.
 */
export async function disable2faAction(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const password = String(formData.get("password") ?? "");
  const code = String(formData.get("code") ?? "");
  if (password.length < 1 || code.length < 6) {
    redirect("/profile/2fa?error=password+and+2FA+code+required");
  }

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { passwordHash: true },
  });
  if (!user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    redirect("/profile/2fa?error=password+incorrect");
  }
  if (!(await verify2fa(userId, code))) {
    redirect("/profile/2fa?error=2FA+code+incorrect");
  }

  await disable2fa(userId);
  await prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
  await prisma.auditLog.create({
    data: { action: "USER_2FA_DISABLED", actorId: userId, subjectId: userId },
  });
  redirect("/profile/2fa?ok=2FA+disabled");
}
