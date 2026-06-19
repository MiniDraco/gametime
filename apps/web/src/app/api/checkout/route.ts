/**
 * Initiate a checkout session with the licensed payment provider.
 *
 * Flow:
 *   1. Validate the requested pack against the catalogue (`branding/currency.ts`).
 *   2. Pre-checks: signed-in, not self-excluded, not on cool-off, KYC at least
 *      "soft" (or first deposit triggers it). RG deposit limits enforced.
 *   3. Provider returns a hosted checkout URL — we 302 the user there.
 *   4. Provider's webhook (./webhooks/payment/route) completes the deposit.
 *
 * On any RG/compliance rejection we write an AuditLog row with the reason so
 * the regulator-facing dashboard can show the breach count and details.
 */
import { NextResponse, type NextRequest } from "next/server";
import { brand } from "@gametime/branding";
import { prisma } from "@/lib/prisma";
import { auth, userIdFromSession } from "@/lib/auth";
import { getPaymentProvider } from "@/lib/payments";
import { checkDepositLimits } from "@/lib/rg";
import { rateLimit, auditRateLimit, clientIp } from "@/lib/rate-limit";
import { kycGate } from "@/lib/compliance";

/** Cumulative-deposit threshold (minor units) above which FULL KYC is required. */
const KYC_FULL_THRESHOLD_MINOR = 200_000n;  // $2,000 (operator-tunable)

export async function POST(req: NextRequest) {
  const session = await auth();
  const userId = userIdFromSession(session);
  if (!userId) {
    return NextResponse.redirect(new URL("/login?next=/shop", req.url));
  }

  const ip = clientIp(req);
  const ok = await rateLimit({ key: `checkout:${userId}:${ip}`, capacity: 6, refillPerSec: 1 / 30 });
  if (!ok) {
    await auditRateLimit({ key: `checkout:${userId}`, ip, userId, endpoint: "/api/checkout" });
    return NextResponse.redirect(new URL("/shop?error=too+many+attempts", req.url), { status: 303 });
  }

  const form = await req.formData();
  const packId = String(form.get("packId") ?? "");
  const pack = brand.currency.packs.find((p) => p.id === packId);
  if (!pack) return shopError(req, "unknown pack");

  // Status checks.
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true, kycStatus: true, cooloffUntil: true, selfExcludedUntil: true },
  });
  if (!user) return shopError(req, "account not ready");
  if (user.status === "SELF_EXCLUDED") {
    await audit(userId, "RG_LIMIT_BLOCKED_DEPOSIT", { reason: "self_excluded", packId });
    return shopError(req, brand.copy.errors.selfExcluded);
  }
  if (user.status === "SUSPENDED" || user.status === "CLOSED") {
    return shopError(req, "account suspended");
  }
  if (user.cooloffUntil && user.cooloffUntil > new Date()) {
    await audit(userId, "RG_LIMIT_BLOCKED_DEPOSIT", { reason: "cooloff", packId });
    return shopError(req, "currently on cool-off");
  }

  // KYC gate. Soft KYC required for any deposit; FULL KYC required once
  // cumulative captured deposits cross the regulator-mandated threshold.
  const captured = await prisma.deposit.aggregate({
    _sum: { amountMinor: true },
    where: { userId, status: "CAPTURED" },
  });
  const cumulative = (captured._sum.amountMinor ?? 0n) + BigInt(pack.priceMinor);
  const requiredLevel = cumulative > KYC_FULL_THRESHOLD_MINOR ? "full" : "soft";
  const kyc = kycGate(user.kycStatus, requiredLevel);
  if (!kyc.ok) {
    return NextResponse.redirect(new URL(`/wallet/kyc?next=/shop`, req.url), { status: 303 });
  }

  // RG deposit-limit pre-check.
  const rg = await checkDepositLimits({ userId, proposedMinor: BigInt(pack.priceMinor) });
  if (!rg.ok) {
    await audit(userId, "RG_LIMIT_BLOCKED_DEPOSIT", { reason: rg.reason, scope: "scope" in rg ? rg.scope : null, packId });
    return shopError(req, brand.copy.errors.rgLimitHit);
  }

  // Hand off to provider.
  const provider = await getPaymentProvider();
  const successUrl = new URL("/wallet?ok=1", req.url).toString();
  const cancelUrl = new URL("/shop?cancelled=1", req.url).toString();
  const checkout = await provider.createCheckoutSession({
    userId,
    packId: pack.id,
    amountMinor: BigInt(pack.priceMinor),
    currency: brand.currency.code,
    successUrl,
    cancelUrl,
  });

  // Persist a PENDING Deposit row keyed by provider ref so the webhook can find it.
  await prisma.deposit.create({
    data: {
      userId,
      packId: pack.id,
      amountMinor: BigInt(pack.priceMinor),
      creditMinor: BigInt(pack.creditMinor),
      provider: process.env.PAYMENT_PROVIDER ?? "stub",
      providerRef: checkout.providerRef,
      status: "PENDING",
    },
  });

  return NextResponse.redirect(checkout.redirectUrl, { status: 303 });
}

async function audit(actorId: string, action: "RG_LIMIT_BLOCKED_DEPOSIT", detail: object): Promise<void> {
  await prisma.auditLog.create({
    data: { action, actorId, subjectId: actorId, detailJson: detail as object },
  });
}

function shopError(req: NextRequest, message: string): NextResponse {
  return NextResponse.redirect(new URL(`/shop?error=${encodeURIComponent(message)}`, req.url), { status: 303 });
}
