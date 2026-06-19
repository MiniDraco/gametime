/**
 * Legal pages: Terms, Privacy, Responsible Play, AML.
 *
 * Source of truth is `branding/copy.ts > legal.*`. The placeholders ship with
 * an explicit "[OPERATOR: insert reviewed ... here]" marker — the operator's
 * counsel must replace them before launch.
 *
 * The page also surfaces the licence text and operator legal name from
 * runtime config, so a placeholder body still renders with the correct
 * regulator footer.
 */
import { notFound } from "next/navigation";
import Link from "next/link";
import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { getConfig } from "@/lib/config";

const DOCS = {
  terms: {
    title: brand.copy.legal.termsTitle,
    body: brand.copy.legal.termsPlaceholder,
  },
  privacy: {
    title: brand.copy.legal.privacyTitle,
    body: brand.copy.legal.privacyPlaceholder,
  },
  responsible: {
    title: brand.copy.legal.responsibleTitle,
    body: brand.copy.legal.responsiblePlaceholder,
  },
  aml: {
    title: brand.copy.legal.amlTitle,
    body: brand.copy.legal.amlPlaceholder,
  },
} as const;

export default async function LegalPage({
  params,
}: {
  params: Promise<{ doc: string }>;
}) {
  const { doc } = await params;
  const entry = (DOCS as Record<string, { title: string; body: string } | undefined>)[doc];
  if (!entry) notFound();
  const cfg = await getConfig();

  const isPlaceholder = entry.body.startsWith("[OPERATOR:");

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        <Link href="/" className="text-sm text-text-mid hover:text-text-hi">← Home</Link>
        <h1 className="mt-2 font-display text-3xl text-text-hi">{entry.title}</h1>

        {isPlaceholder && (
          <div className="mt-4 rounded-md border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
            <strong>Placeholder:</strong> the operator's counsel must replace this text in
            <code className="mx-1 rounded bg-surface-3 px-1">branding/src/copy.ts &gt; legal.{doc}Placeholder</code>
            before launch. The site cannot legally operate with this placeholder visible.
          </div>
        )}

        <article className="prose prose-invert mt-6 max-w-none whitespace-pre-wrap text-text-mid">
          {entry.body}
        </article>

        <hr className="my-10 border-surface-3" />

        <div className="text-xs text-text-lo">
          <div>{cfg.licenseFooter}</div>
          <div className="mt-1">© {new Date().getFullYear()} {cfg.legalName}. All rights reserved.</div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
