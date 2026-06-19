/**
 * Email-verification landing. Validates the `?t=…` token, marks the user's
 * email verified, and redirects to /lobby.
 */
import Link from "next/link";
import { redirect } from "next/navigation";
import { brand } from "@gametime/branding";
import { BrandLogo } from "@/components/BrandLogo";
import { prisma } from "@/lib/prisma";
import { consumeToken } from "@/lib/tokens";

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  if (!t) return shell("Invalid or missing token.");

  const result = await consumeToken({ kind: "verify", token: t });
  if (!result.ok) {
    const map = { not_found: "Invalid token.", expired: "Token expired — request a new one.", used: "Already used." };
    return shell(map[result.reason]);
  }
  await prisma.user.update({
    where: { id: result.userId },
    data: { emailVerified: new Date() },
  });
  redirect("/lobby?verified=1");
}

function shell(msg: string) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-0 px-4">
      <div className="max-w-md text-center">
        <BrandLogo className="mx-auto h-10" />
        <h1 className="mt-6 font-display text-2xl text-text-hi">Email verification</h1>
        <p className="mt-2 text-text-mid">{msg}</p>
        <p className="mt-6"><Link href="/profile" className="text-brand-400 underline">Request a new link</Link></p>
        <p className="mt-1 text-xs text-text-lo">{brand.config.licenseFooter}</p>
      </div>
    </div>
  );
}
