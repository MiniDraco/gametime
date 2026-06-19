/**
 * Server actions for the tables and slot-machines admin pages.
 *
 * Money values arrive as MAJOR units (the operator types "0.10" for 10¢)
 * and are converted to BIGINT minor units before persisting.
 */
"use server";

import { revalidatePath } from "next/cache";
import { auth, userIdFromSession } from "./auth";
import { prisma } from "./prisma";
import { brand } from "@gametime/branding";

const MINOR = BigInt(brand.currency.minorPerMajor);

async function requireAdminId(): Promise<string> {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!session?.user || (role !== "ADMIN" && role !== "OWNER")) throw new Error("forbidden");
  return userIdFromSession(session) ?? "system";
}

function toMinor(maj: string): bigint {
  const cleaned = maj.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) throw new Error(`invalid money: ${maj}`);
  const [whole, frac = ""] = cleaned.split(".");
  return BigInt(whole!) * MINOR + BigInt((frac + "00").slice(0, 2));
}

// ---------- PokerTable ------------------------------------------------------

export async function upsertTableAction(formData: FormData): Promise<void> {
  const actor = await requireAdminId();
  const id = String(formData.get("id") ?? "").trim();
  const game = String(formData.get("game") ?? "HOLDEM");
  if (!["HOLDEM", "OMAHA", "STUD"].includes(game)) throw new Error("bad game");
  const name = String(formData.get("name") ?? "").slice(0, 80);
  const sb = toMinor(String(formData.get("sb") ?? "0"));
  const bb = toMinor(String(formData.get("bb") ?? "0"));
  const min = toMinor(String(formData.get("min") ?? "0"));
  const max = toMinor(String(formData.get("max") ?? "0"));
  const seats = Math.max(2, Math.min(9, Number(formData.get("seats") ?? 9)));
  const rakeBp = Math.max(0, Math.min(1000, Number(formData.get("rakeBp") ?? 500)));
  const rakeCap = toMinor(String(formData.get("rakeCap") ?? "3.00"));
  const status = (formData.get("status") ?? "OPEN") as "OPEN" | "PAUSED" | "CLOSED";

  if (id) {
    await prisma.pokerTable.update({
      where: { id },
      data: { game: game as "HOLDEM" | "OMAHA" | "STUD", name, smallBlindMinor: sb, bigBlindMinor: bb, minBuyInMinor: min, maxBuyInMinor: max, maxSeats: seats, rakePercent: rakeBp, rakeCapMinor: rakeCap, status },
    });
  } else {
    await prisma.pokerTable.create({
      data: { game: game as "HOLDEM" | "OMAHA" | "STUD", name, smallBlindMinor: sb, bigBlindMinor: bb, minBuyInMinor: min, maxBuyInMinor: max, maxSeats: seats, rakePercent: rakeBp, rakeCapMinor: rakeCap, status },
    });
  }
  await prisma.auditLog.create({
    data: { action: "ADMIN_TABLE_UPSERTED", actorId: actor, subjectId: id || null, detailJson: { game, name, bb: bb.toString() } },
  });
  revalidatePath("/admin/tables");
}

export async function setTableStatusAction(formData: FormData): Promise<void> {
  const actor = await requireAdminId();
  const id = String(formData.get("id") ?? "");
  const status = (formData.get("status") ?? "OPEN") as "OPEN" | "PAUSED" | "CLOSED";
  await prisma.pokerTable.update({ where: { id }, data: { status } });
  await prisma.auditLog.create({
    data: { action: "ADMIN_TABLE_UPSERTED", actorId: actor, subjectId: id, detailJson: { status } },
  });
  revalidatePath("/admin/tables");
}

// ---------- SlotMachine -----------------------------------------------------

export async function upsertSlotMachineAction(formData: FormData): Promise<void> {
  const actor = await requireAdminId();
  const id = String(formData.get("id") ?? "").trim();
  const name = String(formData.get("name") ?? "").slice(0, 80);
  const rtpBp = Math.max(8000, Math.min(9999, Number(formData.get("rtpBp") ?? 9650)));
  const minBet = toMinor(String(formData.get("minBet") ?? "0.10"));
  const maxBet = toMinor(String(formData.get("maxBet") ?? "50.00"));
  const enabled = formData.get("enabled") === "on";
  const engine = String(formData.get("engine") ?? "classic-v1");

  if (id) {
    await prisma.slotMachine.update({
      where: { id },
      data: { name, rtpBp, minBetMinor: minBet, maxBetMinor: maxBet, enabled, configJson: { engine } },
    });
  } else {
    await prisma.slotMachine.create({
      data: { name, rtpBp, minBetMinor: minBet, maxBetMinor: maxBet, enabled, configJson: { engine } },
    });
  }
  await prisma.auditLog.create({
    data: { action: "ADMIN_SLOT_MACHINE_UPSERTED", actorId: actor, subjectId: id || null, detailJson: { name, rtpBp } },
  });
  revalidatePath("/admin/slots");
}
