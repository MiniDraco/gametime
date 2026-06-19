import { brand } from "@gametime/branding";
import { BrandLogo } from "@/components/BrandLogo";
import { registerAction } from "@/lib/auth-actions";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const sp = await searchParams;
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-0 px-4">
      <div className="w-full max-w-sm rounded-lg border border-surface-3 bg-surface-1 p-8 shadow-card">
        <div className="mb-6 flex justify-center">
          <BrandLogo className="h-10" />
        </div>
        <h1 className="text-center font-display text-2xl text-text-hi">
          {brand.copy.auth.registerTitle}
        </h1>
        <p className="mt-1 text-center text-sm text-text-mid">
          {brand.copy.auth.registerSubtitle}
        </p>

        {sp.error && (
          <div className="mt-4 rounded-md border border-loss/40 bg-loss/10 p-3 text-sm text-loss">
            {sp.error}
          </div>
        )}

        <form action={registerAction} className="mt-6 space-y-4">
          <label className="block">
            <span className="mb-1 block text-sm text-text-mid">Email</span>
            <input
              type="email"
              name="email"
              required
              className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-text-mid">Display name</span>
            <input
              type="text"
              name="displayName"
              required
              minLength={2}
              maxLength={20}
              pattern="[A-Za-z0-9_]+"
              placeholder="how you'll appear at the table"
              className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-text-mid">Password</span>
            <input
              type="password"
              name="password"
              required
              minLength={10}
              className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-text-mid">Date of birth</span>
            <input
              type="date"
              name="dob"
              required
              className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-text-mid">Country</span>
            <input
              type="text"
              name="country"
              placeholder="ISO code, e.g. GB"
              maxLength={2}
              required
              className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 uppercase text-text-hi focus:border-brand-500 focus:outline-none"
            />
          </label>
          <label className="flex items-start gap-2 text-sm text-text-mid">
            <input type="checkbox" name="age_ack" required className="mt-1" />
            <span>{brand.copy.auth.ageGateLabel}</span>
          </label>
          <label className="flex items-start gap-2 text-sm text-text-mid">
            <input type="checkbox" name="terms" required className="mt-1" />
            <span>{brand.copy.auth.termsAcceptLabel}</span>
          </label>
          <button
            type="submit"
            className="w-full rounded-md bg-brand-500 py-2 font-medium text-ink hover:bg-brand-400"
          >
            Create account
          </button>
        </form>
      </div>
    </div>
  );
}
