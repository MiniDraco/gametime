/**
 * KYC kickoff. Calls the licensed KYC provider for a hosted-document-upload
 * URL and renders a button linking the user out to it. The provider returns
 * to `/wallet/kyc` after submission; the actual VERIFIED state flips when
 * the provider's webhook lands at /api/kyc/callback (operator-implemented).
 */
import Link from "next/link";
import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { auth, requireUser, userIdFromSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getKycProvider } from "@/lib/kyc";

export default async function KycPage() {
  await requireUser();
  const session = await auth();
  const userId = userIdFromSession(session)!;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { kycStatus: true, kycProviderId: true, email: true, countryCode: true, dateOfBirth: true },
  });

  let verifyUrl: string | null = null;
  if (user && user.kycStatus !== "VERIFIED") {
    try {
      const provider = await getKycProvider();
      const ref = user.kycProviderId
        ?? (await provider.createApplicant({
          userId,
          email: user.email,
          countryCode: user.countryCode,
          dateOfBirth: user.dateOfBirth,
        })).providerRef;

      if (!user.kycProviderId) {
        await prisma.user.update({ where: { id: userId }, data: { kycProviderId: ref } });
      }

      const link = await provider.getVerificationUrl({
        providerRef: ref,
        level: "full",
        returnUrl: `${process.env.APP_URL ?? "http://localhost:3000"}/wallet/kyc`,
      });
      verifyUrl = link.url;
    } catch {
      verifyUrl = null;
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-10">
        <h1 className="font-display text-3xl text-text-hi">Identity verification</h1>
        <p className="mt-2 text-sm text-text-mid">
          To deposit and withdraw, we're required by law to verify your identity. The check is handled by our licensed KYC provider; we don't see your documents.
        </p>

        <div className="mt-6 rounded-lg border border-surface-3 bg-surface-1 p-5">
          <div className="text-xs uppercase tracking-wider text-text-lo">Status</div>
          <div className={`mt-1 font-display text-xl ${
            user?.kycStatus === "VERIFIED" ? "text-win" :
            user?.kycStatus === "REJECTED" ? "text-loss" : "text-warn"
          }`}>
            {user?.kycStatus ?? "UNKNOWN"}
          </div>

          {user?.kycStatus === "VERIFIED" ? (
            <div className="mt-4 text-sm text-text-mid">
              You're all set. <Link href="/wallet" className="text-brand-400 underline">Back to wallet</Link>.
            </div>
          ) : user?.kycStatus === "PENDING" ? (
            <div className="mt-4 text-sm text-text-mid">
              We're reviewing your documents. You'll get an email when there's an update.
            </div>
          ) : verifyUrl ? (
            <a
              href={verifyUrl}
              target="_blank"
              rel="noopener"
              className="mt-4 inline-block rounded-md bg-brand-500 px-5 py-2 font-medium text-ink hover:bg-brand-400"
            >
              Verify identity
            </a>
          ) : (
            <div className="mt-4 text-sm text-text-mid">
              Verification is temporarily unavailable. Please try again shortly or contact support.
            </div>
          )}
        </div>

        <p className="mt-6 text-xs text-text-lo">
          Provider: {process.env.KYC_PROVIDER ?? "stub"} · Questions? <a href={`mailto:${brand.config.support.email}`} className="underline">{brand.config.support.email}</a>
        </p>
      </main>
      <Footer />
    </div>
  );
}
