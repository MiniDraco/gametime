/**
 * Single-hand detail. Shows pot, rake, dealt cards (if revealed), event log,
 * and the seedCommit/seedReveal pair so the player can verify the shuffle.
 *
 * Provable-fair check: HMAC-SHA256(seedReveal, RNG_SEED_HMAC_KEY) === seedCommit.
 * The page exposes the values so the user (or an auditor) can recompute.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { auth, requireUser, userIdFromSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export default async function HandDetailPage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  await requireUser();
  const session = await auth();
  const userId = userIdFromSession(session)!;
  const { publicId } = await params;

  const hand = await prisma.hand.findUnique({
    where: { publicId },
    include: {
      bets: { where: { userId }, select: { id: true, stakeMinor: true, payoutMinor: true, netMinor: true, detailJson: true } },
      players: { where: { userId }, select: { netResultMinor: true, holeCardsJson: true } },
    },
  });
  if (!hand) notFound();
  // Players can only view hands they participated in.
  const ownIt = hand.bets.length > 0 || hand.players.length > 0;
  if (!ownIt) notFound();

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        <Link href="/history" className="text-sm text-text-mid hover:text-text-hi">← Back to history</Link>
        <h1 className="mt-2 font-display text-3xl text-text-hi">Hand {hand.publicId}</h1>
        <div className="mt-1 text-sm text-text-mid capitalize">{hand.game.toLowerCase()}</div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <Stat label="Pot" value={brand.formatMoney(hand.potMinor)} />
          <Stat label="Rake" value={brand.formatMoney(hand.rakeMinor)} />
          <Stat
            label="Your net"
            value={(() => {
              const net = hand.bets.reduce((acc, b) => acc + b.netMinor, 0n);
              return (net > 0n ? "+" : "") + brand.formatMoney(net);
            })()}
            tone={hand.bets.reduce((acc, b) => acc + b.netMinor, 0n) >= 0n ? "win" : "loss"}
          />
        </div>

        {/* Provable-fair section */}
        <section className="mt-8">
          <h2 className="mb-3 text-sm uppercase tracking-wider text-text-lo">Provable fair</h2>
          <div className="space-y-2 rounded-lg border border-surface-3 bg-surface-1 p-4 font-mono text-xs text-text-mid">
            <div><span className="text-text-lo">commit:</span> {hand.seedCommit}</div>
            <div><span className="text-text-lo">reveal:</span> {hand.seedReveal ?? "(not yet revealed)"}</div>
            <div className="pt-1 text-text-lo">
              Verify with: <code className="text-text-hi">HMAC-SHA256(reveal, RNG_SEED_HMAC_KEY) === commit</code>
            </div>
          </div>
        </section>

        {/* Game-specific event log */}
        {hand.eventsJson != null && (
          <section className="mt-8">
            <h2 className="mb-3 text-sm uppercase tracking-wider text-text-lo">Hand log</h2>
            <pre className="overflow-x-auto rounded-lg border border-surface-3 bg-surface-1 p-4 text-xs text-text-mid">
              {JSON.stringify(hand.eventsJson, null, 2)}
            </pre>
          </section>
        )}

        <section className="mt-8">
          <h2 className="mb-3 text-sm uppercase tracking-wider text-text-lo">Your bets</h2>
          <table className="w-full overflow-hidden rounded-lg border border-surface-3 text-sm">
            <thead className="bg-surface-2 text-left text-text-mid">
              <tr>
                <th className="px-3 py-2 text-right">Stake</th>
                <th className="px-3 py-2 text-right">Payout</th>
                <th className="px-3 py-2 text-right">Net</th>
              </tr>
            </thead>
            <tbody className="bg-surface-1 text-text-hi">
              {hand.bets.map((b) => (
                <tr key={b.id} className="border-t border-surface-3">
                  <td className="px-3 py-2 text-right font-mono">{brand.formatMoney(b.stakeMinor)}</td>
                  <td className="px-3 py-2 text-right font-mono">{brand.formatMoney(b.payoutMinor)}</td>
                  <td className={`px-3 py-2 text-right font-mono ${b.netMinor >= 0n ? "text-win" : "text-loss"}`}>
                    {b.netMinor > 0n ? "+" : ""}{brand.formatMoney(b.netMinor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
      <Footer />
    </div>
  );
}

function Stat({ label, value, tone = "neutral" }: { label: string; value: string; tone?: "neutral" | "win" | "loss" }) {
  const cls = tone === "win" ? "text-win" : tone === "loss" ? "text-loss" : "text-text-hi";
  return (
    <div className="rounded-lg border border-surface-3 bg-surface-1 p-4">
      <div className="text-xs uppercase tracking-wider text-text-lo">{label}</div>
      <div className={`mt-1 font-mono text-2xl ${cls}`}>{value}</div>
    </div>
  );
}
