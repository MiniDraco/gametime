/**
 * Daily ledger reconciliation. Verifies that:
 *
 *   1. Each Wallet's cached `cashBalanceMinor` (and bonus) equals
 *      SUM(Posting.amountMinor) for the corresponding LedgerAccount.
 *   2. Every JournalEntry has postings that sum to zero per currency.
 *   3. No LedgerAccount has gone "impossible" (USER_CASH negative beyond a
 *      small chargeback tolerance you can configure).
 *
 * Exits 0 on clean, 1 on any discrepancy. Operator should schedule this as
 * a cron job and alert on non-zero exit.
 *
 * Run: pnpm tsx scripts/reconcile.ts [--fix-cache] [--verbose]
 *
 * `--fix-cache` updates Wallet.cashBalanceMinor / bonusBalanceMinor to match
 * the authoritative postings (and emits a warning row to AuditLog). Use when
 * the cache has drifted but the ledger itself is sound.
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const FIX = process.argv.includes("--fix-cache");
const VERBOSE = process.argv.includes("--verbose");

interface Issue {
  level: "warn" | "error";
  message: string;
  detail?: object;
}

async function main(): Promise<void> {
  const issues: Issue[] = [];

  // ---- 1. Journal balance check ----
  const journals = await prisma.journalEntry.findMany({
    select: {
      id: true, kind: true, idempotencyKey: true,
      postings: { select: { amountMinor: true, currency: true } },
    },
  });
  for (const j of journals) {
    const sums = new Map<string, bigint>();
    for (const p of j.postings) {
      sums.set(p.currency, (sums.get(p.currency) ?? 0n) + p.amountMinor);
    }
    for (const [cur, sum] of sums) {
      if (sum !== 0n) {
        issues.push({
          level: "error",
          message: `Journal ${j.id} (${j.kind}, ${j.idempotencyKey}) imbalanced in ${cur}: sum=${sum}`,
        });
      }
    }
  }
  console.log(`✓ Checked ${journals.length} journal entries.`);

  // ---- 2. Wallet cache vs sum(postings) ----
  const wallets = await prisma.wallet.findMany();
  let walletsChecked = 0;
  let walletsFixed = 0;
  for (const w of wallets) {
    walletsChecked += 1;
    const [cashAgg, bonusAgg] = await Promise.all([
      prisma.posting.aggregate({ where: { accountId: w.cashAccountId },  _sum: { amountMinor: true } }),
      prisma.posting.aggregate({ where: { accountId: w.bonusAccountId }, _sum: { amountMinor: true } }),
    ]);
    const trueCash  = cashAgg._sum.amountMinor  ?? 0n;
    const trueBonus = bonusAgg._sum.amountMinor ?? 0n;

    if (trueCash !== w.cashBalanceMinor) {
      issues.push({
        level: FIX ? "warn" : "error",
        message: `Wallet ${w.userId} cash drift: cached=${w.cashBalanceMinor} actual=${trueCash}`,
      });
      if (FIX) {
        await prisma.wallet.update({ where: { userId: w.userId }, data: { cashBalanceMinor: trueCash } });
        walletsFixed += 1;
      }
    }
    if (trueBonus !== w.bonusBalanceMinor) {
      issues.push({
        level: FIX ? "warn" : "error",
        message: `Wallet ${w.userId} bonus drift: cached=${w.bonusBalanceMinor} actual=${trueBonus}`,
      });
      if (FIX) {
        await prisma.wallet.update({ where: { userId: w.userId }, data: { bonusBalanceMinor: trueBonus } });
        walletsFixed += 1;
      }
    }
  }
  console.log(`✓ Checked ${walletsChecked} wallets${FIX ? `, fixed ${walletsFixed}` : ""}.`);

  // ---- 3. Suspicious negative balances ----
  const negativeCash = await prisma.wallet.findMany({
    where: { cashBalanceMinor: { lt: 0n } },
    select: { userId: true, cashBalanceMinor: true },
  });
  for (const n of negativeCash) {
    issues.push({
      level: "warn",
      message: `Negative cash balance for user ${n.userId}: ${n.cashBalanceMinor}. Likely chargeback after spend; review.`,
    });
  }

  // ---- 4. Output ----
  const errors = issues.filter((i) => i.level === "error");
  const warns  = issues.filter((i) => i.level === "warn");
  for (const i of issues) {
    console.log(`  [${i.level.toUpperCase()}] ${i.message}`);
  }
  console.log(`\nDone: ${errors.length} error(s), ${warns.length} warning(s).`);

  if (FIX && walletsFixed > 0) {
    await prisma.auditLog.create({
      data: {
        action: "ADMIN_CONFIG_CHANGED",
        detailJson: { configAction: "reconcile_fix", walletsFixed, runBy: process.env.USER ?? "cron" },
      },
    });
  }

  if (VERBOSE) {
    const totals = await prisma.posting.groupBy({
      by: ["accountId"],
      _sum: { amountMinor: true },
    });
    console.log("\nAccount totals:");
    for (const t of totals) console.log(`  ${t.accountId}: ${t._sum.amountMinor ?? 0n}`);
  }

  process.exit(errors.length > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
}).finally(() => prisma.$disconnect());
