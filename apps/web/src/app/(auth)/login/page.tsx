import { brand } from "@gametime/branding";
import { BrandLogo } from "@/components/BrandLogo";
import { signInAction } from "@/lib/auth-actions";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string; registered?: string }>;
}) {
  const sp = await searchParams;
  const error = sp.error;
  const justRegistered = sp.registered === "1";

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-0 px-4">
      <div className="w-full max-w-sm rounded-lg border border-surface-3 bg-surface-1 p-8 shadow-card">
        <div className="mb-6 flex justify-center">
          <BrandLogo className="h-10" />
        </div>
        <h1 className="text-center font-display text-2xl text-text-hi">{brand.copy.auth.loginTitle}</h1>
        <p className="mt-1 text-center text-sm text-text-mid">{brand.copy.auth.loginSubtitle}</p>

        {justRegistered && (
          <div className="mt-4 rounded-md border border-win/40 bg-win/10 p-3 text-sm text-win">
            Account created. Please sign in.
          </div>
        )}
        {error === "2fa_required" ? (
          <div className="mt-4 rounded-md border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
            2FA code required. Enter your 6-digit code below and try again.
          </div>
        ) : error === "too+many+attempts" ? (
          <div className="mt-4 rounded-md border border-loss/40 bg-loss/10 p-3 text-sm text-loss">
            Too many sign-in attempts. Try again in a moment.
          </div>
        ) : error ? (
          <div className="mt-4 rounded-md border border-loss/40 bg-loss/10 p-3 text-sm text-loss">
            Sign-in failed. Check your email and password.
          </div>
        ) : null}

        <form action={signInAction} className="mt-6 space-y-4">
          <input type="hidden" name="next" value={sp.next ?? "/lobby"} />
          <label className="block">
            <span className="mb-1 block text-sm text-text-mid">Email</span>
            <input
              type="email" name="email" required autoComplete="email"
              className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-text-mid">Password</span>
            <input
              type="password" name="password" required autoComplete="current-password"
              className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-text-mid">2FA code (if enabled)</span>
            <input
              type="text" name="totp" inputMode="numeric" pattern="\d{6}" maxLength={8}
              autoComplete="one-time-code" placeholder="123456"
              className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 font-mono tracking-widest text-text-hi focus:border-brand-500 focus:outline-none"
            />
            <span className="mt-1 block text-xs text-text-lo">Leave blank if 2FA isn't enabled on your account.</span>
          </label>
          <button type="submit" className="w-full rounded-md bg-brand-500 py-2 font-medium text-ink hover:bg-brand-400">
            Sign in
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between text-sm text-text-mid">
          <a href="/forgot-password" className="text-brand-400 hover:underline">Forgot password?</a>
          <a href="/register" className="text-brand-400 hover:underline">Create account</a>
        </div>
      </div>
    </div>
  );
}
