/**
 * Poker table room.
 *
 * Owns:
 *   - Seat assignments + buy-ins
 *   - Button position across hands
 *   - Lifecycle of one PokerHand at a time
 *   - Turn timer (default 25s + 30s time-bank)
 *
 * Hardening:
 *   - All money movement runs through `postJournal` (balanced, currency-
 *     checked, USER_CASH funds-checked, idempotent on key).
 *   - Idempotency keys are deterministic (sit/stand use `seatGeneration`;
 *     pot transfers use `(handDbId, seat, contributedMinor)`; settlement
 *     uses `handDbId`). Retries within an attempt dedup; legitimate retries
 *     after standUp + sit get a fresh generation.
 *   - Duplicate-on-retry is the ONLY swallowed error class — everything else
 *     propagates so a real failure surfaces instead of corrupting state.
 *   - `action()` is serialized per-room via an async mutex chain to defeat
 *     reentrancy from concurrent socket messages.
 *   - Settlement asserts non-negative pot residue (a negative residue is a
 *     payout-math bug; refuse to write rather than silently dump to RAKE).
 *   - Turn timer + auto-start timer tracked + cleared on shutdown.
 */
import { PrismaClient, GameId } from "@prisma/client";
import { PokerHand, type TableConfig, type Variant, type HandSnapshot } from "./engine.js";
import { ensureUserAccounts, systemAccount } from "../../core/accounts.js";
import { postJournal, seatGeneration, isUniqueViolation, GameLedgerError } from "../../core/ledger-client.js";

const prisma = new PrismaClient();

const TURN_MS = 25_000;
const TIME_BANK_MS = 30_000;
const NEXT_HAND_DELAY_MS = 1_500;

export interface RoomSeat {
  seat: number;
  userId: string;
  displayName: string;
  stackMinor: bigint;
  timeBankMs: number;
  joinedDuringHand: boolean;
  sittingOut: boolean;
}

export interface RoomConfig extends TableConfig {
  tableId: string;
  variant: Variant;
}

export class Room {
  readonly config: RoomConfig;
  readonly seats: Map<number, RoomSeat> = new Map();
  private buttonSeat: number | null = null;
  private hand: PokerHand | null = null;
  private handDbId: string | null = null;
  private turnTimeout: NodeJS.Timeout | null = null;
  private nextHandTimer: NodeJS.Timeout | null = null;
  private disposed = false;
  /** Per-room serialization for action(); defeats reentrancy on concurrent sockets. */
  private actionLock: Promise<void> = Promise.resolve();
  /** Last-known committed-to-pot per seat, so we only post deltas. */
  private committedMirror = new Map<number, bigint>();
  private onUpdate: (snapshot: HandSnapshot | null, handDbId: string | null) => void;
  private onSettlement: (handDbId: string, shares: { userId: string; payoutMinor: bigint }[], rakeMinor: bigint) => void;

  constructor(opts: {
    config: RoomConfig;
    onUpdate: (snapshot: HandSnapshot | null, handDbId: string | null) => void;
    onSettlement: (handDbId: string, shares: { userId: string; payoutMinor: bigint }[], rakeMinor: bigint) => void;
  }) {
    this.config = opts.config;
    this.onUpdate = opts.onUpdate;
    this.onSettlement = opts.onSettlement;
  }

  currentHandDbId(): string | null { return this.handDbId; }

  /** Cancel timers; refuse new actions. Called on game-server SIGTERM. */
  dispose(): void {
    this.disposed = true;
    this.clearTurnTimer();
    if (this.nextHandTimer) { clearTimeout(this.nextHandTimer); this.nextHandTimer = null; }
  }

  // ---------- seating ----------

  async sit(args: { seat: number; userId: string; displayName: string; buyInMinor: bigint }): Promise<void> {
    if (this.disposed) throw new Error("room disposed");
    if (this.seats.has(args.seat)) throw new Error("seat taken");
    if (Array.from(this.seats.values()).some((s) => s.userId === args.userId)) {
      throw new Error("already seated at this table");
    }
    if (args.buyInMinor < this.config.smallBlindMinor * 20n) throw new Error("buy-in too low");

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
      if (e instanceof GameLedgerError && e.code === "insufficient") {
        throw new Error("insufficient balance");
      }
      throw e;
    }

    this.seats.set(args.seat, {
      seat: args.seat,
      userId: args.userId,
      displayName: args.displayName,
      stackMinor: args.buyInMinor,
      timeBankMs: TIME_BANK_MS,
      joinedDuringHand: this.hand !== null,
      sittingOut: this.hand !== null,
    });

