/**
 * Account profile. Display name, password, email verification status,
 * 2FA enrolment for admins.
 *
 * Each form posts an independent server action so a partial change doesn't
 * disturb the rest of the page.
 */
import Link from "next/link";
import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { auth, requireUser, userIdFromSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  updateDisplayNameAction,
  changePasswordAction,
  resendVerificationAction,
} from "@/lib/account-actions";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  await requireUser();
  const session = await auth();
  const userId = userIdFromSession(session)!;
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      email: true, emailVerified: true, displayName: true,
      role: true, kycStatus: true, status: true,
      twoFactor: { select: { enabledAt: true } },
    },
  });
  const sp = await searchParams;
  const isAdmin = user.role === "ADMIN" || user.role === "OWNER";

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        <h1 className="font-display text-3xl text-text-hi">Account</h1>

        {sp.ok && <Banner kind="ok">{sp.ok.replace(/\+/g, " ")}</Banner>}
        {sp.error && <Banner kind="err">{sp.error.replace(/\+/g, " ")}</Banner>}

        {/* SUMMARY ----------------------------------------------------------- */}
        <section className="mt-6 rounded-lg border border-surface-3 bg-surface-1 p-5">
          <h2 className="text-sm uppercase tracking-wider text-text-lo">Summary</h2>
          <dl className="mt-3 grid gap-2 text-sm md:grid-cols-2">
            <Row label="Email" value={user.email} extra={
              user.emailVerified ? <span className="text-win">verified</span> : <span className="text-warn">unverified</span>
            } />
            <Row label="Display name" value={user.displayName ?? "—"} />
            <Row label="Role" value={user.role} />
            <Row label="KYC" value={user.kycStatus} extra={
              user.kycStatus !== "VERIFIED" && <Link href="/wallet/kyc" className="text-brand-400 underline">verify</Link>
            } />
            <Row label="Status" value={user.status} />
            {isAdmin && (
              <Row label="2FA" value={user.twoFactor?.enabledAt ? "enabled" : "disabled"} extra={
                <Link href="/profile/2fa" className="text-brand-400 underline">manage</Link>
              } />
            )}
          </dl>
        </section>

        {/* DISPLAY NAME ----------------------------------------------------- */}
        <section className="mt-6 rounded-lg border border-surface-3 bg-surface-1 p-5">
          <h2 className="text-sm uppercase tracking-wider text-text-lo">Display name</h2>
          <form action={updateDisplayNameAction} className="mt-3 flex gap-2">
            <input
              type="text" name="displayName" defaultValue={user.displayName ?? ""}
              minLength={2} maxLength={20} pattern="[A-Za-z0-9_]+"
              required
              className="flex-1 rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
            />
            <button className="rounded-md bg-brand-500 px-4 py-2 font-medium text-ink hover:bg-brand-400">Save</button>
          </form>
          <p className="mt-1 text-xs text-text-lo">2–20 characters. Letters, digits, and underscore only.</p>
        </section>

        {/* EMAIL VERIFICATION ---------------------------------------------- */}
        {!user.emailVerified && (
          <section className="mt-6 rounded-lg border border-warn/40 bg-warn/5 p-5">
            <h2 className="text-sm uppercase tracking-wider text-warn">Verify your email</h2>
            <p className="mt-2 text-sm text-text-mid">
              We need to verify your email before some features can be used. Check your inbox for the verification link, or send a new one:
            </p>
            <form action={resendVerificationAction} className="mt-3">
              <button className="rounded-md border border-warn/40 px-4 py-2 text-sm text-warn hover:bg-warn/10">
                Send verification email
              </button>
            </form>
          </section>
        )}

        {/* CHANGE PASSWORD -------------------------------------------------- */}
        <section className="mt-6 rounded-lg border border-surface-3 bg-surface-1 p-5">
          <h2 className="text-sm uppercase tracking-wider text-text-lo">Change password</h2>
          <form action={changePasswordAction} className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs text-text-lo">Current password</span>
              <input type="password" name="currentPassword" required autoComplete="current-password"
                className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-text-lo">New password</span>
              <input type="password" name="newPassword" required minLength={10} autoComplete="new-password"
                className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none" />
            </label>
            <div className="md:col-span-2 flex justify-end">
              <button className="rounded-md bg-brand-500 px-4 py-2 font-medium text-ink hover:bg-brand-400">Update password</button>
            </div>
          </form>
        </section>

        <p className="mt-10 text-center text-xs text-text-lo">
          Need help? <a className="underline" href={`mailto:${brand.config.support.email}`}>{brand.config.support.email}</a>
        </p>
      </main>
      <Footer />
    </div>
  );
}

function Row({ label, value, extra }: { label: string; value: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-surface-3 py-1.5 last:border-b-0">
      <dt className="text-text-mid">{label}</dt>
      <dd className="text-right text-text-hi">{value}{extra && <span className="ml-2 text-xs">{extra}</span>}</dd>
    </div>
  );
}
function Banner({ kind, children }: { kind: "ok" | "err"; children: React.ReactNode }) {
  const cls = kind === "ok" ? "border-win/40 bg-win/10 text-win" : "border-loss/40 bg-loss/10 text-loss";
  return <div className={`mt-4 rounded-md border p-3 text-sm ${cls}`}>{children}</div>;
}
