/**
 * 2FA enrolment + management. Three states:
 *   - Disabled  → button to start enrolment (shows secret + URI + codes)
 *   - Enrolling → confirm with a TOTP code; once verified, enabledAt is set
 *   - Enabled   → option to disable
 *
 * The QR code is rendered server-side as an inline SVG to avoid a client-only
 * QR library; any TOTP authenticator app can also scan the URI text.
 */
import { redirect } from "next/navigation";
import Link from "next/link";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { auth, requireUser, userIdFromSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { start2faAction, confirm2faAction, disable2faAction } from "@/lib/two-factor-actions";
import { generateQrSvg } from "@/lib/qr";

export default async function TwoFactorPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  await requireUser();
  const session = await auth();
  const userId = userIdFromSession(session)!;
  const sp = await searchParams;

  const row = await prisma.twoFactorSecret.findUnique({
    where: { userId },
    select: { enabledAt: true },
  });

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10">
        <Link href="/profile" className="text-sm text-text-mid hover:text-text-hi">← Account</Link>
        <h1 className="mt-2 font-display text-3xl text-text-hi">Two-factor authentication</h1>
        <p className="mt-1 text-sm text-text-mid">
          Strongly recommended for ADMIN/OWNER accounts. Once enabled, you'll need a 6-digit code from your authenticator app at every sign-in.
        </p>

        {sp.ok && <Banner kind="ok">{sp.ok.replace(/\+/g, " ")}</Banner>}
        {sp.error && <Banner kind="err">{sp.error.replace(/\+/g, " ")}</Banner>}

        {!row ? (
          <section className="mt-6 rounded-lg border border-surface-3 bg-surface-1 p-6">
            <p className="text-sm text-text-mid">2FA is not configured on this account.</p>
            <form action={start2faAction} className="mt-4">
              <button className="rounded-md bg-brand-500 px-5 py-2 font-medium text-ink hover:bg-brand-400">
                Start 2FA setup
              </button>
            </form>
          </section>
        ) : !row.enabledAt ? (
          <EnrolmentStep userId={userId} />
        ) : (
          <section className="mt-6 rounded-lg border border-win/40 bg-win/5 p-6">
            <div className="text-xs uppercase tracking-wider text-win">Enabled</div>
            <p className="mt-1 text-sm text-text-mid">2FA is required at sign-in.</p>

            <details className="mt-4 rounded-md border border-loss/30 bg-loss/5 p-4">
              <summary className="cursor-pointer text-sm text-loss">Disable 2FA</summary>
              <form action={disable2faAction} className="mt-3 grid gap-3 md:grid-cols-3">
                <label className="block">
                  <span className="mb-1 block text-xs text-text-lo">Current password</span>
                  <input
                    type="password" name="password" required autoComplete="current-password"
                    className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-text-lo">Current 2FA / recovery code</span>
                  <input
                    type="text" name="code" maxLength={16} required autoComplete="one-time-code"
                    placeholder="123456 or recovery"
                    className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 font-mono tracking-widest text-text-hi focus:border-brand-500 focus:outline-none"
                  />
                </label>
                <div className="flex items-end">
                  <button className="rounded-md border border-loss/40 px-4 py-2 text-sm text-loss hover:bg-loss/10">
                    Disable 2FA
                  </button>
                </div>
              </form>
              <p className="mt-2 text-xs text-text-lo">
                Both your password and a current TOTP/recovery code are required.
              </p>
            </details>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}

async function EnrolmentStep({ userId }: { userId: string }) {
  // Re-issue the URI by reading the encrypted secret. We never decrypt it
  // outside of two-factor.ts; instead, we generated the URI when the user
  // pressed "Start" and stashed it in the URL via a server action redirect.
  // For simplicity here we re-derive the URI on demand.
  const cookieStore = await import("next/headers").then((m) => m.cookies());
  const stash = cookieStore.get("2fa_enrolment_uri")?.value;
  const codesStash = cookieStore.get("2fa_recovery_codes")?.value;
  if (!stash) {
    return (
      <section className="mt-6 rounded-lg border border-warn/40 bg-warn/5 p-6 text-sm text-warn">
        Enrolment session expired. Restart the setup.
      </section>
    );
  }

  return (
    <section className="mt-6 space-y-4 rounded-lg border border-surface-3 bg-surface-1 p-6">
      <div>
        <h2 className="text-sm uppercase tracking-wider text-text-lo">1. Scan the QR with your authenticator</h2>
        <div className="mt-3 inline-block rounded bg-white p-3" dangerouslySetInnerHTML={{ __html: generateQrSvg(stash) }} />
        <p className="mt-2 break-all font-mono text-xs text-text-lo">{stash}</p>
      </div>
      {codesStash && (
        <div>
          <h2 className="text-sm uppercase tracking-wider text-text-lo">2. Save your recovery codes</h2>
          <p className="text-xs text-text-mid">Store these somewhere safe. Each code works once if you lose your authenticator.</p>
          <pre className="mt-2 grid grid-cols-2 gap-1 rounded-md border border-surface-3 bg-surface-2 p-3 font-mono text-sm text-text-hi md:grid-cols-3">
            {codesStash.split(",").map((c) => <span key={c}>{c}</span>)}
          </pre>
        </div>
      )}
      <form action={confirm2faAction} className="space-y-3">
        <h2 className="text-sm uppercase tracking-wider text-text-lo">3. Confirm with a 6-digit code</h2>
        <input
          name="code" type="text" inputMode="numeric" pattern="\d{6}" maxLength={6} required
          autoComplete="one-time-code"
          className="w-32 rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-center font-mono text-xl tracking-widest text-text-hi focus:border-brand-500 focus:outline-none"
          placeholder="123456"
        />
        <button className="rounded-md bg-brand-500 px-5 py-2 font-medium text-ink hover:bg-brand-400">
          Enable 2FA
        </button>
      </form>
    </section>
  );
}

function Banner({ kind, children }: { kind: "ok" | "err"; children: React.ReactNode }) {
  const cls = kind === "ok" ? "border-win/40 bg-win/10 text-win" : "border-loss/40 bg-loss/10 text-loss";
  return <div className={`mt-4 rounded-md border p-3 text-sm ${cls}`}>{children}</div>;
}
