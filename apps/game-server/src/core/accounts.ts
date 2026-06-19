/**
 * Ledger account helpers shared by all game engines.
 *
 *   ensureUserAccounts(userId) → { cashAccountId, bonusAccountId }
 *   systemAccount("HOUSE")     → singleton system account (deterministic id)
 *   systemAccount("GAME_POT", "bj-<userId>") → ephemeral pot account
 *
 * Pot accounts are reused across hands at the same key. When a hand settles,
 * the pot balance is fully drained to USER_CASH + HOUSE in one journal,
 * leaving the pot account at zero.
 *
 * Postgres treats NULL as distinct for unique indexes, so we can't rely on
 * upsert-with-null-owner for system accounts. We use a deterministic id
 * (`sys-<type>-<label>`) instead.
 */
import { PrismaClient, AccountType } from "@prisma/client";

const prisma = new PrismaClient();
const cache = new Map<string, { id: string }>();

export async function ensureUserAccounts(userId: string): Promise<{
  cashAccountId: string;
  bonusAccountId: string;
}> {
  const cashKey = `USER_CASH:${userId}`;
  const bonusKey = `USER_BONUS:${userId}`;
  let cash = cache.get(cashKey);
  if (!cash) {
    cash = await prisma.ledgerAccount.upsert({
      where: { type_ownerUserId_currency: { type: AccountType.USER_CASH, ownerUserId: userId, currency: "USD" } },
      create: { type: AccountType.USER_CASH, ownerUserId: userId, currency: "USD" },
      update: {},
    });
    cache.set(cashKey, cash);
  }
  let bonus = cache.get(bonusKey);
  if (!bonus) {
    bonus = await prisma.ledgerAccount.upsert({
      where: { type_ownerUserId_currency: { type: AccountType.USER_BONUS, ownerUserId: userId, currency: "USD" } },
      create: { type: AccountType.USER_BONUS, ownerUserId: userId, currency: "USD" },
      update: {},
    });
    cache.set(bonusKey, bonus);
  }

  await prisma.wallet.upsert({
    where: { userId },
    create: { userId, cashAccountId: cash.id, bonusAccountId: bonus.id },
    update: {},
  });

  return { cashAccountId: cash.id, bonusAccountId: bonus.id };
}

export async function systemAccount(
  type: "HOUSE" | "RAKE" | "GAME_POT" | "PROVIDER_INTAKE" | "PROVIDER_PAYOUT" | "PROMO" | "TAX",
  label?: string,
): Promise<{ id: string }> {
  const id = label ? `sys-${type}-${label}` : `sys-${type}`;
  const cached = cache.get(id);
  if (cached) return cached;
  const acct = await prisma.ledgerAccount.upsert({
    where: { id },
    create: { id, type: type as AccountType, currency: "USD", label: label ?? type },
    update: {},
  });
  cache.set(id, acct);
  return acct;
}

/** Back-compat alias used by handler.ts in this codebase. */
export const gameAccount = systemAccount;
