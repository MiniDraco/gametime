/**
 * KYC-provider webhook entry point. Verifies the signature with the operator's
 * configured provider, parses the event, and updates User.kycStatus.
 *
 * Idempotent: a repeated webhook for the same providerRef + kind is a no-op.
 */
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getKycProvider } from "@/lib/kyc";

export async function POST(req: NextRequest) {
  let event;
  try {
    const provider = await getKycProvider();
    const rawBody = await req.text();
    const signature = req.headers.get("x-signature") ?? "";
    event = await provider.verifyWebhook({ rawBody, signature });
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }

  const user = await prisma.user.findFirst({
    where: { kycProviderId: event.providerRef },
    select: { id: true, kycStatus: true },
  });
  if (!user) return NextResponse.json({ ok: true, ignored: "unknown applicant" });

  switch (event.kind) {
    case "kyc.verified": {
      if (user.kycStatus === "VERIFIED") return NextResponse.json({ ok: true, deduped: true });
      await prisma.user.update({
        where: { id: user.id },
        data: { kycStatus: "VERIFIED", kycCheckedAt: new Date() },
      });
      await prisma.auditLog.create({
        data: { action: "USER_KYC_VERIFIED", subjectId: user.id, detailJson: { level: event.level } },
      });
      return NextResponse.json({ ok: true });
    }
    case "kyc.rejected": {
      await prisma.user.update({
        where: { id: user.id },
        data: { kycStatus: "REJECTED", kycCheckedAt: new Date() },
      });
      await prisma.auditLog.create({
        data: { action: "USER_KYC_REJECTED", subjectId: user.id, detailJson: { reason: event.reason } },
      });
      return NextResponse.json({ ok: true });
    }
    case "kyc.pending_documents": {
      await prisma.user.update({
        where: { id: user.id },
        data: { kycStatus: "PENDING", kycCheckedAt: new Date() },
      });
      await prisma.auditLog.create({
        data: { action: "USER_KYC_SUBMITTED", subjectId: user.id },
      });
      return NextResponse.json({ ok: true });
    }
  }
}
