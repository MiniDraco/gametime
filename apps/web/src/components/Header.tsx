import Link from "next/link";
import { brand } from "@gametime/branding";
import { BrandLogo } from "./BrandLogo";
import { auth } from "@/lib/auth";
import { signOutAction } from "@/lib/auth-actions";
import { getConfig } from "@/lib/config";

export async function Header({ balance }: { balance?: bigint }) {
  const [session, cfg] = await Promise.all([auth(), getConfig()]);
  const user = session?.user as { email?: string; role?: string } | undefined;

  return (
    <header className="border-b border-surface-3 bg-surface-1">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2">
          <BrandLogo className="h-8" />
          <span className="hidden font-display text-text-hi sm:inline">{cfg.siteName}</span>
        </Link>
        <nav className="flex items-center gap-6 text-sm text-text-mid">
          <Link href="/lobby" className="hover:text-text-hi">{brand.copy.lobby.title}</Link>
          <Link href="/shop" className="hover:text-text-hi">{brand.copy.shop.title}</Link>
          <Link href="/wallet" className="hover:text-text-hi">{brand.copy.lobby.walletLabel}</Link>
          <Link href="/history" className="hover:text-text-hi">History</Link>
          {balance !== undefined && (
            <span className="rounded-md bg-surface-2 px-3 py-1 font-mono text-text-hi">
              {brand.formatMoney(balance)}
            </span>
          )}
          {user ? (
            <div className="flex items-center gap-3">
              {(user.role === "ADMIN" || user.role === "OWNER") && (
                <Link href="/admin" className="rounded-md border border-info/40 px-2 py-1 text-xs uppercase text-info hover:bg-info/10">
                  Admin
                </Link>
              )}
              <Link href="/profile" className="hidden text-xs text-text-lo hover:text-text-hi md:inline">{user.email}</Link>
              <form action={signOutAction}>
                <button className="rounded-md border border-surface-4 px-2 py-1 text-xs hover:border-loss/50 hover:text-loss">
                  Sign out
                </button>
              </form>
            </div>
          ) : (
            <Link
              href="/login"
              className="rounded-md bg-brand-500 px-3 py-1.5 font-medium text-ink hover:bg-brand-400"
            >
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
