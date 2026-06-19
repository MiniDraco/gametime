/**
 * StudRoom — table wrapper for 7-Card Stud. Mirrors `Room` (engine.ts) but uses
 * the StudHand engine. Same hardening: postJournal, deterministic idempotency
 * keys, isUniqueViolation-only error swallowing, action mutex, residue
 * assertion, dispose() that clears timers.
 */
import { PrismaClient, GameId } from "@prisma/client";
import { StudHand, type StudConfig } from "./stud.js";
import { ensureUserAccounts, systemAccount } from "../../core/accounts.js";
import { postJournal, seatGeneration, isUniqueViolation, GameLedgerError } from "../../core/ledger-client.js";

const prisma = new PrismaClient();

const NEXT_HAND_DELAY_MS = 1_500;

export interface StudRoomConfig extends StudConfig {
  tableId: string;
  maxSeats: number;
}

export interface StudRoomSeat {
  seat: number;
  userId: string;
  displayName: string;
  stackMinor: bigint;
  sittingOut: boolean;
}

export class StudRoom {
  readonly config: StudRoomConfig;
  readonly seats: Map<number, StudRoomSeat> = new Map();
  private hand: StudHand | null = null;
  private handDbId: string | null = null;
  private nextHandTimer: NodeJS.Timeout | null = null;
  private disposed = false;
  private actionLock: Promise<void> = Promise.resolve();
  private committedMirror = new Map<number, bigint>();
  private onUpdate: () => void;

  constructor(opts: { config: StudRoomConfig; onUpdate: () => void }) {
    this.config = opts.config;
    this.onUpdate = opts.onUpdate;
  }

  dispose(): void {
    this.disposed = true;
    if (this.nextHandTimer) { clearTimeout(this.nextHandTimer); this.nextHandTimer = null; }
  }

  async sit(args: { seat: number; userId: string; displayName: string; buyInMinor: bigint }): Promise<void> {
    if (this.disposed) throw new Error("room disposed");
    if (this.seats.has(args.seat)) throw new Error("seat taken");
    if (Array.from(this.seats.values()).some((s) => s.userId === args.userId)) {
      throw new Error("already seated at this table");
    }

    const accounts = await ensureUserAccounts(args.userId);
    const seatAcct = await systemAccount("GAME_POT", `${this.config.tableId}-seat-${args.seat}`);
    const generation = await seatGeneration(seatAcct.id);

    try {
      await postJournal({
        kind: "BET",
        idempotencyKey: `sit:${this.config.tableId}:${args.userId}:${args.seat}:${generation}`,
        postings: [
          { accountId: accounts.cashAccountId, amountMinor: -args.buyInMinor, currency: "USD" },
          { accountId: seatAcct.id,             amountMinor:  args.buyInMinor, currency: "USD" },
        ],
      });
    } catch (e) {
      if (e instanceof GameLedgerError && e.code === "insufficient") throw new Error("insufficient balance");
      throw e;
    }

    this.seats.set(args.seat, {
      seat: args.seat, userId: args.userId, displayName: args.displayName,
      stackMinor: args.buyInMinor, sittingOut: this.hand !== null,
    });
    if (!this.hand && Array.from(this.seats.values()).filter((s) => !s.sittingOut).length >= 2) {
      await this.startHand();
    }
  }

  private async startHand(): Promise<void> {
    if (this.disposed) return;
    const seated = Array.from(this.seats.values()).filter((s) => !s.sittingOut && s.stackMinor >= this.config.smallBetMinor);
    if (seated.length < 2) return;

    const handPublicId = `stud-${Date.now()}`;
    this.hand = new StudHand({
      handPublicId,
      config: this.config,
      seats: seated.map((s) => ({ seat: s.seat, userId: s.userId, displayName: s.displayName, stackMinor: s.stackMinor })),
    });
    const dbHand = await prisma.hand.create({
      data: { game: GameId.STUD, tableId: this.config.tableId, publicId: handPublicId, seedCommit: this.hand.deck.commit },
    });
    this.handDbId = dbHand.id;
    this.hand.start();
    this.committedMirror.clear();
    await this.flushPotPostings();
    this.onUpdate();
  }

  async action(seat: number, action: "fold" | "check" | "call" | "bet" | "raise" | "allIn"): Promise<void> {
    if (this.disposed) throw new Error("room disposed");
    const next = this.actionLock.then(() => this.actionInner(seat, action));
    this.actionLock = next.catch(() => undefined);
    await next;
  }

