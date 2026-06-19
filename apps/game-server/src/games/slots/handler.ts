/**
 * Slots socket handler.
 *
 * Each spin posts a single BET journal (USER_CASH -> HOUSE for stake) and a
 * single PAYOUT journal (HOUSE -> USER_CASH for winnings). Both go through
 * `postJournal` (balanced, currency-checked, USER_CASH funds-checked,
 * idempotent on key). Funds check inside the transaction defeats the TOCTOU
 * window where two concurrent spins could both pass a pre-check and overdraw.
 */
import type { Server, Socket } from "socket.io";
import { PrismaClient, GameId } from "@prisma/client";
import type { SlotsActionMsg, SlotsResult } from "@gametime/shared/messages";
import { ensureUserAccounts, systemAccount } from "../../core/accounts.js";
import { postJournal, GameLedgerError } from "../../core/ledger-client.js";
import { spin } from "./engine.js";
import { CLASSIC_REELS } from "./reels.js";

const prisma = new PrismaClient();

function parseStake(raw: string, min: bigint, max: bigint): bigint | null {
  if (!/^\d{1,12}$/.test(raw)) return null;
  const v = BigInt(raw);
  if (v < min || v > max) return null;
  return v;
}

export async function handleSlotsMessage(
  _io: Server,
  socket: Socket,
  msg: SlotsActionMsg,
): Promise<void> {
  if (msg.type !== "slots.spin") return;
  const userId: string = socket.data.userId;

  const machine = await prisma.slotMachine.findUnique({ where: { id: msg.machineId } });
  if (!machine || !machine.enabled) {
    socket.emit("msg", { type: "error", code: "no_machine", message: "machine not available" });
    return;
  }
  const stake = parseStake(msg.stakeMinor, machine.minBetMinor, machine.maxBetMinor);
  if (stake === null) {
    socket.emit("msg", { type: "error", code: "bad_stake", message: "stake out of range" });
    return;
  }
  const lines = Math.max(1, Math.min(msg.lines, CLASSIC_REELS.paylines.length));
  if (stake % BigInt(lines) !== 0n) {
    socket.emit("msg", { type: "error", code: "bad_stake", message: "stake must be divisible by lines" });
    return;
  }

  const accounts = await ensureUserAccounts(userId);
  const house = await systemAccount("HOUSE");

  const spinId = `slot-${Date.now()}-${userId.slice(0, 6)}`;
  const result = spin(CLASSIC_REELS, { spinId, stakeMinor: stake, lines });

  try {
    await prisma.$transaction(async (tx) => {
      const hand = await tx.hand.create({
        data: {
          game: GameId.SLOTS,
          publicId: spinId,
          seedCommit: result.commit,
          seedReveal: result.seed,
          endedAt: new Date(),
          potMinor: stake,
          eventsJson: {
            positions: result.positions,
            visible: result.visible,
            hits: result.hits.map((h) => ({ ...h, payoutMinor: h.payoutMinor.toString() })),
          },
        },
      });
      const bet = await tx.bet.create({
        data: {
          userId,
          game: GameId.SLOTS,
          handId: hand.id,
          stakeMinor: stake,
          payoutMinor: result.totalPayoutMinor,
          netMinor: result.totalPayoutMinor - stake,
          detailJson: {
            lines, positions: result.positions,
            hits: result.hits.map((h) => ({ ...h, payoutMinor: h.payoutMinor.toString() })),
          },
          settledAt: new Date(),
        },
      });

      // Stake debit. postJournal funds-checks inside the tx so concurrent
      // spins serialize on the wallet row lock.
      await postJournal({
        kind: "BET",
        idempotencyKey: `slot-bet:${spinId}`,
        links: { handId: hand.id, betId: bet.id },
        postings: [
          { accountId: accounts.cashAccountId, amountMinor: -stake, currency: "USD" },
          { accountId: house.id,               amountMinor:  stake, currency: "USD" },
        ],
        tx,
      });
      if (result.totalPayoutMinor > 0n) {
        await postJournal({
          kind: "PAYOUT",
          idempotencyKey: `slot-payout:${spinId}`,
          links: { handId: hand.id, betId: bet.id },
          postings: [
            { accountId: house.id,               amountMinor: -result.totalPayoutMinor, currency: "USD" },
            { accountId: accounts.cashAccountId, amountMinor:  result.totalPayoutMinor, currency: "USD" },
          ],
          tx,
        });
      }
    });
  } catch (e) {
    if (e instanceof GameLedgerError && e.code === "insufficient") {
      socket.emit("msg", { type: "error", code: "insufficient_balance", message: "not enough chips" });
      return;
    }
    socket.emit("msg", { type: "error", code: "server_error", message: "spin failed" });
    return;
  }

  const refreshedWallet = await prisma.wallet.findUnique({ where: { userId } });
  const payload: SlotsResult = {
    type: "slots.result",
    spinId,
    reels: result.visible,
    paylineHits: result.hits.map((h) => ({
      line: h.line,
      symbol: h.symbol,
      count: h.count,
      payoutMinor: h.payoutMinor.toString(),
    })),
    totalPayoutMinor: result.totalPayoutMinor.toString(),
    newBalanceMinor: (refreshedWallet?.cashBalanceMinor ?? 0n).toString(),
  };
  socket.emit("msg", payload);
}
