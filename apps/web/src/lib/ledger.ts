/**
 * Hardened double-entry ledger.
 *
 * SINGLE entry point for every value movement in the system. Bare
 * `prisma.journalEntry.create` is forbidden; everything goes through
 * `postJournal` so we get:
 *
 *   - balanced postings (sum-to-zero per currency)
 *   - idempotency: duplicate `idempotencyKey` returns the existing journal
 *     id instead of double-spending
 *   - currency consistency: every posting's currency must match its
 *     account's currency (cheap defence against the misposting class of bugs)
 *   - insufficient-funds enforcement on USER_CASH debits
 *   - cached-wallet update inside the same transaction
 *   - row-level lock on USER_CASH wallet rows being debited (defence against
 *     TOCTOU concurrent withdrawals)
 *
 * All in one Prisma `$transaction`. Caller is free to nest additional writes
 * by passing an existing tx via `tx`.
 */
import { Prisma, PrismaClient, type JournalKind } from "@prisma/client";
import { prisma as defaultPrisma } from "./prisma";

export type Tx = Prisma.TransactionClient;
export type PrismaLike = PrismaClient | Tx;

export class LedgerError extends Error {
  constructor(
    message: string,
    public code:
      | "imbalanced"
      | "insufficient_funds"
      | "currency_mismatch"
      | "no_postings",
  ) {
    super(message);
    this.name = "LedgerError";
  }
}

export interface PostingInput {
  accountId: string;
  amountMinor: bigint;
  currency: string;
}

export interface PostJournalInput {
  kind: JournalKind;
  /** Required. Reuse on retry to dedupe; PROVIDER_REF + KIND is the standard. */
  idempotencyKey: string;
  reason?: string;
  createdBy?: string;
  postings: PostingInput[];
  links?: { depositId?: string; withdrawalId?: string; betId?: string; handId?: string };
  /** Optional caller-provided transaction. If omitted, we open one. */
  tx?: Tx;
}

export interface PostJournalResult {
  journalId: string;
  /** True when an existing entry with the same idempotencyKey was returned. */
  deduped: boolean;
}

/**
 * Idempotent, balanced, funds-checked posting.
 *
 * Returns `{ deduped: true }` when an entry with the same `idempotencyKey`
 * already exists; otherwise creates the journal + postings + updates cached
 * wallet balances + locks USER_CASH rows being debited.
 */
export async function postJournal(args: PostJournalInput): Promise<PostJournalResult> {
  if (args.postings.length === 0) {
    throw new LedgerError("postJournal requires at least one posting", "no_postings");
  }
  // Sum-to-zero per currency, computed before opening a transaction.
  const sums = new Map<string, bigint>();
  for (const p of args.postings) {
    sums.set(p.currency, (sums.get(p.currency) ?? 0n) + p.amountMinor);
  }
  for (const [cur, sum] of sums) {
    if (sum !== 0n) {
      throw new LedgerError(
        `Postings in ${cur} sum to ${sum.toString()}, must be 0`,
        "imbalanced",
      );
    }
  }

  const run = async (tx: Tx): Promise<PostJournalResult> => {
    // Idempotency.
    const existing = await tx.journalEntry.findUnique({
      where: { idempotencyKey: args.idempotencyKey },
      select: { id: true },
    });
    if (existing) return { journalId: existing.id, deduped: true };

    // Resolve every posting's account once.
    const accountIds = Array.from(new Set(args.postings.map((p) => p.accountId)));
    const accounts = await tx.ledgerAccount.findMany({
      where: { id: { in: accountIds } },
      select: { id: true, type: true, ownerUserId: true, currency: true },
    });
    const acctById = new Map(accounts.map((a) => [a.id, a]));

    // Currency consistency.
    for (const p of args.postings) {
      const acct = acctById.get(p.accountId);
      if (!acct) throw new LedgerError(`Unknown account ${p.accountId}`, "currency_mismatch");
      if (acct.currency !== p.currency) {
        throw new LedgerError(
          `Posting ${p.amountMinor} ${p.currency} → account ${p.accountId} (${acct.currency})`,
          "currency_mismatch",
        );
      }
    }

    // Funds check on USER_CASH debits. We row-lock the wallet for any user
    // whose USER_CASH is being debited to defeat concurrent withdrawals /
    // checkout double-spends. Bonus debits are not row-locked because bonus
    // play-through rules are advisory.
    const userIdsToLock = new Set<string>();
    for (const p of args.postings) {
      if (p.amountMinor < 0n) {
        const acct = acctById.get(p.accountId)!;
        if (acct.type === "USER_CASH" && acct.ownerUserId) {
          userIdsToLock.add(acct.ownerUserId);
        }
      }
    }
    for (const uid of userIdsToLock) {
      // SELECT … FOR UPDATE on the wallet row so a concurrent ledger txn
      // blocks until we commit.
      await tx.$queryRaw`SELECT id FROM "Wallet" WHERE "userId" = ${uid} FOR UPDATE`;
    }
    for (const p of args.postings) {
      if (p.amountMinor < 0n) {
        const acct = acctById.get(p.accountId)!;
        if (acct.type === "USER_CASH") {
          const cur = await tx.posting.aggregate({
            where: { accountId: p.accountId },
            _sum: { amountMinor: true },
          });
          const currentBalance = cur._sum.amountMinor ?? 0n;
          if (currentBalance + p.amountMinor < 0n) {
            throw new LedgerError(
              `Insufficient funds: account ${p.accountId} balance ${currentBalance}, debit ${p.amountMinor}`,
              "insufficient_funds",
            );
          }
        }
      }
    }

    // Persist journal + postings.
    const journal = await tx.journalEntry.create({
      data: {
        kind: args.kind,
        idempotencyKey: args.idempotencyKey,
        reason: args.reason,
        createdBy: args.createdBy,
        depositId: args.links?.depositId,
        withdrawalId: args.links?.withdrawalId,
        betId: args.links?.betId,
        handId: args.links?.handId,
        postings: {
          create: args.postings.map((p) => ({
            accountId: p.accountId,
            amountMinor: p.amountMinor,
            currency: p.currency,
          })),
        },
      },
      select: { id: true },
    });

    // Update cached wallet balances. Aggregate per user so we issue one
    // wallet-update query instead of N.
    const cashDelta = new Map<string, bigint>();
    const bonusDelta = new Map<string, bigint>();
    for (const p of args.postings) {
      const acct = acctById.get(p.accountId)!;
      if (!acct.ownerUserId) continue;
      if (acct.type === "USER_CASH") {
        cashDelta.set(acct.ownerUserId, (cashDelta.get(acct.ownerUserId) ?? 0n) + p.amountMinor);
      } else if (acct.type === "USER_BONUS") {
        bonusDelta.set(acct.ownerUserId, (bonusDelta.get(acct.ownerUserId) ?? 0n) + p.amountMinor);
      }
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

    return { journalId: journal.id, deduped: false };
  };

  if (args.tx) return run(args.tx);
  return defaultPrisma.$transaction(run);
}

/** Read a wallet's authoritative balance (sum of postings). Slow — use sparingly. */
export async function trueBalance(accountId: string, p: PrismaLike = defaultPrisma): Promise<bigint> {
  const r = await p.posting.aggregate({
    where: { accountId },
    _sum: { amountMinor: true },
  });
  return r._sum.amountMinor ?? 0n;
}

/** Helper: is this Prisma error a unique-constraint violation? */
export function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}
