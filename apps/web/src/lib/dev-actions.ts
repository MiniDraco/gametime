/**
 * Dev-only server actions. Refuse to run in production.
 *
 * Routes through `postJournal` so dev exercises the same ledger code path the
 * real webhook uses — keeping dev/prod semantics aligned.
 */
"use server";

import { redirect } from "next/navigation";
import { prisma } from "./prisma";
import { postJournal } from "./ledger";

export async function fakeCheckoutResolveAction(formData: FormData): Promise<void> {
  if (process.env.NODE_ENV === "production") throw new Error("dev-only");
  const providerRef = String(formData.get("providerRef") ?? "");
  const kind = String(formData.get("kind") ?? "captured");
  const deposit = await prisma.deposit.findUnique({ where: { providerRef } });
  if (!deposit) redirect("/shop?error=unknown+deposit");

  if (kind === "captured") {
    const intake = await prisma.ledgerAccount.upsert({
      where: { id: "sys-PROVIDER_INTAKE" },
      create: { id: "sys-PROVIDER_INTAKE", type: "PROVIDER_INTAKE", currency: "USD", label: "PROVIDER_INTAKE" },
      update: {},
    });
    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { userId: deposit.userId } });
    const promo = deposit.creditMinor - deposit.amountMinor;

    const postings = [
      { accountId: intake.id,            amountMinor: -deposit.amountMinor, currency: "USD" },
      { accountId: wallet.cashAccountId, amountMinor:  deposit.amountMinor, currency: "USD" },
    ];
    if (promo > 0n) {
      const promoSrc = await prisma.ledgerAccount.upsert({
        where: { id: "sys-PROMO" },
        create: { id: "sys-PROMO", type: "PROMO", currency: "USD", label: "PROMO" },
        update: {},
      });
      postings.push(
        { accountId: promoSrc.id,           amountMinor: -promo, currency: "USD" },
        { accountId: wallet.bonusAccountId, amountMinor:  promo, currency: "USD" },
      );
    }
    await prisma.$transaction(async (tx) => {
      await postJournal({
        kind: "DEPOSIT",
        idempotencyKey: `payment:${providerRef}:captured`,
        links: { depositId: deposit.id },
        postings,
        tx,
      });
      await tx.deposit.update({
        where: { id: deposit.id },
        data: { status: "CAPTURED", capturedAt: new Date() },
      });
    });
    redirect("/wallet?ok=1");
  } else {
    await prisma.deposit.update({
      where: { id: deposit.id },
      data: { status: "FAILED", failureCode: "user_declined", failureMessage: "Dev sandbox: declined" },
    });
    redirect("/shop?error=payment+declined");
  }
}
