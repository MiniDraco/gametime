/**
 * Payment-provider webhook entry point.
 *
 * Every event fully wires:
 *   - balanced ledger postings via the hardened `postJournal` helper
 *   - Wallet cache update (inside the same Prisma transaction postJournal opens)
 *   - Deposit / Withdrawal status mutation
 *   - audit row
 *
 * Idempotency key: `payment:${providerRef}:${kind}` — duplicate webhooks
 * (provider retries) become no-ops via the unique index on
 * `JournalEntry.idempotencyKey`.
 *
 * Insufficient-funds on refund/chargeback: when a player has spent down
 * their balance, the operator absorbs the shortfall on HOUSE so the ledger
 * stays balanced and the loss is visible in admin reports.
 */
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getPaymentProvider } from "@/lib/payments";
import { postJournal, trueBalance } from "@/lib/ledger";
import { log } from "@/lib/logger";

type Event = Awaited<ReturnType<Awaited<ReturnType<typeof getPaymentProvider>>["verifyWebhook"]>>;

export async function POST(req: NextRequest) {
  const provider = await getPaymentProvider();
  const rawBody = await req.text();
  const signature = req.headers.get("x-signature") ?? "";

  let event: Event;
  try {
    event = await provider.verifyWebhook({ rawBody, signature });
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }

  await prisma.auditLog.create({
    data: { action: "PAYMENT_PROVIDER_WEBHOOK", detailJson: { kind: event.kind, providerRef: event.providerRef } },
  });

  switch (event.kind) {
    case "deposit.captured":   return depositCaptured(event);
    case "deposit.failed":     return depositFailed(event);
    case "deposit.refunded":   return depositRefunded(event);
    case "deposit.chargeback": return depositChargeback(event);
    case "withdrawal.paid":    return withdrawalPaid(event);
    case "withdrawal.failed":  return withdrawalFailed(event);
  }
}

// ---------- helpers ---------------------------------------------------------

async function ensureSystem(type: "PROVIDER_INTAKE" | "PROVIDER_PAYOUT" | "HOUSE" | "PROMO") {
  return prisma.ledgerAccount.upsert({
    where: { id: `sys-${type}` },
    create: { id: `sys-${type}`, type, currency: "USD", label: type },
    update: {},
  });
}

async function userAccountIds(userId: string): Promise<{ cashId: string; bonusId: string }> {
  const w = await prisma.wallet.findUniqueOrThrow({
    where: { userId },
    select: { cashAccountId: true, bonusAccountId: true },
  });
  return { cashId: w.cashAccountId, bonusId: w.bonusAccountId };
}

// ---------- handlers --------------------------------------------------------

async function depositCaptured(event: Extract<Event, { kind: "deposit.captured" }>): Promise<NextResponse> {
  const deposit = await prisma.deposit.findUnique({ where: { providerRef: event.providerRef } });
  if (!deposit) return NextResponse.json({ ok: true, ignored: "unknown providerRef" });
  if (deposit.status === "CAPTURED") return NextResponse.json({ ok: true, deduped: true });

  const intake = await ensureSystem("PROVIDER_INTAKE");
  const { cashId, bonusId } = await userAccountIds(deposit.userId);
  const promo = deposit.creditMinor - deposit.amountMinor;

  const postings = [
    { accountId: intake.id, amountMinor: -deposit.amountMinor, currency: "USD" },
    { accountId: cashId,    amountMinor:  deposit.amountMinor, currency: "USD" },
  ];
  if (promo > 0n) {
    const promoSrc = await ensureSystem("PROMO");
    postings.push(
      { accountId: promoSrc.id, amountMinor: -promo, currency: "USD" },
      { accountId: bonusId,     amountMinor:  promo, currency: "USD" },
    );
  }

  await prisma.$transaction(async (tx) => {
    await postJournal({
      kind: "DEPOSIT",
      idempotencyKey: `payment:${event.providerRef}:captured`,
      links: { depositId: deposit.id },
      postings,
      tx,
    });
    await tx.deposit.update({
      where: { id: deposit.id },
      data: { status: "CAPTURED", capturedAt: new Date() },
    });
  });

  // Best-effort receipt email.
  try {
    const u = await prisma.user.findUnique({ where: { id: deposit.userId }, select: { email: true } });
    if (u) {
      const [{ sendDepositReceipt }, { brand }] = await Promise.all([
        import("@/lib/email"),
        import("@gametime/branding"),
      ]);
      await sendDepositReceipt({ to: u.email, amountFormatted: brand.formatMoney(deposit.amountMinor) });
    }
  } catch (e) { log.warn({ err: String(e) }, "deposit receipt email failed"); }

  return NextResponse.json({ ok: true });
}

async function depositFailed(event: Extract<Event, { kind: "deposit.failed" }>): Promise<NextResponse> {
  await prisma.deposit.updateMany({
    where: { providerRef: event.providerRef },
    data: { status: "FAILED", failureCode: event.failureCode, failureMessage: event.failureMessage },
  });
  return NextResponse.json({ ok: true });
}