  private async actionInner(seat: number, action: "fold" | "check" | "call" | "bet" | "raise" | "allIn"): Promise<void> {
    if (!this.hand) throw new Error("no hand in progress");
    switch (action) {
      case "fold":   this.hand.fold(seat); break;
      case "check":  this.hand.check(seat); break;
      case "call":   this.hand.call(seat); break;
      case "bet":    this.hand.bet(seat); break;
      case "raise":  this.hand.raise(seat); break;
      case "allIn":  this.hand.allIn(seat); break;
    }
    await this.flushPotPostings();
    if (this.hand.isComplete()) await this.finishHand();
    this.onUpdate();
  }

  private async flushPotPostings(): Promise<void> {
    if (!this.handDbId || !this.hand) return;
    const pot = await systemAccount("GAME_POT", `${this.config.tableId}-hand-${this.handDbId}`);
    const contribs = this.hand.contributionsBySeat();
    for (const [seat, contributed] of contribs) {
      const prev = this.committedMirror.get(seat) ?? 0n;
      const delta = contributed - prev;
      if (delta <= 0n) continue;
      const seatAcct = await systemAccount("GAME_POT", `${this.config.tableId}-seat-${seat}`);
      try {
        await postJournal({
          kind: "BET",
          idempotencyKey: `pot:${this.handDbId}:${seat}:${contributed}`,
          links: { handId: this.handDbId },
          postings: [
            { accountId: seatAcct.id, amountMinor: -delta, currency: "USD" },
            { accountId: pot.id,       amountMinor:  delta, currency: "USD" },
          ],
        });
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
      }
      this.committedMirror.set(seat, contributed);
    }
  }

  private async finishHand(): Promise<void> {
    if (!this.hand || !this.handDbId) return;
    const result = this.hand.settle();
    const handDbId = this.handDbId;
    const pot = await systemAccount("GAME_POT", `${this.config.tableId}-hand-${handDbId}`);
    const rakeAcct = await systemAccount("RAKE", this.config.tableId);

    const postings: Array<{ accountId: string; amountMinor: bigint; currency: string }> = [];
    if (result.rakeMinor > 0n) {
      postings.push({ accountId: pot.id,      amountMinor: -result.rakeMinor, currency: "USD" });
      postings.push({ accountId: rakeAcct.id, amountMinor:  result.rakeMinor, currency: "USD" });
    }
    let payoutsTotal = 0n;
    for (const share of result.shares) {
      if (share.payoutMinor <= 0n) continue;
      const seat = Array.from(this.seats.values()).find((s) => s.userId === share.userId);
      if (!seat) continue;
      const seatAcct = await systemAccount("GAME_POT", `${this.config.tableId}-seat-${seat.seat}`);
      postings.push({ accountId: pot.id,      amountMinor: -share.payoutMinor, currency: "USD" });
      postings.push({ accountId: seatAcct.id, amountMinor:  share.payoutMinor, currency: "USD" });
      seat.stackMinor += share.payoutMinor;
      payoutsTotal += share.payoutMinor;
    }
    const residue = result.potTotal - result.rakeMinor - payoutsTotal;
    if (residue < 0n) {
      throw new Error(`Stud hand ${handDbId} settlement bug: paid out ${payoutsTotal + result.rakeMinor} from pot ${result.potTotal}`);
    }
    if (residue > 0n) {
      postings.push({ accountId: pot.id,      amountMinor: -residue, currency: "USD" });
      postings.push({ accountId: rakeAcct.id, amountMinor:  residue, currency: "USD" });
    }

    await prisma.$transaction(async (tx) => {
      await postJournal({
        kind: "PAYOUT",
        idempotencyKey: `stud-settle:${handDbId}`,
        links: { handId: handDbId },
        postings,
        tx,
      });
      await tx.hand.update({
        where: { id: handDbId },
        data: {
          endedAt: new Date(),
          potMinor: result.potTotal,
          rakeMinor: result.rakeMinor + (residue > 0n ? residue : 0n),
          seedReveal: result.reveal.seed,
        },
      });
    });

    this.hand = null;
    this.handDbId = null;
    if (this.disposed) return;
    this.nextHandTimer = setTimeout(() => {
      this.nextHandTimer = null;
      this.startHand().catch((e) => {
        console.error(`[stud-room ${this.config.tableId}] startHand failed:`, e);
      });
    }, NEXT_HAND_DELAY_MS);
  }
}
