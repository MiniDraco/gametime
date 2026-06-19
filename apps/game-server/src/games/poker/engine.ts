/**
 * Hold'em / Omaha engine — single-table state machine.
 *
 * Variant differences:
 *   - hold'em: 2 hole cards, board of 5, hand evaluated as best 5 of 7.
 *   - omaha:   4 hole cards, board of 5, must use exactly 2 hole + 3 board.
 *
 * Stud is a separate engine (no community cards, different deal pattern).
 *
 * Side-pot algorithm (standard "Marina del Rey"):
 *   1. Sort all-in/active contributions ascending.
 *   2. Build pots by walking those amounts: each pot is `(level - prev) × eligibleCount`.
 *   3. A player is eligible for pot N if they contributed at least the level of pot N
 *      AND they did not fold before showdown.
 *
 * Rake (drop-style cap): rakePercent of total pot, capped at rakeCapMinor;
 * no-flop-no-drop: zero rake if hand ends preflop with everyone folding.
 */
import type { Card } from "@gametime/shared/cards";
import { SingleDeck } from "../../core/deck.js";
import { evaluate7, evaluateOmaha, type Eval } from "./eval.js";
import { buildSidePots } from "./sidepots.js";

export type Variant = "holdem" | "omaha";
export type Street = "preflop" | "flop" | "turn" | "river" | "showdown" | "idle";
export type BettingMode = "no-limit" | "pot-limit" | "fixed-limit";

export interface SeatState {
  seat: number;
  userId: string;
  displayName: string;
  stackMinor: bigint;
  hole: Card[];
  /** Total committed THIS street. Reset between streets. */
  committedMinor: bigint;
  /** Total committed THIS hand. Used for side-pot construction. */
  contributedMinor: bigint;
  hasActed: boolean;
  folded: boolean;
  allIn: boolean;
  sittingOut: boolean;
}

export interface TableConfig {
  variant: Variant;
  bettingMode: BettingMode;
  smallBlindMinor: bigint;
  bigBlindMinor: bigint;
  rakePercent: number;     // basis points; 500 = 5%
  rakeCapMinor: bigint;
  maxSeats: number;
}

export interface SettlementShare {
  userId: string;
  payoutMinor: bigint;
  potIndex: number;
}

export interface HandSnapshot {
  street: Street;
  community: Card[];
  potMinor: bigint;
  toActSeat: number | null;
  seats: SeatState[];
  /** Per-street current "to call" amount. */
  currentBetMinor: bigint;
  /** Most recent raise size — controls min-raise on a re-raise. */
  lastRaiseMinor: bigint;
}

export class PokerHand {
  readonly handPublicId: string;
  readonly config: TableConfig;
  readonly deck: SingleDeck;
  readonly seatsAtStart: number[];           // seat indices that started the hand
  readonly buttonSeat: number;
  private seats: Map<number, SeatState> = new Map();
  private community: Card[] = [];
  private street: Street = "preflop";
  private currentBet: bigint = 0n;
  private lastRaise: bigint = 0n;
  private toAct: number | null = null;
  private actionOrder: number[] = [];        // rotation order of remaining actors
  private actionIdx = 0;
  private settled = false;

  constructor(opts: {
    handPublicId: string;
    config: TableConfig;
    seats: Array<{ seat: number; userId: string; displayName: string; stackMinor: bigint }>;
    buttonSeat: number;
    deck?: SingleDeck;
  }) {
    this.handPublicId = opts.handPublicId;
    this.config = opts.config;
    this.deck = opts.deck ?? new SingleDeck();
    this.buttonSeat = opts.buttonSeat;
    this.seatsAtStart = opts.seats.map((s) => s.seat).sort((a, b) => a - b);
    for (const s of opts.seats) {
      this.seats.set(s.seat, {
        seat: s.seat,
        userId: s.userId,
        displayName: s.displayName,
        stackMinor: s.stackMinor,
        hole: [],
        committedMinor: 0n,
        contributedMinor: 0n,
        hasActed: false,
        folded: false,
        allIn: false,
        sittingOut: false,
      });
    }
  }

  /** Post blinds, deal hole cards, set first actor to UTG (or BB heads-up). */
  start(): HandSnapshot {
    const order = rotateFromButton(this.seatsAtStart, this.buttonSeat);
    if (order.length < 2) throw new Error("need at least 2 players");

    // Heads-up: button is SB.
    const headsUp = order.length === 2;
    const sbSeat = headsUp ? order[0]! : order[1]!;
    const bbSeat = headsUp ? order[1]! : order[2]!;

    this.postForced(sbSeat, this.config.smallBlindMinor);
    this.postForced(bbSeat, this.config.bigBlindMinor);
    this.currentBet = this.config.bigBlindMinor;
    this.lastRaise = this.config.bigBlindMinor;

    // Deal hole cards.
    const holeSize = this.config.variant === "omaha" ? 4 : 2;
    for (let r = 0; r < holeSize; r++) {
      for (const seat of order) {
        this.seats.get(seat)!.hole.push(this.deck.draw());
      }
    }

    // First to act preflop: UTG (seat after BB), or in heads-up the SB/button.
    const firstIdx = headsUp ? 0 : 3;
    this.actionOrder = order.slice();
    this.actionIdx = firstIdx % order.length;
    this.toAct = this.actionOrder[this.actionIdx]!;
    return this.snapshot();
  }

