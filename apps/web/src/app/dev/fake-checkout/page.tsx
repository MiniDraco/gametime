/**
 * Dev-only fake checkout. The StubPaymentProvider redirects here when an
 * operator runs without a licensed processor. The page lets the developer
 * "approve" or "fail" the deposit, simulating the provider's webhook
 * locally — handy for end-to-end testing of the deposit / RG / wallet loop.
 *
 * Refuses to render in production.
 */
import { notFound } from "next/navigation";
import Link from "next/link";
import { brand } from "@gametime/branding";
import { fakeCheckoutResolveAction } from "@/lib/dev-actions";

export default async function FakeCheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ providerRef?: string; amount?: string; pack?: string }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const sp = await searchParams;
  const providerRef = sp.providerRef ?? "";
  const amountMinor = BigInt(sp.amount ?? "0");
  const packId = sp.pack ?? "";

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-0 px-4">
      <div className="w-full max-w-md rounded-lg border border-warn/40 bg-surface-1 p-6 shadow-card">
        <div className="text-xs uppercase tracking-wider text-warn">Dev sandbox</div>
        <h1 className="mt-1 font-display text-2xl text-text-hi">Simulated checkout</h1>
        <p className="mt-2 text-sm text-text-mid">
          This page exists only when the stub payment provider is selected. It simulates the licensed
          processor's redirect + webhook so deposit flows can be tested locally.
        </p>

        <dl className="mt-4 space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-text-mid">Provider ref</dt><dd className="font-mono text-text-hi">{providerRef.slice(0, 24)}…</dd></div>
          <div className="flex justify-between"><dt className="text-text-mid">Pack</dt><dd className="font-mono text-text-hi">{packId}</dd></div>
          <div className="flex justify-between"><dt className="text-text-mid">Charge</dt><dd className="font-mono text-text-hi">{brand.formatMoney(amountMinor)}</dd></div>
        </dl>

        <div className="mt-6 flex gap-2">
          <form action={fakeCheckoutResolveAction}>
            <input type="hidden" name="providerRef" value={providerRef} />
            <input type="hidden" name="kind" value="captured" />
            <button className="rounded-md bg-win/20 px-4 py-2 text-win ring-1 ring-win/40 hover:bg-win/30">
              Approve & credit
            </button>
          </form>
          <form action={fakeCheckoutResolveAction}>
            <input type="hidden" name="providerRef" value={providerRef} />
            <input type="hidden" name="kind" value="failed" />
            <button className="rounded-md bg-loss/20 px-4 py-2 text-loss ring-1 ring-loss/40 hover:bg-loss/30">
              Decline
            </button>
          </form>
          <Link href="/shop" className="rounded-md border border-surface-4 px-4 py-2 text-text-mid hover:border-brand-500">
            Cancel
          </Link>
        </div>
      </div>
    </div>
  );
}
