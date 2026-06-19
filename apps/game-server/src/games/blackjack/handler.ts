/**
 * Blackjack socket handler.
 *
 * State: one active Round per user, kept in-memory keyed by userId.
 * All money movement runs through `postJournal` (balance-checked, idempotent,
 * currency-checked). Settlement asserts the pot fully drains: refuses to
 * write rather than silently clamping any negative residue (which would
 * indicate a payout-math bug).
 */
import type { Server, Socket } from "socket.io";
import { PrismaClient } from "@prisma/client";
import type { BlackjackActionMsg, BlackjackState } from "@gametime/shared/messages";
import { BlackjackRound } from "./engine.js";
import { Shoe } from "../../core/deck.js";
import { ensureUserAccounts, systemAccount } from "../../core/accounts.js";
import { postJournal, GameLedgerError } from "../../core/ledger-client.js";

const prisma = new PrismaClient();
const TABLE_MIN = 100n;     // $1
const TABLE_MAX = 50000n;   // $500

const rounds = new Map<string /*userId*/, BlackjackRound>();
const shoes  = new Map<string /*userId*/, Shoe>();

function parseStake(raw: string): bigint | null {
  if (!/^\d{1,12}$/.test(raw)) return null;
  const v = BigInt(raw);
  if (v < TABLE_MIN || v > TABLE_MAX) return null;
  return v;
}

export async function handleBlackjackMessage(
  _io: Server,
  socket: Socket,
  msg: BlackjackActionMsg,
): Promise<void> {
  const userId: string = socket.data.userId;

  switch (msg.type) {
    case "bj.deal": {
      const stake = parseStake(msg.stakeMinor);
      if (stake === null) {
        emitErr(socket, "bad_stake", `stake must be ${TABLE_MIN}..${TABLE_MAX}`);
        return;
      }

      const prev = rounds.get(userId);
      if (prev && prev.view().phase !== "settled") {
        emitErr(socket, "round_in_progress", "finish current round first");
        return;
      }

      let shoe = shoes.get(userId);
      if (!shoe || shoe.needsReshuffle()) {
        shoe = new Shoe({ numDecks: 6 });
        shoes.set(userId, shoe);
      }

      const accounts = await ensureUserAccounts(userId);
      const pot = await systemAccount("GAME_POT", `bj-${userId}`);

      // Hand row + bet posting in a single transaction. postJournal handles
      // the wallet cache update and refuses on insufficient funds.
      let hand: { id: string };
      try {
        hand = await prisma.$transaction(async (tx) => {
          const h = await tx.hand.create({
            data: {
              game: "BLACKJACK",
              publicId: `bj-${Date.now()}-${userId.slice(0, 6)}`,
              seedCommit: shoe!.commit,
            },
            select: { id: true },
          });
          await postJournal({
            kind: "BET",
            idempotencyKey: `bj-deal:${h.id}`,
            links: { handId: h.id },
            postings: [
              { accountId: accounts.cashAccountId, amountMinor: -stake, currency: "USD" },
              { accountId: pot.id,                 amountMinor:  stake, currency: "USD" },
            ],
            tx,
          });
          return h;
        });
      } catch (e) {
        if (e instanceof GameLedgerError && e.code === "insufficient") {
          emitErr(socket, "insufficient_balance", "not enough chips");
        } else {
          emitErr(socket, "server_error", "could not start round");
        }
        return;
      }

      const round = new BlackjackRound({ roundId: hand.id, shoe, stakeMinor: stake });
      rounds.set(userId, round);
      const view = round.deal();

      emitState(socket, view);
      if (view.phase === "settled") await settleRound(socket, userId, round);
      return;
    }

    case "bj.hit":
    case "bj.stand":
    case "bj.double":
    case "bj.split":
    case "bj.surrender": {
      const round = rounds.get(userId);
      if (!round || round.roundId !== msg.roundId) {
        emitErr(socket, "no_round", "no active round");
        return;
      }

      // Additional debit for double/split: post BEFORE the engine action so
      // failure here aborts. postJournal returns deduped on retry → idempotent.
      if (msg.type === "bj.double" || msg.type === "bj.split") {
        const before = round.view().hands[msg.type === "bj.double" ? msg.handIndex : 0];
        if (!before) { emitErr(socket, "bad_hand", ""); return; }
        const accounts = await ensureUserAccounts(userId);
        const pot = await systemAccount("GAME_POT", `bj-${userId}`);
        const idemKey = msg.type === "bj.double"
          ? `bj-double:${round.roundId}:${msg.handIndex}`
          : `bj-split:${round.roundId}`;
        try {
          await postJournal({
            kind: "BET",
            idempotencyKey: idemKey,
            links: { handId: round.roundId },
            postings: [
              { accountId: accounts.cashAccountId, amountMinor: -before.stakeMinor, currency: "USD" },
              { accountId: pot.id,                 amountMinor:  before.stakeMinor, currency: "USD" },
            ],
          });
        } catch (e) {
          if (e instanceof GameLedgerError && e.code === "insufficient") {
            emitErr(socket, "insufficient_balance", "not enough chips");
          } else {
            emitErr(socket, "server_error", "double/split debit failed");
          }
          return;
        }
      }

      let view: ReturnType<BlackjackRound["view"]>;
      try {
        switch (msg.type) {
          case "bj.hit":       view = round.hit(msg.handIndex); break;
          case "bj.stand":     view = round.stand(msg.handIndex); break;
          case "bj.double":    view = round.double(msg.handIndex); break;
          case "bj.split":     view = round.split(0); break;
          case "bj.surrender": view = round.surrender(0); break;
        }
      } catch (e) {
        emitErr(socket, "illegal_action", (e as Error).message);
        return;
      }

      emitState(socket, view);
      if (view.phase === "settled") await settleRound(socket, userId, round);
      return;
    }
  }
}