  fold(seat: number): HandSnapshot {
    const s = this.requireToAct(seat);
    s.folded = true;
    s.hasActed = true;
    this.advanceOrAdvanceStreet();
    return this.snapshot();
  }

  check(seat: number): HandSnapshot {
    const s = this.requireToAct(seat);
    if (s.committedMinor < this.currentBet) throw new Error("cannot check, must call or fold");
    s.hasActed = true;
    this.advanceOrAdvanceStreet();
    return this.snapshot();
  }

  call(seat: number): HandSnapshot {
    const s = this.requireToAct(seat);
    const need = this.currentBet - s.committedMinor;
    if (need <= 0n) throw new Error("nothing to call");
    const pay = need > s.stackMinor ? s.stackMinor : need;
    this.commit(s, pay);
    s.hasActed = true;
    this.advanceOrAdvanceStreet();
    return this.snapshot();
  }

  /**
   * Bet (open the betting on a street with no current bet).
   * `toMinor` is the new currentBet target.
   */
  bet(seat: number, toMinor: bigint): HandSnapshot {
    const s = this.requireToAct(seat);
    if (this.currentBet > 0n) throw new Error("cannot bet, must raise");
    const minBet = this.config.bigBlindMinor;
    if (toMinor < minBet && toMinor < s.stackMinor) throw new Error(`bet must be >= ${minBet}`);
    if (toMinor > s.stackMinor) throw new Error("not enough chips");
    this.checkSizing(toMinor, /*isRaise*/ false, s);
    this.commit(s, toMinor - s.committedMinor);
    this.currentBet = s.committedMinor;
    this.lastRaise = this.currentBet;
    s.hasActed = true;
    this.markOthersActedFalse(seat);
    this.advanceOrAdvanceStreet();
    return this.snapshot();
  }

  raise(seat: number, toMinor: bigint): HandSnapshot {
    const s = this.requireToAct(seat);
    if (this.currentBet === 0n) throw new Error("cannot raise, must bet");
    const minTo = this.currentBet + this.lastRaise;
    if (toMinor < minTo && toMinor < s.committedMinor + s.stackMinor) {
      throw new Error(`raise must be at least ${minTo}`);
    }
    if (toMinor > s.committedMinor + s.stackMinor) throw new Error("not enough chips");
    this.checkSizing(toMinor, /*isRaise*/ true, s);
    const incremental = toMinor - s.committedMinor;
    this.commit(s, incremental);
    this.lastRaise = s.committedMinor - this.currentBet;
    this.currentBet = s.committedMinor;
    s.hasActed = true;
    this.markOthersActedFalse(seat);
    this.advanceOrAdvanceStreet();
    return this.snapshot();
  }

  allIn(seat: number): HandSnapshot {
    const s = this.requireToAct(seat);
    const target = s.committedMinor + s.stackMinor;
    if (target <= this.currentBet) {
      // Treated as a (possibly short) call.
      this.commit(s, s.stackMinor);
      s.hasActed = true;
    } else {
      const incremental = s.stackMinor;
      this.commit(s, incremental);
      // If short of full raise, still legal as all-in but lastRaise tracks normally.
      const newRaise = s.committedMinor - this.currentBet;
      if (newRaise >= this.lastRaise) {
        this.lastRaise = newRaise;
        this.markOthersActedFalse(seat);
      }
      this.currentBet = s.committedMinor;
      s.hasActed = true;
    }
    this.advanceOrAdvanceStreet();
    return this.snapshot();
  }

  isComplete(): boolean { return this.settled; }

