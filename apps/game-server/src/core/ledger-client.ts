/**
 * Game-server ledger client. All money movement in the game-server runs
 * through these helpers, which mirror the web app's `postJournal` semantics:
 * balanced postings, idempotent on key, currency-checked, USER_CASH funds
 * checked. The single difference is that we don't enforce a wallet row lock
 * for in-game pot transfers (the engine already serializes per-room).
 *
 * Idempotency keys are deterministic per logical operation:
 *   sit:<tableId>:<userId>:<seat>:<generation>
 *   stand:<tableId>:<userId>:<seat>:<generation>
 *   pot:<handDbId>:<seat>:<contributedMinor>
 *   bet:<betId>
 *   payout:<handDbId>:<userId>
 *   rake:<handDbId>
 *
 * `generation` is the count of prior debit postings on the seat account —
 * deterministic across retries within the same sit/stand attempt, and
 * differs across sit-stand cycles.
 */
import { Prisma, PrismaClient, type JournalKind } from "@prisma/client";

const prisma = new PrismaClient();

export type Tx = Prisma.TransactionClient;

export interface PostingInput {
  accountId: string;
  amountMinor: bigint;
  currency: string;
}

export class GameLedgerError extends Error {
  constructor(message: string, public code: "imbalanced" | "insufficient" | "currency" | "no_postings") {
    super(message);
    this.name = "GameLedgerError";
  }
}

/**
 * Post a balanced journal entry from the game-server. Idempotent on
 * `idempotencyKey` — a duplicate returns silently. Other errors surface.
 */
export async function postJournal(args: {
  kind: JournalKind;
  idempotencyKey: string;
  postings: PostingInput[];
  links?: { handId?: string; betId?: string };
  tx?: Tx;
}): Promise<{ deduped: boolean }> {
  if (args.postings.length === 0) throw new GameLedgerError("no postings", "no_postings");

  // Sum-to-zero check.
  const sums = new Map<string, bigint>();
  for (const p of args.postings) sums.set(p.currency, (sums.get(p.currency) ?? 0n) + p.amountMinor);
  for (const [cur, sum] of sums) {
    if (sum !== 0n) throw new GameLedgerError(`Postings in ${cur} sum to ${sum}, must be 0`, "imbalanced");
  }

  const run = async (tx: Tx): Promise<{ deduped: boolean }> => {
    // Idempotency.
    const existing = await tx.journalEntry.findUnique({
      where: { idempotencyKey: args.idempotencyKey },
      select: { id: true },
    });
    if (existing) return { deduped: true };

    // Currency consistency + funds check on USER_CASH debits.
    const ids = Array.from(new Set(args.postings.map((p) => p.accountId)));
    const accounts = await tx.ledgerAccount.findMany({
      where: { id: { in: ids } },
      select: { id: true, type: true, ownerUserId: true, currency: true },
    });
    const acctById = new Map(accounts.map((a) => [a.id, a]));
    for (const p of args.postings) {
      const a = acctById.get(p.accountId);
      if (!a) throw new GameLedgerError(`Unknown account ${p.accountId}`, "currency");
      if (a.currency !== p.currency) throw new GameLedgerError("currency mismatch", "currency");
      if (p.amountMinor < 0n && a.type === "USER_CASH") {
        const cur = await tx.posting.aggregate({ where: { accountId: p.accountId }, _sum: { amountMinor: true } });
        const balance = cur._sum.amountMinor ?? 0n;
        if (balance + p.amountMinor < 0n) {
          throw new GameLedgerError(`Insufficient funds on ${p.accountId}`, "insufficient");
        }
      }
    }

    await tx.journalEntry.create({
      data: {
        kind: args.kind,
        idempotencyKey: args.idempotencyKey,
        handId: args.links?.handId,
        betId: args.links?.betId,
        postings: {
          create: args.postings.map((p) => ({
            accountId: p.accountId,
            amountMinor: p.amountMinor,
            currency: p.currency,
          })),
        },
      },
    });

    // Update cached wallet balances for any USER_CASH/BONUS owner accounts touched.
    const cashDelta = new Map<string, bigint>();
    const bonusDelta = new Map<string, bigint>();
    for (const p of args.postings) {
      const a = acctById.get(p.accountId)!;
      if (!a.ownerUserId) continue;
      if (a.type === "USER_CASH")  cashDelta.set(a.ownerUserId, (cashDelta.get(a.ownerUserId)  ?? 0n) + p.amountMinor);
      if (a.type === "USER_BONUS") bonusDelta.set(a.ownerUserId, (bonusDelta.get(a.ownerUserId) ?? 0n) + p.amountMinor);
    }
    for (const userId of new Set([...cashDelta.keys(), ...bonusDelta.keys()])) {
      await tx.wallet.update({
        where: { userId },
        data: {
          cashBalanceMinor:  cashDelta.has(userId)  ? { increment: cashDelta.get(userId)!  } : undefined,
          bonusBalanceMinor: bonusDelta.has(userId) ? { increment: bonusDelta.get(userId)! } : undefined,
        },
      });
    }

    return { deduped: false };
  };

  if (args.tx) return run(args.tx);
  return prisma.$transaction(run);
}

/** Generation counter for deterministic sit/stand idempotency keys. */
export async function seatGeneration(seatAccountId: string): Promise<number> {
  // Count of debit postings against the seat account = number of complete
  // sit-stand cycles. Two retries of the same sit attempt see the same
  // generation; a true new sit-stand cycle increments it.
  return prisma.posting.count({
    where: { accountId: seatAccountId, amountMinor: { lt: 0n } },
  });
}

/** True iff `e` is a Prisma unique-violation (P2002). */
export function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}
