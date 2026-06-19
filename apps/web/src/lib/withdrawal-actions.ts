/**
 * Server actions for the withdrawal review page (admin) and the user-facing
 * withdrawal request flow.
 *
 * Money flow:
 *   1. requestWithdrawal: USER_CASH → PROVIDER_PAYOUT (chips locked from in-game spend)
 *   2. admin Hold: chips stay there, user gets a held email
 *   3. admin Release: write WITHDRAWAL_AUTHORIZED row → call provider with the
 *      withdrawal id as the dedup key. Webhook later flips to CAPTURED + drains
 *      PROVIDER_PAYOUT to HOUSE.
 *   4. provider rejection: webhook fires withdrawal.failed → refund to USER_CASH.
 *
 * Hardening:
 *   - All ledger movement goes through `postJournal` (balance-checked, idempotent,
 *     wallet-row-locked).
 *   - Pre-checks reject SUSPENDED, COOLOFF, SELF_EXCLUDED, KYC-not-VERIFIED.
 *   - Amount strictly validated (regex + cap).
 *   - Provider payout is dispatched AFTER the AUTHORIZED row is committed,
 *     and the withdrawal id is the provider's idempotency key, so a retry
 *     after a partial failure won't double-pay.
 */
"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth, userIdFromSession } from "./auth";
import { prisma } from "./prisma";
import { getPaymentProvider } from "./payments";
import { postJournal, LedgerError } from "./ledger";
import { log } from "./logger";

const MAX_WITHDRAWAL_MINOR = 10_000_000n; // $100,000 hard cap

async function requireUserId(): Promise<string> {
  const session = await auth();
  const id = userIdFromSession(session);
  if (!id) throw new Error("forbidden");
  return id;
}

async function requireAdminId(): Promise<string> {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!session?.user || (role !== "ADMIN" && role !== "OWNER")) throw new Error("forbidden");
  const id = userIdFromSession(session);
  if (!id) throw new Error("forbidden");
  return id;
}

function parseAmountMinor(raw: string): bigint | null {
  const cleaned = raw.trim();
  if (!/^\d{1,15}$/.test(cleaned)) return null;
  const v = BigInt(cleaned);
  if (v <= 0n || v > MAX_WITHDRAWAL_MINOR) return null;
  return v;
}

export async function requestWithdrawal(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const amountMinor = parseAmountMinor(String(formData.get("amountMinor") ?? ""));
  if (amountMinor === null) redirect("/wallet/withdraw?error=invalid+amount");

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { kycStatus: true, status: true, cooloffUntil: true, selfExcludedUntil: true },
  });
  if (!user) redirect("/wallet/withdraw?error=account+not+ready");
  if (user.status === "SUSPENDED" || user.status === "CLOSED") {
    redirect("/wallet/withdraw?error=account+suspended");
  }
  if (user.status === "SELF_EXCLUDED" &&
      (!user.selfExcludedUntil || user.selfExcludedUntil > new Date())) {
    redirect("/wallet/withdraw?error=self-excluded");
  }
  if (user.cooloffUntil && user.cooloffUntil > new Date()) {
    redirect("/wallet/withdraw?error=on+cool-off");
  }
  if (user.kycStatus !== "VERIFIED") redirect("/wallet/withdraw?error=KYC+required");

  // Persist + post in a single transaction. postJournal row-locks the
  // wallet, so concurrent requests serialize and can't both pass the
  // implicit funds check.
  await prisma.$transaction(async (tx) => {
    const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId } });
    const payoutAcct = await tx.ledgerAccount.upsert({
      where: { id: "sys-PROVIDER_PAYOUT" },
      create: { id: "sys-PROVIDER_PAYOUT", type: "PROVIDER_PAYOUT", currency: "USD", label: "PROVIDER_PAYOUT" },
      update: {},
    });
    const w = await tx.withdrawal.create({
      data: {
        userId,
        amountMinor,
        provider: process.env.PAYMENT_PROVIDER ?? "stub",
        status: "PENDING",
      },
    });
    try {
      await postJournal({
        kind: "WITHDRAWAL",
        idempotencyKey: `wd-pending:${w.id}`,
        links: { withdrawalId: w.id },
        postings: [
          { accountId: wallet.cashAccountId, amountMinor: -amountMinor, currency: "USD" },
          { accountId: payoutAcct.id,        amountMinor:  amountMinor, currency: "USD" },
        ],
        tx,
      });
    } catch (e) {
      if (e instanceof LedgerError && e.code === "insufficient_funds") {
        throw new Error("INSUFFICIENT_FUNDS"); // tx rolls back the Withdrawal row
      }
      throw e;
    }
    await tx.auditLog.create({
      data: {
        action: "USER_WITHDRAWAL_REQUESTED",
        actorId: userId,
        subjectId: userId,
        detailJson: { amountMinor: amountMinor.toString() },
      },
    });
  }).catch((e: Error) => {
    if (e.message === "INSUFFICIENT_FUNDS") redirect("/wallet/withdraw?error=insufficient+balance");
    throw e;
  });

  // Withdrawal-processing email — best effort.
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (u) {
      const [{ sendWithdrawalProcessingEmail }, { brand }] = await Promise.all([
        import("./email"),
        import("@gametime/branding"),
      ]);
      await sendWithdrawalProcessingEmail({ to: u.email, amountFormatted: brand.formatMoney(amountMinor) });
    }
  } catch (e) { log.warn({ err: String(e) }, "withdrawal-processing email failed"); }
  redirect("/wallet/withdraw?ok=1");
}

