/**
 * Server actions for the users admin page. Every action requires admin role,
 * writes an AuditLog row, and (for balance changes) posts a balanced ADJUSTMENT
 * journal so the ledger stays in sync.
 */
"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { auth, userIdFromSession } from "./auth";
import { prisma } from "./prisma";
import { postJournal, LedgerError } from "./ledger";

async function requireAdminId(): Promise<string> {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!session?.user || (role !== "ADMIN" && role !== "OWNER")) {
    throw new Error("forbidden");
  }
  const id = userIdFromSession(session);
  if (!id) throw new Error("forbidden");
  return id;
}

function parseAmountMinor(raw: string): bigint | null {
  const cleaned = raw.trim();
  if (!/^-?\d{1,15}$/.test(cleaned)) return null;
  const v = BigInt(cleaned);
  if (v === 0n) return null;
  return v;
}

export async function adjustBalance(formData: FormData): Promise<void> {
  const adminId = await requireAdminId();
  const userId = String(formData.get("userId") ?? "");
  const amountMinor = parseAmountMinor(String(formData.get("amountMinor") ?? "0"));
  const reason = String(formData.get("reason") ?? "").slice(0, 500);
  // Form-supplied nonce (if rendered with one); falls back to a per-call UUID.
  // The form should re-mint the nonce on render so a re-submit DEDUPES via
  // the unique idempotencyKey rather than double-credit.
  const nonce = String(formData.get("nonce") ?? randomUUID());
  if (!userId || amountMinor === null || !reason) return;

  const wallet = await prisma.wallet.findUnique({ where: { userId } });
  if (!wallet) throw new Error("no wallet");

  const house = await prisma.ledgerAccount.upsert({
    where: { id: "sys-HOUSE" },
    create: { id: "sys-HOUSE", type: "HOUSE", currency: "USD", label: "HOUSE" },
    update: {},
  });

  try {
    await prisma.$transaction(async (tx) => {
      await postJournal({
        kind: "ADJUSTMENT",
        idempotencyKey: `adj:${userId}:${nonce}`,
        reason,
        createdBy: adminId,
        postings: [
          { accountId: wallet.cashAccountId, amountMinor,            currency: "USD" },
          { accountId: house.id,             amountMinor: -amountMinor, currency: "USD" },
        ],
        tx,
      });
      await tx.auditLog.create({
        data: {
          action: "ADMIN_BALANCE_ADJUSTMENT",
          actorId: adminId,
          subjectId: userId,
          detailJson: { amountMinor: amountMinor.toString(), reason, nonce },
        },
      });
    });
  } catch (e) {
    if (e instanceof LedgerError && e.code === "insufficient_funds") {
      // Negative adjustment that would overdraw → refuse.
      throw new Error("insufficient_funds");
    }
    throw e;
  }

  revalidatePath("/admin/users");
  revalidatePath("/admin/transactions");
}

export async function suspendUser(formData: FormData): Promise<void> {
  const adminId = await requireAdminId();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) return;
  await prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
  await prisma.auditLog.create({
    data: { action: "ADMIN_USER_SUSPENDED", actorId: adminId, subjectId: userId },
  });
  revalidatePath("/admin/users");
}

export async function reinstateUser(formData: FormData): Promise<void> {
  const adminId = await requireAdminId();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) return;
  await prisma.user.update({ where: { id: userId }, data: { status: "ACTIVE" } });
  await prisma.auditLog.create({
    data: { action: "ADMIN_USER_REINSTATED", actorId: adminId, subjectId: userId },
  });
  revalidatePath("/admin/users");
}