  /**
   * Compute the winners and side-pot distribution. Call only after the hand
   * has reached showdown OR everyone but one folded.
   */
  settle(): { shares: SettlementShare[]; rakeMinor: bigint; potTotal: bigint; reveal: { seed: string; commit: string } } {
    const seats = Array.from(this.seats.values());
    const live = seats.filter((s) => !s.folded);
    const totalPot = seats.reduce((acc, s) => acc + s.contributedMinor, 0n);

    // No-flop-no-drop: if hand ended preflop, no rake.
    let rakeMinor = 0n;
    if (this.community.length >= 3) {
      rakeMinor = (totalPot * BigInt(this.config.rakePercent)) / 10_000n;
      if (rakeMinor > this.config.rakeCapMinor) rakeMinor = this.config.rakeCapMinor;
    }
    const distributable = totalPot - rakeMinor;

    // Single live player: gets the whole pot (minus rake).
    if (live.length === 1) {
      this.settled = true;
      this.street = "showdown";
      return {
        shares: [{ userId: live[0]!.userId, payoutMinor: distributable, potIndex: 0 }],
        rakeMinor,
        potTotal: totalPot,
        reveal: { seed: this.deck.seed, commit: this.deck.commit },
      };
    }

    // Build side pots via shared, unit-tested helper.
    const contributions = new Map<number, bigint>(seats.map((s) => [s.seat, s.contributedMinor]));
    const foldedSeats = new Set<number>(seats.filter((s) => s.folded).map((s) => s.seat));
    const pots = buildSidePots({ contributions, foldedSeats });

    // Orphan-pot reconciliation: a pot piece with no eligible seats means
    // every contributor at that level folded. Standard rule: roll those
    // chips into the next-largest pot that still has eligible seats. If no
    // pot has eligible seats (impossible at showdown — `live.length >= 2`
    // guard above already short-circuits on a single live player), the
    // chips become rake.
    for (let i = 0; i < pots.length; i++) {
      const pot = pots[i]!;
      if (!pot.orphan || pot.amount <= 0n) continue;
      // Walk backwards (larger pots first) for the next live pot.
      let absorbed = false;
      for (let j = pots.length - 1; j >= 0; j--) {
        if (j === i) continue;
        if (!pots[j]!.orphan && pots[j]!.amount > 0n) {
          pots[j]!.amount += pot.amount;
          pot.amount = 0n;
          absorbed = true;
          break;
        }
      }
      if (!absorbed) {
        // Sweep to rake (bumps the existing rakeMinor; will be reflected in
        // the rake-deduction loop below).
        rakeMinor += pot.amount;
        pot.amount = 0n;
      }
    }

    // Subtract rake proportionally from pots (largest first). Orphans are
    // already drained so this loop never sees one.
    let rakeRemaining = rakeMinor;
    for (let i = pots.length - 1; i >= 0 && rakeRemaining > 0n; i--) {
      const take = pots[i]!.amount < rakeRemaining ? pots[i]!.amount : rakeRemaining;
      pots[i]!.amount = pots[i]!.amount - take;
      rakeRemaining -= take;
    }

    // For each pot, evaluate eligible hands and split.
    const shares: SettlementShare[] = [];
    for (let i = 0; i < pots.length; i++) {
      const pot = pots[i]!;
      if (pot.amount <= 0n || pot.eligibleSeats.length === 0) continue;
      const evals = pot.eligibleSeats.map((seat) => {
        const s = this.seats.get(seat)!;
        const ev = this.config.variant === "omaha"
          ? evaluateOmaha(s.hole, this.community)
          : evaluate7([...s.hole, ...this.community]);
        return { seat, ev };
      });
      const bestScore = Math.max(...evals.map((e) => e.ev.score));
      const winners = evals.filter((e) => e.ev.score === bestScore);
      const split = pot.amount / BigInt(winners.length);
      const remainder = pot.amount - split * BigInt(winners.length);
      // Award split to each winner; remainder to the seat closest to the left of button.
      const orderFromButton = rotateFromButton(this.seatsAtStart, this.buttonSeat);
      const winnerSeats = new Set(winners.map((w) => w.seat));
      const remainderSeat = orderFromButton.find((s) => winnerSeats.has(s));
      for (const w of winners) {
        const extra = w.seat === remainderSeat ? remainder : 0n;
        const userId = this.seats.get(w.seat)!.userId;
        shares.push({ userId, payoutMinor: split + extra, potIndex: i });
      }
    }

    this.settled = true;
    this.street = "showdown";
    return { shares, rakeMinor, potTotal: totalPot, reveal: { seed: this.deck.seed, commit: this.deck.commit } };
  }

  snapshot(): HandSnapshot {
    return {
      street: this.street,
      community: this.community.slice(),
      potMinor: Array.from(this.seats.values()).reduce((acc, s) => acc + s.contributedMinor, 0n),
      toActSeat: this.toAct,
      seats: Array.from(this.seats.values()).map((s) => ({ ...s, hole: s.hole.slice() })),
      currentBetMinor: this.currentBet,
      lastRaiseMinor: this.lastRaise,
    };
  }

  // ---------- internals ----------

  private postForced(seat: number, amount: bigint): void {
    const s = this.seats.get(seat)!;
    const pay = amount > s.stackMinor ? s.stackMinor : amount;
    this.commit(s, pay);
  }

  private commit(s: SeatState, amount: bigint): void {
    if (amount <= 0n) return;
    if (amount > s.stackMinor) amount = s.stackMinor;
    s.stackMinor -= amount;
    s.committedMinor += amount;
    s.contributedMinor += amount;
    if (s.stackMinor === 0n) s.allIn = true;
  }

