import Link from "next/link";
import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { getConfig } from "@/lib/config";

export default async function LobbyPage({
  searchParams,
}: {
  searchParams: Promise<{ verified?: string }>;
}) {
  const cfg = await getConfig();
  const sp = await searchParams;
  const enabled = brand.games.filter((g) => cfg.gameEnabled[g.id] ?? g.enabled);
  const sections = {
    poker: enabled.filter((g) => g.kind === "poker"),
    table: enabled.filter((g) => g.kind === "table"),
    slots: enabled.filter((g) => g.kind === "slots"),
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10">
        {sp.verified === "1" && (
          <div className="mb-6 rounded-md border border-win/40 bg-win/10 p-3 text-sm text-win">
            Email verified — you're all set.
          </div>
        )}
        <h1 className="mb-8 font-display text-4xl text-text-hi">{brand.copy.lobby.title}</h1>

        <Section title={brand.copy.lobby.sectionPoker} games={sections.poker} />
        <Section title={brand.copy.lobby.sectionTable} games={sections.table} />
        <Section title={brand.copy.lobby.sectionSlots} games={sections.slots} />
      </main>
      <Footer />
    </div>
  );
}

function Section({ title, games }: { title: string; games: typeof brand.games }) {
  if (games.length === 0) return null;
  return (
    <section className="mb-10">
      <h2 className="mb-4 text-sm uppercase tracking-wider text-text-lo">{title}</h2>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {games.map((g) => (
          <Link
            key={g.id}
            href={`/play/${g.id}`}
            className="rounded-lg border border-surface-3 bg-surface-1 p-5 hover:border-brand-500"
          >
            <div className="mb-1 font-display text-xl text-text-hi">{g.label}</div>
            <div className="text-sm text-text-mid">{g.blurb}</div>
            {g.maxPlayers > 1 && (
              <div className="mt-3 text-xs text-text-lo">
                {g.minPlayers}–{g.maxPlayers} players
              </div>
            )}
          </Link>
        ))}
      </div>
    </section>
  );
}
