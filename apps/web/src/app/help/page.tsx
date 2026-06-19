/**
 * Built-in help / FAQ landing. The operator can also point `helpUrl` at an
 * external knowledge base — when set to anything other than "/help" the
 * footer link goes there directly. This page is the fallback.
 */
import Link from "next/link";
import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { getConfig } from "@/lib/config";

export default async function HelpPage() {
  const cfg = await getConfig();
  const faqs: Array<{ q: string; a: React.ReactNode }> = [
    {
      q: "How do I deposit?",
      a: <>Go to <Link className="underline" href="/shop">Shop</Link>, pick a chip pack, and you'll be redirected to the licensed payment provider. Your wallet is credited automatically when the payment confirms.</>,
    },
    {
      q: "When can I withdraw?",
      a: <>Once your identity is verified. Open <Link className="underline" href="/wallet/kyc">Identity</Link> to start KYC, then request a withdrawal at <Link className="underline" href="/wallet/withdraw">Wallet → Withdraw</Link>. Reviews typically take under 24 hours.</>,
    },
    {
      q: "Is the game fair?",
      a: <>Every hand publishes a cryptographic <em>commit</em> before dealing and reveals the seed after the hand ends. You can verify the shuffle on each hand's history page (<Link className="underline" href="/history">History</Link>).</>,
    },
    {
      q: "How do I set deposit limits or take a break?",
      a: <>Open <Link className="underline" href="/wallet/limits">Wallet → Play limits</Link>. Reductions are immediate; raises take effect after a {cfg.rgDefaults.cooloffIncreaseDelayHours}-hour cooling-off period.</>,
    },
    {
      q: "I think I'm gambling too much",
      a: <>Please reach out to <a className="underline" href={cfg.rg.helplineUrl} target="_blank" rel="noopener">{cfg.rg.helplineLabel}</a> — {cfg.rg.helplinePhone}. You can also self-exclude on the <Link className="underline" href="/wallet/limits">limits</Link> page.</>,
    },
    {
      q: "Where is play available?",
      a: <>{cfg.allowedCountries.length === 0 ? "Operator has not configured allowed countries yet." : `Currently: ${cfg.allowedCountries.join(", ")}.`}</>,
    },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        <h1 className="font-display text-3xl text-text-hi">Help</h1>
        <p className="mt-1 text-sm text-text-mid">
          Quick answers. For anything else, email <a className="underline" href={`mailto:${cfg.supportEmail}`}>{cfg.supportEmail}</a>.
        </p>

        <div className="mt-8 space-y-4">
          {faqs.map((f, i) => (
            <details key={i} className="rounded-lg border border-surface-3 bg-surface-1 p-4">
              <summary className="cursor-pointer font-medium text-text-hi">{f.q}</summary>
              <div className="mt-3 text-sm text-text-mid">{f.a}</div>
            </details>
          ))}
        </div>

        <p className="mt-12 text-xs text-text-lo">
          {cfg.rg.minAge}+ play only. Play within your means.{" "}
          <a className="underline" href={cfg.rg.helplineUrl} target="_blank" rel="noopener">{cfg.rg.helplineLabel}</a>
        </p>
      </main>
      <Footer />
    </div>
  );
}