async function depositRefunded(event: Extract<Event, { kind: "deposit.refunded" }>): Promise<NextResponse> {
  const deposit = await prisma.deposit.findUnique({ where: { providerRef: event.providerRef } });
  if (!deposit) return NextResponse.json({ ok: true, ignored: "unknown providerRef" });
  const intake = await ensureSystem("PROVIDER_INTAKE");
  const { cashId } = await userAccountIds(deposit.userId);
  await refundOrChargeback({
    kind: "REFUND",
    idemKey: `payment:${event.providerRef}:refunded`,
    depositId: deposit.id,
    userCashId: cashId,
    counterAcctId: intake.id,
    amountMinor: event.amountMinor,
    statusUpdate: { status: "REFUNDED" },
  });
  return NextResponse.json({ ok: true });
}

async function depositChargeback(event: Extract<Event, { kind: "deposit.chargeback" }>): Promise<NextResponse> {
  const deposit = await prisma.deposit.findUnique({ where: { providerRef: event.providerRef } });
  if (!deposit) return NextResponse.json({ ok: true, ignored: "unknown providerRef" });
  const house = await ensureSystem("HOUSE");
  const { cashId } = await userAccountIds(deposit.userId);
  await refundOrChargeback({
    kind: "CHARGEBACK",
    idemKey: `payment:${event.providerRef}:chargeback`,
    depositId: deposit.id,
    userCashId: cashId,
    counterAcctId: house.id,
    amountMinor: event.amountMinor,
    statusUpdate: { status: "CHARGEBACK" },
  });
  return NextResponse.json({ ok: true });
}

/**
 * Shared refund/chargeback path. When the user has spent down their balance
 * we can't pull the full amount back; the unrecoverable shortfall lands on
 * HOUSE so the ledger stays balanced and the operator's loss is reported.
 */
async function refundOrChargeback(args: {
  kind: "REFUND" | "CHARGEBACK";
  idemKey: string;
  depositId: string;
  userCashId: string;
  counterAcctId: string;
  amountMinor: bigint;
  statusUpdate: { status: "REFUNDED" | "CHARGEBACK" };
}): Promise<void> {
  const userBalance = await trueBalance(args.userCashId);
  const debitFromUser = userBalance >= args.amountMinor ? args.amountMinor : (userBalance > 0n ? userBalance : 0n);
  const shortfall = args.amountMinor - debitFromUser;
  const house = await ensureSystem("HOUSE");

  await prisma.$transaction(async (tx) => {
    const postings: { accountId: string; amountMinor: bigint; currency: string }[] = [];
    if (debitFromUser > 0n) {
      postings.push({ accountId: args.userCashId,    amountMinor: -debitFromUser,  currency: "USD" });
    }
    postings.push({ accountId: args.counterAcctId, amountMinor: args.amountMinor, currency: "USD" });
    if (shortfall > 0n) {
      // HOUSE absorbs the shortfall: debit HOUSE so postings sum to zero.
      postings.push({ accountId: house.id, amountMinor: -shortfall, currency: "USD" });
    }
    await postJournal({
      kind: args.kind,
      idempotencyKey: args.idemKey,
      links: { depositId: args.depositId },
      postings,
      tx,
    });
    await tx.deposit.update({ where: { id: args.depositId }, data: args.statusUpdate });
  });
}

async function withdrawalPaid(event: Extract<Event, { kind: "withdrawal.paid" }>): Promise<NextResponse> {
  const w = await prisma.withdrawal.findUnique({ where: { providerRef: event.providerRef } });
  if (!w) return NextResponse.json({ ok: true, ignored: "unknown providerRef" });
  if (w.paidAt) return NextResponse.json({ ok: true, deduped: true });

  // Chips already moved USER_CASH → PROVIDER_PAYOUT at request time. Drain
  // PROVIDER_PAYOUT to HOUSE; operator's bank ledger mirrors the offset.
  const payout = await ensureSystem("PROVIDER_PAYOUT");
  const house = await ensureSystem("HOUSE");
  await prisma.$transaction(async (tx) => {
    await postJournal({
      kind: "WITHDRAWAL",
      idempotencyKey: `payment:${event.providerRef}:paid`,
      links: { withdrawalId: w.id },
      postings: [
        { accountId: payout.id, amountMinor: -event.amountMinor, currency: "USD" },
        { accountId: house.id,  amountMinor:  event.amountMinor, currency: "USD" },
      ],
      tx,
    });
    await tx.withdrawal.update({ where: { id: w.id }, data: { status: "CAPTURED", paidAt: new Date() } });
  });
  return NextResponse.json({ ok: true });
}

async function withdrawalFailed(event: Extract<Event, { kind: "withdrawal.failed" }>): Promise<NextResponse> {
  const w = await prisma.withdrawal.findUnique({ where: { providerRef: event.providerRef } });
  if (!w) return NextResponse.json({ ok: true, ignored: "unknown providerRef" });
  if (w.status === "FAILED") return NextResponse.json({ ok: true, deduped: true });

  const payout = await ensureSystem("PROVIDER_PAYOUT");
  const { cashId } = await userAccountIds(w.userId);
  await prisma.$transaction(async (tx) => {
    await postJournal({
      kind: "WITHDRAWAL",
      idempotencyKey: `payment:${event.providerRef}:failed`,
      links: { withdrawalId: w.id },
      postings: [
        { accountId: payout.id, amountMinor: -w.amountMinor, currency: "USD" },
        { accountId: cashId,    amountMinor:  w.amountMinor, currency: "USD" },
      ],
      tx,
    });
    await tx.withdrawal.update({
      where: { id: w.id },
      data: { status: "FAILED", failureCode: event.failureCode, failureMessage: event.failureMessage },
    });
  });
  return NextResponse.json({ ok: true });
}
