import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; cancelled?: string }>;
}) {
  const sp = await searchParams;
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10">
        <h1 className="font-display text-4xl text-text-hi">{brand.copy.shop.title}</h1>
        <p className="mt-2 text-text-mid">{brand.copy.shop.subtitle}</p>

        {sp.error && (
          <div className="mt-4 rounded-md border border-loss/40 bg-loss/10 p-3 text-sm text-loss">
            {sp.error}{" "}
            <a href="/wallet/limits" className="underline">Manage limits</a>
          </div>
        )}
        {sp.cancelled === "1" && (
          <div className="mt-4 rounded-md border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
            Checkout cancelled. No charge was made.
          </div>
        )}

        <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {brand.currency.packs.map((p) => (
            <div
              key={p.id}
              className={`rounded-lg border p-6 ${
                p.featured
                  ? "border-brand-500 bg-surface-1 shadow-glow"
                  : "border-surface-3 bg-surface-1"
              }`}
            >
              <div className="mb-1 font-display text-2xl text-text-hi">{p.label}</div>
              <div className="font-mono text-3xl text-text-hi">
                {brand.formatMoney(p.priceMinor)}
              </div>
              <div className="mt-1 text-sm text-text-mid">
                Credit: <span className="text-text-hi">{brand.formatMoney(p.creditMinor)}</span>
                {p.bonusLabel && (
                  <span className="ml-2 rounded bg-win/20 px-2 py-0.5 text-xs text-win">
                    {p.bonusLabel}
                  </span>
                )}
              </div>
              <form action="/api/checkout" method="post" className="mt-4">
                <input type="hidden" name="packId" value={p.id} />
                <button
                  type="submit"
                  className="w-full rounded-md bg-brand-500 py-2 font-medium text-ink hover:bg-brand-400"
                >
                  {brand.copy.shop.packCardCta}
                </button>
              </form>
            </div>
          ))}
        </div>

        <p className="mt-8 max-w-2xl text-xs text-text-lo">{brand.copy.shop.legalNote}</p>
      </main>
      <Footer />
    </div>
  );
}