async function settleRound(socket: Socket, userId: string, round: BlackjackRound): Promise<void> {
  const view = round.view();
  const totalPayout = round.totalPayoutMinor();
  const stakeTotal = round.totalStakeMinor();
  // House residue = what's left in the pot after paying winners. A negative
  // value would mean the engine is paying out more than was wagered (a
  // payout-math bug). Refuse rather than silently clamp.
  const houseResidue = stakeTotal - totalPayout;
  if (houseResidue < 0n) {
    throw new Error(
      `Blackjack ${round.roundId} settlement bug: payout=${totalPayout} > stake=${stakeTotal}`,
    );
  }
  const accounts = await ensureUserAccounts(userId);
  const pot = await systemAccount("GAME_POT", `bj-${userId}`);
  const house = await systemAccount("HOUSE");

  await prisma.$transaction(async (tx) => {
    await postJournal({
      kind: "PAYOUT",
      idempotencyKey: `bj-settle:${round.roundId}`,
      links: { handId: round.roundId },
      postings: [
        { accountId: pot.id,                 amountMinor: -stakeTotal,   currency: "USD" },
        { accountId: accounts.cashAccountId, amountMinor:  totalPayout,  currency: "USD" },
        { accountId: house.id,               amountMinor:  houseResidue, currency: "USD" },
      ],
      tx,
    });
    await tx.hand.update({
      where: { id: round.roundId },
      data: {
        endedAt: new Date(),
        potMinor: stakeTotal,
        seedReveal: view.shoeSeedReveal,
        eventsJson: {
          dealer: view.dealer,
          hands: view.hands.map((h) => ({ cards: h.cards, result: h.result, payoutMinor: h.payoutMinor.toString() })),
        },
      },
    });
  });

  emitState(socket, view); // re-emit with seedReveal populated
  rounds.delete(userId);
}

function emitState(socket: Socket, view: ReturnType<BlackjackRound["view"]>): void {
  const payload: BlackjackState = {
    type: "bj.state",
    roundId: view.roundId,
    phase: view.phase,
    dealer: view.dealer.slice(),
    hands: view.hands.map((h) => ({
      cards: h.cards.slice(),
      stakeMinor: h.stakeMinor.toString(),
      isDoubled: h.isDoubled,
      isSplit: h.fromSplit,
      result: h.result === "surrender" ? "lose" : (h.result as BlackjackState["hands"][number]["result"]),
      payoutMinor: h.payoutMinor.toString(),
    })),
  };
  socket.emit("msg", payload);
}

function emitErr(socket: Socket, code: string, message: string): void {
  socket.emit("msg", { type: "error", code, message });
}