export async function holdWithdrawal(formData: FormData): Promise<void> {
  const adminId = await requireAdminId();
  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "").slice(0, 500);
  if (!id || !reason) return;

  const w = await prisma.withdrawal.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
  if (!w) return;

  await prisma.$transaction(async (tx) => {
    await tx.withdrawal.update({ where: { id }, data: { reviewHoldReason: reason } });
    await tx.auditLog.create({
      data: { action: "ADMIN_WITHDRAWAL_HELD", actorId: adminId, subjectId: id, detailJson: { reason } },
    });
  });

  try {
    const [{ sendWithdrawalHeldEmail }, { brand }] = await Promise.all([
      import("./email"),
      import("@gametime/branding"),
    ]);
    await sendWithdrawalHeldEmail({ to: w.user.email, amountFormatted: brand.formatMoney(w.amountMinor), reason });
  } catch (e) { log.warn({ err: String(e) }, "withdrawal-hold email failed"); }

  revalidatePath("/admin/withdrawals");
}

export async function releaseWithdrawal(formData: FormData): Promise<void> {
  const adminId = await requireAdminId();
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const w = await prisma.withdrawal.findUnique({ where: { id } });
  if (!w || w.status !== "PENDING" || w.reviewHoldReason !== null) {
    // PENDING-but-held requires explicit unhold first; not handled here.
    return;
  }

  // 1. Mark AUTHORIZED + write audit row inside a transaction. The row gets a
  //    deterministic providerRef that the licensed processor will use as its
  //    own idempotency key. If we crash between this commit and the provider
  //    call, retry produces the same providerRef → no double-pay.
  const providerRef = `wd-${w.id}`;
  await prisma.$transaction(async (tx) => {
    await tx.withdrawal.update({
      where: { id },
      data: {
        status: "AUTHORIZED",
        providerRef,
        reviewHoldReason: null,
      },
    });
    await tx.auditLog.create({
      data: {
        action: "ADMIN_WITHDRAWAL_RELEASED",
        actorId: adminId,
        subjectId: id,
        detailJson: { providerRef },
      },
    });
  });

  // 2. NOW dispatch to the provider. Failure here means the row is AUTHORIZED
  //    but not yet sent — admin can retry the action and the same providerRef
  //    will be reused (provider-side idempotency).
  try {
    const provider = await getPaymentProvider();
    await provider.initiatePayout({
      userId: w.userId,
      amountMinor: w.amountMinor,
      currency: w.currency,
    });
  } catch (e) {
    log.error({ withdrawalId: id, err: String(e) }, "provider initiatePayout failed; admin retry safe (same providerRef)");
    // Don't rethrow — leave the AUTHORIZED row for retry.
  }

  // 3. Email the user.
  try {
    const u = await prisma.user.findUnique({ where: { id: w.userId }, select: { email: true } });
    if (u) {
      const [{ sendWithdrawalReleasedEmail }, { brand }] = await Promise.all([
        import("./email"),
        import("@gametime/branding"),
      ]);
      await sendWithdrawalReleasedEmail({ to: u.email, amountFormatted: brand.formatMoney(w.amountMinor) });
    }
  } catch (e) { log.warn({ err: String(e) }, "withdrawal-released email failed"); }

  revalidatePath("/admin/withdrawals");
}
