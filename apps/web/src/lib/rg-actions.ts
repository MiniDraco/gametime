"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth, userIdFromSession } from "./auth";
import { setLimit, applyCooloff, applySelfExclusion, type LimitScope } from "./rg";
import { brand } from "@gametime/branding";

async function requireUserId(): Promise<string> {
  const session = await auth();
  const id = userIdFromSession(session);
  if (!id) throw new Error("forbidden");
  return id;
}

const SCOPES: LimitScope[] = [
  "DEPOSIT_DAILY", "DEPOSIT_WEEKLY", "DEPOSIT_MONTHLY",
  "LOSS_DAILY", "LOSS_WEEKLY", "LOSS_MONTHLY",
];

export async function setRgLimitAction(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const scope = String(formData.get("scope") ?? "") as LimitScope;
  const valueMajor = String(formData.get("valueMajor") ?? "");
  if (!SCOPES.includes(scope)) redirect("/wallet/limits?error=invalid+scope");
  if (!/^\d+$/.test(valueMajor)) redirect("/wallet/limits?error=invalid+amount");

  const valueMinor = BigInt(valueMajor) * BigInt(brand.currency.minorPerMajor);
  await setLimit({ userId, scope, valueMinor, actorId: userId });
  revalidatePath("/wallet/limits");
  redirect("/wallet/limits?ok=1");
}

export async function applyCooloffAction(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const hours = Math.max(24, Math.min(24 * 7 * 6, Number(formData.get("hours") ?? 24)));
  await applyCooloff(userId, hours, userId);
  // After cool-off, sign the user out by redirect — middleware will block re-entry.
  redirect("/?cooloff=1");
}

export async function selfExcludeAction(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const raw = String(formData.get("days") ?? "180");
  const days = raw === "indefinite" ? null : Number(raw);
  if (days !== null && (days < 180 || days > 365 * 5)) {
    redirect("/wallet/limits?error=duration+must+be+180+days+to+5+years");
  }
  // Confirmation guard — prevents accidental click-throughs.
  if (formData.get("confirm") !== "I+UNDERSTAND") {
    redirect("/wallet/limits?error=please+confirm+by+typing+I+UNDERSTAND");
  }
  await applySelfExclusion(userId, days, userId);
  redirect("/?excluded=1");
}
