import { redirect } from "next/navigation";
import { setupAllowed } from "@/lib/setup-guard";
import { BrandLogo } from "@/components/BrandLogo";
import Link from "next/link";

export default async function SetupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const allowed = await setupAllowed();
  if (!allowed) redirect("/login");

  return (
    <div className="flex min-h-screen flex-col bg-surface-0">
      <header className="border-b border-surface-3 bg-surface-1">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4">
          <Link href="/setup" className="flex items-center gap-2">
            <BrandLogo className="h-8" />
          </Link>
          <span className="rounded bg-brand-500/20 px-2 py-1 text-xs uppercase tracking-wider text-brand-300">
            First-run setup
          </span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">{children}</main>
      <footer className="border-t border-surface-3 bg-surface-1 py-4 text-center text-xs text-text-lo">
        Configure once, click <span className="text-brand-300">Bake</span>, then sign in as the operator.
      </footer>
    </div>
  );
}
