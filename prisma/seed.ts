/**
 * Dev seed. Creates a House account, one admin user (from ADMIN_BOOTSTRAP_EMAIL),
 * a starter set of poker tables, and one slot machine config.
 *
 * Run: pnpm db:seed
 */
import { PrismaClient, AccountType, GameId, TableStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // Ensure House and Rake accounts exist (system accounts, no owner).
  for (const type of [
    AccountType.HOUSE,
    AccountType.RAKE,
    AccountType.PROVIDER_INTAKE,
    AccountType.PROVIDER_PAYOUT,
    AccountType.PROMO,
    AccountType.TAX,
  ] as const) {
    await prisma.ledgerAccount.upsert({
      where: {
        // Composite unique — Prisma synthesizes a name from @@unique fields.
        type_ownerUserId_currency: { type, ownerUserId: null as unknown as string, currency: "USD" },
      },
      create: { type, currency: "USD", label: type },
      update: {},
    });
  }

  // Bootstrap admin from env (idempotent).
  const adminEmail = process.env.ADMIN_BOOTSTRAP_EMAIL;
  if (adminEmail) {
    await prisma.user.upsert({
      where: { email: adminEmail },
      create: { email: adminEmail, role: "ADMIN" },
      update: { role: "ADMIN" },
    });
    console.log(`Admin bootstrapped: ${adminEmail}`);
  }

  // Starter tables.
  const tables = [
    { game: GameId.HOLDEM, name: "Hold'em $0.05/$0.10", sb: 5n, bb: 10n, min: 200n, max: 2000n, seats: 9 },
    { game: GameId.HOLDEM, name: "Hold'em $0.25/$0.50", sb: 25n, bb: 50n, min: 1000n, max: 10000n, seats: 9 },
    { game: GameId.HOLDEM, name: "Hold'em $1/$2",       sb: 100n, bb: 200n, min: 4000n, max: 40000n, seats: 9 },
    { game: GameId.OMAHA,  name: "PLO $0.10/$0.25",     sb: 10n, bb: 25n, min: 500n, max: 5000n, seats: 6 },
    { game: GameId.OMAHA,  name: "PLO $0.50/$1",         sb: 50n, bb: 100n, min: 2000n, max: 20000n, seats: 6 },
    { game: GameId.STUD,   name: "7-Stud $0.50/$1",     sb: 50n, bb: 100n, min: 1000n, max: 10000n, seats: 8 },
  ];
  for (const t of tables) {
    await prisma.pokerTable.upsert({
      where: { id: `seed-${t.game}-${t.bb}` },
      create: {
        id: `seed-${t.game}-${t.bb}`,
        game: t.game,
        name: t.name,
        smallBlindMinor: t.sb,
        bigBlindMinor: t.bb,
        minBuyInMinor: t.min,
        maxBuyInMinor: t.max,
        maxSeats: t.seats,
        rakePercent: 500,        // 5%
        rakeCapMinor: 300n,      // $3 cap
        status: TableStatus.OPEN,
      },
      update: {},
    });
  }

  // Sample slot machine.
  await prisma.slotMachine.upsert({
    where: { id: "seed-slot-classic" },
    create: {
      id: "seed-slot-classic",
      name: "Classic Reels",
      rtpBp: 9650,
      minBetMinor: 10n,
      maxBetMinor: 5000n,
      enabled: true,
      configJson: {
        reels: 5,
        rows: 3,
        symbols: ["7", "BAR", "BELL", "CHERRY", "LEMON", "PLUM"],
        // Real reel strips and paytable belong in the certified game-server
        // module; this is just a placeholder pointer.
        engine: "classic-v1",
      },
    },
    update: {},
  });

  console.log("Seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
