import Link from "next/link";
import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { getConfig } from "@/lib/config";

export default async function HomePage() {
  const cfg = await getConfig();
  const enabled = brand.games.filter((g) => cfg.gameEnabled[g.id] ?? g.enabled);
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex-1">
        <section className="bg-gradient-to-b from-surface-1 to-surface-0 py-24">
          <div className="mx-auto max-w-5xl px-4 text-center">
            <h1 className="font-display text-6xl tracking-wide text-text-hi md:text-8xl">
              {brand.copy.marketing.heroTitle}
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg text-text-mid">
              {cfg.tagline || brand.copy.marketing.heroSubtitle}
            </p>
            <div className="mt-10 flex justify-center gap-4">
              <Link
                href="/lobby"
                className="rounded-lg bg-brand-500 px-8 py-3 font-medium text-ink shadow-glow hover:bg-brand-400"
              >
                {brand.copy.marketing.ctaPrimary}
              </Link>
              <Link
                href="#how-it-works"
                className="rounded-lg border border-surface-4 px-8 py-3 text-text-hi hover:border-brand-500"
              >
                {brand.copy.marketing.ctaSecondary}
              </Link>
            </div>
          </div>
        </section>

        <section className="py-16">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 md:grid-cols-3 lg:grid-cols-5">
            {enabled.map((g) => (
              <Link
                key={g.id}
                href={`/play/${g.id}`}
                className="group rounded-lg border border-surface-3 bg-surface-1 p-6 transition hover:border-brand-500 hover:shadow-glow"
              >
                <div className="mb-3 text-xs uppercase tracking-wider text-text-lo">{g.kind}</div>
                <div className="mb-1 font-display text-2xl text-text-hi">{g.label}</div>
                <div className="text-sm text-text-mid">{g.blurb}</div>
              </Link>
            ))}
          </div>
        </section>

        <section id="how-it-works" className="bg-surface-1 py-16">
          <div className="mx-auto max-w-4xl px-4">
            <h2 className="mb-8 text-center font-display text-3xl text-text-hi">Why play here</h2>
            <ul className="grid gap-4 md:grid-cols-2">
              {brand.copy.marketing.featureBullets.map((b) => (
                <li key={b} className="flex gap-3 rounded-md border border-surface-3 bg-surface-2 p-4">
                  <span className="mt-1 h-2 w-2 rounded-full bg-brand-500" />
                  <span className="text-text-mid">{b}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
