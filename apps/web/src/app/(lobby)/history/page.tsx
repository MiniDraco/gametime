import Link from "next/link";
import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { auth, requireUser, userIdFromSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const PAGE_SIZE = 25;

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ game?: string; page?: string }>;
}) {
  await requireUser();
  const session = await auth();
  const userId = userIdFromSession(session)!;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const game = (sp.game ?? "all").toUpperCase();

  const where: Parameters<typeof prisma.bet.findMany>[0]["where"] = {
    userId,
    ...(game !== "ALL" ? { game: game as "HOLDEM" | "OMAHA" | "STUD" | "BLACKJACK" | "SLOTS" } : {}),
  };
  const [bets, total] = await Promise.all([
    prisma.bet.findMany({
      where,
      orderBy: { placedAt: "desc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: { hand: { select: { publicId: true, seedCommit: true, seedReveal: true } } },
    }),
    prisma.bet.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Net win/loss summary over the current filter.
  const agg = await prisma.bet.aggregate({
    where,
    _sum: { netMinor: true, stakeMinor: true, payoutMinor: true },
  });
  const net = agg._sum.netMinor ?? 0n;
  const wagered = agg._sum.stakeMinor ?? 0n;
  const won = agg._sum.payoutMinor ?? 0n;

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
        <h1 className="font-display text-4xl text-text-hi">Hand history</h1>

        {/* Filters */}
        <div className="mt-6 flex flex-wrap gap-2">
          {(["all", "holdem", "omaha", "stud", "blackjack", "slots"] as const).map((g) => (
            <Link
              key={g}
              href={`/history?game=${g}`}
              className={`rounded-md border px-3 py-1.5 text-sm capitalize ${
                game.toLowerCase() === g
                  ? "border-brand-500 bg-brand-500/20 text-text-hi"
                  : "border-surface-3 text-text-mid hover:border-brand-500"
              }`}
            >
              {g === "all" ? "All games" : g}
            </Link>
          ))}
        </div>

        {/* Summary */}
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <Stat label="Wagered" value={brand.formatMoney(wagered)} />
          <Stat label="Won" value={brand.formatMoney(won)} />
          <Stat
            label="Net"
            value={brand.formatMoney(net)}
            tone={net > 0n ? "win" : net < 0n ? "loss" : "neutral"}
          />
        </div>

        {/* Rows */}
        <div className="mt-6 overflow-hidden rounded-lg border border-surface-3">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-text-mid">
              <tr>
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Game</th>
                <th className="px-3 py-2 text-right">Stake</th>
                <th className="px-3 py-2 text-right">Payout</th>
                <th className="px-3 py-2 text-right">Net</th>
                <th className="px-3 py-2">Hand</th>
              </tr>
            </thead>
            <tbody className="bg-surface-1 text-text-hi">
              {bets.length === 0 ? (
                <tr><td colSpan={6} className="px-3 py-6 text-center text-text-lo">No hands yet.</td></tr>
              ) : bets.map((b) => (
                <tr key={b.id} className="border-t border-surface-3">
                  <td className="px-3 py-2 font-mono text-xs text-text-mid">
                    {b.placedAt.toISOString().slice(0, 19).replace("T", " ")}
                  </td>
                  <td className="px-3 py-2 capitalize">{b.game.toLowerCase()}</td>
                  <td className="px-3 py-2 text-right font-mono">{brand.formatMoney(b.stakeMinor)}</td>
                  <td className="px-3 py-2 text-right font-mono">{brand.formatMoney(b.payoutMinor)}</td>
                  <td className={`px-3 py-2 text-right font-mono ${
                    b.netMinor > 0n ? "text-win" : b.netMinor < 0n ? "text-loss" : "text-text-mid"
                  }`}>
                    {b.netMinor > 0n ? "+" : ""}{brand.formatMoney(b.netMinor)}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-text-lo">
                    {b.hand?.publicId && (
                      <Link href={`/history/${b.hand.publicId}`} className="hover:text-text-hi">
                        {b.hand.publicId}
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between text-sm text-text-mid">
            <div>Page {page} of {totalPages}</div>
            <div className="flex gap-2">
              {page > 1 && (
                <Link href={`/history?game=${game.toLowerCase()}&page=${page - 1}`} className="rounded border border-surface-3 px-3 py-1 hover:border-brand-500">
                  ← Prev
                </Link>
              )}
              {page < totalPages && (
                <Link href={`/history?game=${game.toLowerCase()}&page=${page + 1}`} className="rounded border border-surface-3 px-3 py-1 hover:border-brand-500">
                  Next →
                </Link>
              )}
            </div>
          </div>
        )}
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
