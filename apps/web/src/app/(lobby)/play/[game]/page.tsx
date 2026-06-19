import { notFound } from "next/navigation";
import { brand, gameById, type GameId } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { BlackjackTable } from "@/components/games/BlackjackTable";
import { SlotMachine } from "@/components/games/SlotMachine";
import { PokerTable } from "@/components/games/PokerTable";
import { RealityCheck } from "@/components/RealityCheck";
import { auth, requireUser, userIdFromSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getConfig } from "@/lib/config";
import { ensurePlayable } from "@/lib/session-status";

export default async function PlayPage({
  params,
  searchParams,
}: {
  params: Promise<{ game: string }>;
  searchParams: Promise<{ table?: string; machine?: string }>;
}) {
  await requireUser();
  const session = await auth();
  const userId = userIdFromSession(session)!;
  // JWT carries `role` but not the up-to-date `status`. A user who self-
  // excludes in another tab (or whom an admin suspends) keeps a valid token
  // until expiry — re-check live here before letting them touch real money.
  await ensurePlayable(userId);
  const { game } = await params;
  const sp = await searchParams;
  const meta = gameById[game as GameId];
  if (!meta || !meta.enabled) notFound();

  const wallet = await prisma.wallet.findUnique({ where: { userId } });
  const cfg = await getConfig();
  // Net last 24h for the reality-check banner.
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const net24 = await prisma.bet.aggregate({
    where: { userId, placedAt: { gte: since } },
    _sum: { netMinor: true },
  });
  const netCents = (net24._sum.netMinor ?? 0n).toString();

  return (
    <div className="flex min-h-screen flex-col">
      <Header balance={wallet?.cashBalanceMinor ?? 0n} />
      <main className="flex-1 bg-surface-0">
        <div className="mx-auto max-w-7xl px-4 py-6">
          <h1 className="font-display text-3xl text-text-hi">{meta.label}</h1>
          <p className="mt-1 text-sm text-text-mid">{meta.blurb}</p>
        </div>
        <div className="mx-auto max-w-7xl px-4 pb-10">
          {meta.id === "blackjack" && <BlackjackTable />}
          {meta.id === "slots" && <SlotMachine machineId={sp.machine ?? "seed-slot-classic"} />}
          {meta.id === "holdem" && (
            <PokerTable userId={userId} tableId={sp.table ?? "seed-HOLDEM-200"} variant="holdem" />
          )}
          {meta.id === "omaha" && (
            <PokerTable userId={userId} tableId={sp.table ?? "seed-OMAHA-25"} variant="omaha" />
          )}
          {meta.id === "stud" && (
            <PokerTable userId={userId} tableId={sp.table ?? "seed-STUD-100"} variant="stud" />
          )}
        </div>
      </main>
      <Footer />
      <RealityCheck
        netLast24hFormatted={brand.formatMoney(BigInt(netCents) < 0n ? -BigInt(netCents) : BigInt(netCents))}
        netSign={BigInt(netCents) > 0n ? "+" : BigInt(netCents) < 0n ? "-" : ""}
        helplineLabel={cfg.rg.helplineLabel}
        helplineUrl={cfg.rg.helplineUrl}
      />
    </div>
  );
}
