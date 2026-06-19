/**
 * Password-reset landing. Validates the `?t=…` token, lets the user choose a
 * new password, then redirects to /login.
 */
import { redirect } from "next/navigation";
import { brand } from "@gametime/branding";
import { BrandLogo } from "@/components/BrandLogo";
import { resetPasswordAction } from "@/lib/account-actions";
import { prisma } from "@/lib/prisma";
import { createHash } from "node:crypto";

export default async function ResetPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const t = sp.t;
  if (!t) return shell("Invalid or missing token.");

  // Pre-check (don't consume) to render a friendly error.
  const tokenHash = createHash("sha256").update(t).digest("hex");
  const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
  if (!row || row.usedAt || row.expiresAt < new Date()) {
    return shell("This link is invalid or has expired.");
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-0 px-4">
      <div className="w-full max-w-sm rounded-lg border border-surface-3 bg-surface-1 p-8 shadow-card">
        <div className="mb-6 flex justify-center"><BrandLogo className="h-10" /></div>
        <h1 className="text-center font-display text-2xl text-text-hi">Choose new password</h1>

        {sp.error && (
          <div className="mt-4 rounded-md border border-loss/40 bg-loss/10 p-3 text-sm text-loss">{sp.error}</div>
        )}

        <form action={resetPasswordAction} className="mt-6 space-y-4">
          <input type="hidden" name="token" value={t} />
          <label className="block">
            <span className="mb-1 block text-sm text-text-mid">New password</span>
            <input type="password" name="password" required minLength={10} autoComplete="new-password"
              className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none" />
          </label>
          <button type="submit" className="w-full rounded-md bg-brand-500 py-2 font-medium text-ink hover:bg-brand-400">
            Save password
          </button>
        </form>
        <p className="mt-4 text-center text-xs text-text-lo">{brand.config.licenseFooter}</p>
      </div>
    </div>
  );
}

function shell(msg: string) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-0 px-4">
      <div className="max-w-md text-center">
        <BrandLogo className="mx-auto h-10" />
        <h1 className="mt-6 font-display text-2xl text-text-hi">Reset password</h1>
        <p className="mt-2 text-text-mid">{msg}</p>
        <p className="mt-6"><a href="/forgot-password" className="text-brand-400 underline">Request a new link</a></p>
      </div>
    </div>
  );
}
