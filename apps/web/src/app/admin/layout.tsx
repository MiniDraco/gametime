import Link from "next/link";
import { brand } from "@gametime/branding";
import { BrandLogo } from "@/components/BrandLogo";
import { requireAdmin } from "@/lib/auth";

/**
 * Admin pages are role-gated — non-admin users get a 403 from requireAdmin().
 * Layout is intentionally separate from the player layout: no marketing chrome,
 * dense info layout, and every action writes an AuditLog row server-side.
 */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAdmin();
  return (
    <div className="flex min-h-screen bg-surface-0">
      <aside className="w-56 shrink-0 border-r border-surface-3 bg-surface-1">
        <div className="border-b border-surface-3 p-4">
          <BrandLogo variant="mark" className="h-8" />
          <div className="mt-2 text-xs uppercase tracking-wider text-text-lo">Admin</div>
        </div>
        <nav className="p-2 text-sm">
          <NavLink href="/admin">Overview</NavLink>
          <NavLink href="/admin/users">Users</NavLink>
          <NavLink href="/admin/transactions">Transactions</NavLink>
          <NavLink href="/admin/withdrawals">Withdrawal review</NavLink>
          <NavLink href="/admin/tables">Tables</NavLink>
          <NavLink href="/admin/slots">Slots</NavLink>
          <NavLink href="/admin/audit">Audit log</NavLink>
          <NavLink href="/admin/rg">Responsible-play breaches</NavLink>
          <NavLink href="/admin/config">⚙ Config</NavLink>
        </nav>
        <div className="mt-auto p-4 text-xs text-text-lo">
          {brand.config.siteName} · {brand.config.internal.operatorId}
        </div>
      </aside>
      <main className="flex-1 p-6">{children}</main>
    </div>
  );
}

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="block rounded-md px-3 py-2 text-text-mid hover:bg-surface-2 hover:text-text-hi"
    >
      {children}
    </Link>
  );
}