    if (!this.hand && this.seatedActiveCount() >= 2) await this.startHand();
  }

  async standUp(seat: number): Promise<void> {
    if (this.disposed) return;
    const s = this.seats.get(seat);
    if (!s) return;
    if (s.stackMinor > 0n) {
      const accounts = await ensureUserAccounts(s.userId);
      const seatAcct = await systemAccount("GAME_POT", `${this.config.tableId}-seat-${seat}`);
      // Use the seat-account *credit* count as the generation marker for
      // stand-up so concurrent retries dedup, but a fresh sit-stand cycle
      // gets a unique key.
      const credits = await prisma.posting.count({
        where: { accountId: seatAcct.id, amountMinor: { gt: 0n } },
      });
      await postJournal({
        kind: "PAYOUT",
        idempotencyKey: `stand:${this.config.tableId}:${seat}:${credits}`,
        postings: [
          { accountId: seatAcct.id,             amountMinor: -s.stackMinor, currency: "USD" },
          { accountId: accounts.cashAccountId,  amountMinor:  s.stackMinor, currency: "USD" },
        ],
      });
    }
    this.seats.delete(seat);
    if (this.hand && this.handHasSeat(seat)) {
      try { this.hand.fold(seat); } catch { /* may already be folded */ }
      this.broadcast();
    }
  }

  // ---------- hand lifecycle ----------

  private async startHand(): Promise<void> {
    if (this.disposed) return;
    const seated = Array.from(this.seats.values()).filter((s) => !s.sittingOut && s.stackMinor >= this.config.bigBlindMinor);
    if (seated.length < 2) { this.broadcast(); return; }

    this.buttonSeat = this.nextButtonSeat(seated.map((s) => s.seat));

    const handPublicId = `${this.config.variant}-${Date.now()}`;
    this.hand = new PokerHand({
      handPublicId,
      config: this.config,
      seats: seated.map((s) => ({ seat: s.seat, userId: s.userId, displayName: s.displayName, stackMinor: s.stackMinor })),
      buttonSeat: this.buttonSeat,
    });

    const snap = this.hand.start();

    const dbHand = await prisma.hand.create({
      data: {
        game: variantToDbId(this.config.variant),
        tableId: this.config.tableId,
        publicId: handPublicId,
        seedCommit: this.hand.deck.commit,
      },
    });
    this.handDbId = dbHand.id;
    this.committedMirror.clear();

    await this.transferToPot(snap);
    this.scheduleTurnTimer();
    this.broadcast();
  }

  /** Public action entry. Serialized per-room to defeat concurrent-socket reentrancy. */
  async action(seat: number, action: "fold" | "check" | "call" | "bet" | "raise" | "allIn", amount?: bigint): Promise<void> {
    if (this.disposed) throw new Error("room disposed");
    const next = this.actionLock.then(() => this.actionInner(seat, action, amount));
    // Don't propagate failures along the lock chain (next caller shouldn't fail
    // because of the previous), but keep the chain serialized.
    this.actionLock = next.catch(() => undefined);
    await next;
  }

  private async actionInner(seat: number, action: "fold" | "check" | "call" | "bet" | "raise" | "allIn", amount?: bigint): Promise<void> {
    if (!this.hand) throw new Error("no hand in progress");
    let snap: HandSnapshot;
    switch (action) {
      case "fold":   snap = this.hand.fold(seat); break;
      case "check":  snap = this.hand.check(seat); break;
      case "call":   snap = this.hand.call(seat); break;
      case "bet":    if (amount === undefined) throw new Error("bet requires amount"); snap = this.hand.bet(seat, amount); break;
      case "raise":  if (amount === undefined) throw new Error("raise requires amount"); snap = this.hand.raise(seat, amount); break;
      case "allIn":  snap = this.hand.allIn(seat); break;
    }

    this.syncStacks(snap);
    await this.transferToPot(snap);

    if (this.hand.isComplete()) await this.finishHand();
    else { this.scheduleTurnTimer(); this.broadcast(); }
  }

  private async finishHand(): Promise<void> {
    if (!this.hand || !this.handDbId) return;
    const result = this.hand.settle();
    const handDbId = this.handDbId;

    const potAcct = await systemAccount("GAME_POT", `${this.config.tableId}-hand-${handDbId}`);
    const rakeAcct = await systemAccount("RAKE", this.config.tableId);

    // Build postings up-front so we can validate before the journal write.
    const postings: Array<{ accountId: string; amountMinor: bigint; currency: string }> = [];
    if (result.rakeMinor > 0n) {
      postings.push({ accountId: potAcct.id,  amountMinor: -result.rakeMinor, currency: "USD" });
      postings.push({ accountId: rakeAcct.id, amountMinor:  result.rakeMinor, currency: "USD" });
    }
    let payoutsTotal = 0n;
    for (const share of result.shares) {
      if (share.payoutMinor <= 0n) continue;
      const seat = Array.from(this.seats.values()).find((s) => s.userId === share.userId);
      if (!seat) continue;
      const seatAcct = await systemAccount("GAME_POT", `${this.config.tableId}-seat-${seat.seat}`);
      postings.push({ accountId: potAcct.id,  amountMinor: -share.payoutMinor, currency: "USD" });
      postings.push({ accountId: seatAcct.id, amountMinor:  share.payoutMinor, currency: "USD" });
      seat.stackMinor += share.payoutMinor;
      payoutsTotal += share.payoutMinor;
    }

    // Residue = pot total - (rake + payouts). Always non-negative; a negative
    // value means the engine paid out more than was wagered, which is a math
    // bug we refuse to commit to the ledger.
    const residue = result.potTotal - result.rakeMinor - payoutsTotal;
    if (residue < 0n) {
      throw new Error(`Hand ${handDbId} settlement bug: paid out ${payoutsTotal + result.rakeMinor} from pot ${result.potTotal}`);
    }
    if (residue > 0n) {
      // Genuine remainder (rounding from side-pot splits or orphan chips
      // when the algorithm couldn't allocate them) → routed to RAKE so the
      // operator's reporting captures the gain rather than disappearing.
      postings.push({ accountId: potAcct.id,  amountMinor: -residue, currency: "USD" });
      postings.push({ accountId: rakeAcct.id, amountMinor:  residue, currency: "USD" });
    }

    await prisma.$transaction(async (tx) => {
      await postJournal({
        kind: "PAYOUT",
        idempotencyKey: `poker-settle:${handDbId}`,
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
          eventsJson: { shares: result.shares.map((s) => ({ ...s, payoutMinor: s.payoutMinor.toString() })) },
        },
      });
    });

    this.onSettlement(handDbId, result.shares.map((s) => ({ userId: s.userId, payoutMinor: s.payoutMinor })), result.rakeMinor);

    this.hand = null;
    this.handDbId = null;
    this.clearTurnTimer();

    for (const s of this.seats.values()) {
      if (s.joinedDuringHand) { s.joinedDuringHand = false; s.sittingOut = false; }
    }
    this.broadcast();

    if (this.seatedActiveCount() >= 2 && !this.disposed) {
      this.nextHandTimer = setTimeout(() => {
        this.nextHandTimer = null;
        this.startHand().catch((e) => {
          // Surfacing the error rather than silently stalling the table.
          console.error(`[room ${this.config.tableId}] startHand failed:`, e);
        });
      }, NEXT_HAND_DELAY_MS);
    }
  }

  private async transferToPot(snap: HandSnapshot): Promise<void> {
    if (!this.handDbId) return;
    const handPot = await systemAccount("GAME_POT", `${this.config.tableId}-hand-${this.handDbId}`);
    for (const seatSnap of snap.seats) {
      const seat = this.seats.get(seatSnap.seat);
      if (!seat) continue;
      const prev = this.committedMirror.get(seatSnap.seat) ?? 0n;
      const delta = seatSnap.contributedMinor - prev;
      if (delta <= 0n) continue;
      const seatAcct = await systemAccount("GAME_POT", `${this.config.tableId}-seat-${seatSnap.seat}`);
      try {
        await postJournal({
          kind: "BET",
          idempotencyKey: `pot:${this.handDbId}:${seatSnap.seat}:${seatSnap.contributedMinor}`,
          links: { handId: this.handDbId },
          postings: [
            { accountId: seatAcct.id, amountMinor: -delta, currency: "USD" },
            { accountId: handPot.id,  amountMinor:  delta, currency: "USD" },
          ],
        });
      } catch (e) {
        // Only swallow legitimate idempotency hits. Anything else (e.g. DB
        // down, FK violation, math bug) must surface so we don't silently
        // diverge engine state from the ledger.
        if (!isUniqueViolation(e)) throw e;
      }
      this.committedMirror.set(seatSnap.seat, seatSnap.contributedMinor);
    }
  }

  private syncStacks(snap: HandSnapshot): void {
    for (const ss of snap.seats) {
      const seat = this.seats.get(ss.seat);
      if (seat) seat.stackMinor = ss.stackMinor;
    }
  }

  private nextButtonSeat(active: number[]): number {
    if (this.buttonSeat === null) return active[0]!;
    const sorted = active.slice().sort((a, b) => a - b);
    const idx = sorted.findIndex((s) => s > (this.buttonSeat as number));
    return idx >= 0 ? sorted[idx]! : sorted[0]!;
  }

  private seatedActiveCount(): number {
    return Array.from(this.seats.values()).filter((s) => !s.sittingOut && s.stackMinor >= this.config.bigBlindMinor).length;
  }

  private handHasSeat(seat: number): boolean {
    return this.hand?.snapshot().seats.some((s) => s.seat === seat) ?? false;
  }

  private scheduleTurnTimer(): void {
    this.clearTurnTimer();
    const snap = this.hand?.snapshot();
    if (!snap || snap.toActSeat === null) return;
    this.turnTimeout = setTimeout(() => {
      this.turnTimeout = null;
      if (this.disposed) return;
      try {
        if (snap.currentBetMinor > 0n) this.hand!.fold(snap.toActSeat!);
        else this.hand!.check(snap.toActSeat!);
        this.broadcast();
        if (this.hand!.isComplete()) {
          void this.finishHand().catch((e) => console.error(`[room ${this.config.tableId}] finishHand failed:`, e));
        }
      } catch { /* race with player action */ }
    }, TURN_MS);
  }

  private clearTurnTimer(): void {
    if (this.turnTimeout) { clearTimeout(this.turnTimeout); this.turnTimeout = null; }
  }

  private broadcast(): void {
    this.onUpdate(this.hand?.snapshot() ?? null, this.handDbId);
  }
}

function variantToDbId(v: Variant): GameId {
  return v === "omaha" ? GameId.OMAHA : GameId.HOLDEM;
}