  private requireToAct(seat: number): SeatState {
    if (this.toAct !== seat) throw new Error("not your turn");
    const s = this.seats.get(seat);
    if (!s) throw new Error("no such seat");
    if (s.folded || s.allIn) throw new Error("cannot act");
    return s;
  }

  private markOthersActedFalse(exceptSeat: number): void {
    for (const s of this.seats.values()) {
      if (s.seat !== exceptSeat && !s.folded && !s.allIn) s.hasActed = false;
    }
  }

  private advanceOrAdvanceStreet(): void {
    // If only one live player remains, settle immediately.
    const live = Array.from(this.seats.values()).filter((s) => !s.folded);
    if (live.length === 1) {
      this.toAct = null;
      this.settle();
      return;
    }

    // Players still able to act this street: not folded, not all-in, hasActed=false OR committed<currentBet.
    const owe = (s: SeatState): boolean => !s.folded && !s.allIn && (!s.hasActed || s.committedMinor < this.currentBet);
    const owing = Array.from(this.seats.values()).filter(owe);
    if (owing.length === 0) { this.advanceStreet(); return; }

    // Find next actor in rotation.
    const order = this.actionOrder;
    for (let i = 1; i <= order.length; i++) {
      const cand = order[(this.actionIdx + i) % order.length]!;
      const s = this.seats.get(cand)!;
      if (owe(s)) { this.toAct = cand; this.actionIdx = (this.actionIdx + i) % order.length; return; }
    }
    this.advanceStreet();
  }

  private advanceStreet(): void {
    // Reset committed for the street (already accumulated in contributedMinor).
    for (const s of this.seats.values()) {
      s.committedMinor = 0n;
      if (!s.folded && !s.allIn) s.hasActed = false;
    }
    this.currentBet = 0n;
    this.lastRaise = this.config.bigBlindMinor;

    // If two or more players are still live but only one (or zero) can act,
    // run out the remaining streets and go to showdown.
    const liveActors = Array.from(this.seats.values()).filter((s) => !s.folded && !s.allIn);

    if (this.street === "preflop") {
      this.community.push(this.deck.draw(), this.deck.draw(), this.deck.draw());
      this.street = "flop";
    } else if (this.street === "flop") {
      this.community.push(this.deck.draw());
      this.street = "turn";
    } else if (this.street === "turn") {
      this.community.push(this.deck.draw());
      this.street = "river";
    } else if (this.street === "river") {
      this.street = "showdown";
      this.toAct = null;
      this.settle();
      return;
    }

    if (liveActors.length < 2) {
      // Run out remaining streets without action.
      this.advanceStreet();
      return;
    }

    // Postflop first to act: first non-folded seat left of button.
    const post = rotateFromButton(this.seatsAtStart, this.buttonSeat).filter((seat) => {
      const s = this.seats.get(seat)!;
      return !s.folded && !s.allIn;
    });
    this.actionOrder = post;
    this.actionIdx = 0;
    this.toAct = post[0] ?? null;
    if (!this.toAct) this.advanceStreet();
  }

  private checkSizing(toMinor: bigint, isRaise: boolean, s: SeatState): void {
    if (this.config.bettingMode === "no-limit") return;
    if (this.config.bettingMode === "fixed-limit") {
      // Fixed limit: bet/raise size locked to street unit (BB preflop+flop, 2*BB turn+river).
      const unit = (this.street === "turn" || this.street === "river")
        ? this.config.bigBlindMinor * 2n
        : this.config.bigBlindMinor;
      const expected = isRaise ? this.currentBet + unit : unit;
      if (toMinor !== expected && toMinor < s.committedMinor + s.stackMinor) {
        throw new Error(`fixed-limit ${isRaise ? "raise" : "bet"} must be exactly ${expected}`);
      }
      return;
    }
    // pot-limit: max raise = pot + amount-to-call after the call.
    const potBefore = Array.from(this.seats.values()).reduce((acc, x) => acc + x.contributedMinor, 0n);
    const callNeeded = this.currentBet - s.committedMinor;
    const maxIncrement = potBefore + callNeeded * 2n;
    const maxTotal = s.committedMinor + (callNeeded > 0n ? callNeeded : 0n) + maxIncrement;
    if (toMinor > maxTotal && toMinor < s.committedMinor + s.stackMinor) {
      throw new Error(`pot-limit cap is ${maxTotal}`);
    }
  }
}

// ---------- helpers ----------

function rotateFromButton(seats: number[], button: number): number[] {
  const sorted = seats.slice().sort((a, b) => a - b);
  const idx = sorted.indexOf(button);
  if (idx < 0) return sorted;
  return [...sorted.slice(idx + 1), ...sorted.slice(0, idx + 1)];
}
