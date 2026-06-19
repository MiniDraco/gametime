import { BrandLogo } from "@/components/BrandLogo";
import { requestPasswordResetAction } from "@/lib/account-actions";

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const sp = await searchParams;
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-0 px-4">
      <div className="w-full max-w-sm rounded-lg border border-surface-3 bg-surface-1 p-8 shadow-card">
        <div className="mb-6 flex justify-center"><BrandLogo className="h-10" /></div>
        <h1 className="text-center font-display text-2xl text-text-hi">Reset password</h1>
        <p className="mt-1 text-center text-sm text-text-mid">We'll email you a link.</p>

        {sp.ok === "1" && (
          <div className="mt-4 rounded-md border border-win/40 bg-win/10 p-3 text-sm text-win">
            If an account exists for that email, a reset link is on its way.
          </div>
        )}
        {sp.error && (
          <div className="mt-4 rounded-md border border-loss/40 bg-loss/10 p-3 text-sm text-loss">{sp.error}</div>
        )}

        <form action={requestPasswordResetAction} className="mt-6 space-y-4">
          <label className="block">
            <span className="mb-1 block text-sm text-text-mid">Email</span>
            <input type="email" name="email" required autoComplete="email"
              className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none" />
          </label>
          <button type="submit" className="w-full rounded-md bg-brand-500 py-2 font-medium text-ink hover:bg-brand-400">
            Send reset link
          </button>
        </form>

        <div className="mt-4 text-center text-sm text-text-mid">
          <a href="/login" className="text-brand-400 hover:underline">Back to sign in</a>
        </div>
      </div>
    </div>
  );
}
