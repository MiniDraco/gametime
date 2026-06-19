/**
 * 7-Card Stud engine.
 *
 * Differs from Hold'em/Omaha:
 *   - No community cards.
 *   - 7 cards per player: 2 down, 4 up, 1 down. Dealt across 5 streets:
 *       3rd street: 2 down + 1 up (door)
 *       4th street: + 1 up
 *       5th street: + 1 up
 *       6th street: + 1 up
 *       7th street: + 1 down
 *   - Bring-in: lowest exposed card on 3rd posts forced bring-in (typically
 *     half of small bet); subsequent bets/raises by streets 3-4 use SB unit,
 *     5-7 use BB unit (fixed-limit). We support fixed-limit only here.
 *   - Action order on every later street: highest exposed cards leads.
 *   - Showdown: best 5 of each player's 7 cards.
 *
 * Side-pot construction reuses the same algorithm as engine.ts (we pull it
 * in via a shared helper so we don't duplicate).
 */
import type { Card } from "@gametime/shared/cards";
import { rankOf, rankValue } from "@gametime/shared/cards";
import { SingleDeck } from "../../core/deck.js";
import { evaluate7 } from "./eval.js";
import { buildSidePots } from "./sidepots.js";

export type StudStreet = "third" | "fourth" | "fifth" | "sixth" | "seventh" | "showdown" | "idle";

export interface StudSeat {
  seat: number;
  userId: string;
  displayName: string;
  stackMinor: bigint;
  /** All cards held; orientation tracked separately. */
  cards: Card[];
  /** Per-card faceUp flag, parallel to cards. */
  faceUp: boolean[];
  committedMinor: bigint;
  contributedMinor: bigint;
  hasActed: boolean;
  folded: boolean;
  allIn: boolean;
}

export interface StudConfig {
  smallBetMinor: bigint;     // betting unit on 3rd & 4th
  bigBetMinor: bigint;       // betting unit on 5th-7th
  bringInMinor: bigint;      // forced bring-in posted by lowest door card
  anteMinor: bigint;         // each seat antes before deal
  rakePercent: number;
  rakeCapMinor: bigint;
}

export class StudHand {
  readonly handPublicId: string;
  readonly config: StudConfig;
  readonly deck: SingleDeck;
  private seats: Map<number, StudSeat> = new Map();
  private street: StudStreet = "third";
  private currentBet: bigint = 0n;
  private toAct: number | null = null;
  private order: number[] = [];
  private idx = 0;
  private settled = false;

  constructor(opts: {
    handPublicId: string;
    config: StudConfig;
    seats: Array<{ seat: number; userId: string; displayName: string; stackMinor: bigint }>;
    deck?: SingleDeck;
  }) {
    this.handPublicId = opts.handPublicId;
    this.config = opts.config;
    this.deck = opts.deck ?? new SingleDeck();
    for (const s of opts.seats) {
      this.seats.set(s.seat, {
        seat: s.seat,
        userId: s.userId,
        displayName: s.displayName,
        stackMinor: s.stackMinor,
        cards: [],
        faceUp: [],
        committedMinor: 0n,
        contributedMinor: 0n,
        hasActed: false,
        folded: false,
        allIn: false,
      });
    }
  }

  start(): void {
    // Antes.
    for (const s of this.seats.values()) {
      const ante = this.config.anteMinor > s.stackMinor ? s.stackMinor : this.config.anteMinor;
      this.commit(s, ante);
    }
    // Deal 3rd street: 2 down, 1 up.
    for (let i = 0; i < 2; i++) for (const s of this.seats.values()) { s.cards.push(this.deck.draw()); s.faceUp.push(false); }
    for (const s of this.seats.values()) { s.cards.push(this.deck.draw()); s.faceUp.push(true); }

    // Bring-in: lowest exposed card; tie broken by suit order c<d<h<s.
    const bringSeat = this.lowestDoorSeat();
    const bringSeatObj = this.seats.get(bringSeat)!;
    this.commit(bringSeatObj, this.config.bringInMinor);
    this.currentBet = this.config.bringInMinor;
    bringSeatObj.hasActed = true;

    this.order = this.seatsClockwiseFrom(bringSeat).filter((seat) => seat !== bringSeat);
    this.idx = 0;
    this.toAct = this.order[0] ?? null;
  }

  fold(seat: number): void { const s = this.requireToAct(seat); s.folded = true; s.hasActed = true; this.advanceOrAdvanceStreet(); }
  check(seat: number): void { const s = this.requireToAct(seat); if (s.committedMinor < this.currentBet) throw new Error("must call"); s.hasActed = true; this.advanceOrAdvanceStreet(); }
  call(seat: number): void {
    const s = this.requireToAct(seat);
    const need = this.currentBet - s.committedMinor;
    if (need <= 0n) throw new Error("nothing to call");
    const pay = need > s.stackMinor ? s.stackMinor : need;
    this.commit(s, pay);
    s.hasActed = true;
    this.advanceOrAdvanceStreet();
  }
  bet(seat: number): void {
    const s = this.requireToAct(seat);
    if (this.currentBet > 0n && this.currentBet > this.config.bringInMinor) throw new Error("must raise");
    const unit = this.bettingUnit();
    // Complete from bring-in to small-bet, OR open at small-bet if no current bet.
    const target = this.currentBet === this.config.bringInMinor ? unit : unit;
    const incremental = target - s.committedMinor;
    this.commit(s, incremental > s.stackMinor ? s.stackMinor : incremental);
    this.currentBet = s.committedMinor;
    s.hasActed = true;
    this.markOthersUnacted(seat);
    this.advanceOrAdvanceStreet();
  }
  raise(seat: number): void {
    const s = this.requireToAct(seat);
    if (this.currentBet === 0n) throw new Error("must bet");
    const unit = this.bettingUnit();
    const target = this.currentBet + unit;
    const incremental = target - s.committedMinor;
    this.commit(s, incremental > s.stackMinor ? s.stackMinor : incremental);
    this.currentBet = s.committedMinor;
    s.hasActed = true;
    this.markOthersUnacted(seat);
    this.advanceOrAdvanceStreet();
  }
  allIn(seat: number): void {
    const s = this.requireToAct(seat);
    this.commit(s, s.stackMinor);
    s.hasActed = true;
    if (s.committedMinor > this.currentBet) {
      this.currentBet = s.committedMinor;
      this.markOthersUnacted(seat);
    }
    this.advanceOrAdvanceStreet();
  }

  isComplete(): boolean { return this.settled; }

  /** Read-only contribution view for the room to flush pot postings. */
  contributionsBySeat(): Map<number, bigint> {
    const out = new Map<number, bigint>();
    for (const [seat, s] of this.seats) out.set(seat, s.contributedMinor);
    return out;
  }

  settle() {
    const seats = Array.from(this.seats.values());
    const live = seats.filter((s) => !s.folded);
    const total = seats.reduce((acc, s) => acc + s.contributedMinor, 0n);

    let rake = 0n;
    if (live.length > 1 && this.street !== "third") {
      rake = (total * BigInt(this.config.rakePercent)) / 10_000n;
      if (rake > this.config.rakeCapMinor) rake = this.config.rakeCapMinor;
    }
    const distributable = total - rake;

    if (live.length === 1) {
      this.settled = true;
      this.street = "showdown";
      return { shares: [{ userId: live[0]!.userId, payoutMinor: distributable, potIndex: 0 }], rakeMinor: rake, potTotal: total, reveal: { seed: this.deck.seed, commit: this.deck.commit } };
    }

    // Side-pot construction via shared helper.
    const contribMap = new Map<number, bigint>(seats.map((s) => [s.seat, s.contributedMinor]));
    const foldedSet = new Set<number>(seats.filter((s) => s.folded).map((s) => s.seat));
    const pots = buildSidePots({ contributions: contribMap, foldedSeats: foldedSet });

    // Orphan reconciliation: roll into the largest live pot; sweep to rake otherwise.
    for (let i = 0; i < pots.length; i++) {
      const pot = pots[i]!;
      if (!pot.orphan || pot.amount <= 0n) continue;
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
      if (!absorbed) { rake += pot.amount; pot.amount = 0n; }
    }

    let rakeRemaining = rake;
    for (let i = pots.length - 1; i >= 0 && rakeRemaining > 0n; i--) {
      const take = pots[i]!.amount < rakeRemaining ? pots[i]!.amount : rakeRemaining;
      pots[i]!.amount -= take;
      rakeRemaining -= take;
    }

    const shares: Array<{ userId: string; payoutMinor: bigint; potIndex: number }> = [];
    for (let i = 0; i < pots.length; i++) {
      const pot = pots[i]!;
      if (pot.amount <= 0n || pot.eligibleSeats.length === 0) continue;
      const evals = pot.eligibleSeats.map((seat) => {
        const s = this.seats.get(seat)!;
        return { seat, ev: evaluate7(s.cards) };
      });
      const best = Math.max(...evals.map((e) => e.ev.score));
      const winners = evals.filter((e) => e.ev.score === best);
      const split = pot.amount / BigInt(winners.length);
      const remainder = pot.amount - split * BigInt(winners.length);
      const orderSeats = this.seatsClockwiseFrom(Math.min(...this.seatsAtStart()));
      const winnerSet = new Set(winners.map((w) => w.seat));
      const remSeat = orderSeats.find((s) => winnerSet.has(s));
      for (const w of winners) {
        const extra = w.seat === remSeat ? remainder : 0n;
        shares.push({ userId: this.seats.get(w.seat)!.userId, payoutMinor: split + extra, potIndex: i });
      }
    }
    this.settled = true;
    this.street = "showdown";
    return { shares, rakeMinor: rake, potTotal: total, reveal: { seed: this.deck.seed, commit: this.deck.commit } };
  }

  // ---------- internals ----------

  private bettingUnit(): bigint {
    return this.street === "third" || this.street === "fourth"
      ? this.config.smallBetMinor
      : this.config.bigBetMinor;
  }

  private commit(s: StudSeat, amount: bigint): void {
    if (amount <= 0n) return;
    if (amount > s.stackMinor) amount = s.stackMinor;
    s.stackMinor -= amount;
    s.committedMinor += amount;
    s.contributedMinor += amount;
    if (s.stackMinor === 0n) s.allIn = true;
  }

  private requireToAct(seat: number): StudSeat {
    if (this.toAct !== seat) throw new Error("not your turn");
    const s = this.seats.get(seat);
    if (!s || s.folded || s.allIn) throw new Error("cannot act");
    return s;
  }

  private markOthersUnacted(except: number): void {
    for (const s of this.seats.values()) if (s.seat !== except && !s.folded && !s.allIn) s.hasActed = false;
  }

  private advanceOrAdvanceStreet(): void {
    const live = Array.from(this.seats.values()).filter((s) => !s.folded);
    if (live.length === 1) { this.toAct = null; this.settle(); return; }
    const owe = (s: StudSeat) => !s.folded && !s.allIn && (!s.hasActed || s.committedMinor < this.currentBet);
    if (!Array.from(this.seats.values()).some(owe)) { this.advanceStreet(); return; }
    for (let i = 1; i <= this.order.length; i++) {
      const cand = this.order[(this.idx + i) % this.order.length]!;
      const s = this.seats.get(cand)!;
      if (owe(s)) { this.toAct = cand; this.idx = (this.idx + i) % this.order.length; return; }
    }
    this.advanceStreet();
  }

  private advanceStreet(): void {
    for (const s of this.seats.values()) { s.committedMinor = 0n; if (!s.folded && !s.allIn) s.hasActed = false; }
    this.currentBet = 0n;

    switch (this.street) {
      case "third":   this.dealUpEach(); this.street = "fourth"; break;
      case "fourth":  this.dealUpEach(); this.street = "fifth"; break;
      case "fifth":   this.dealUpEach(); this.street = "sixth"; break;
      case "sixth":   this.dealDownEach(); this.street = "seventh"; break;
      case "seventh": case "showdown": case "idle":
        this.street = "showdown"; this.toAct = null; this.settle(); return;
    }
    // Action on later streets: highest exposed hand leads.
    const lead = this.highestExposedSeat();
    if (lead === null) { this.advanceStreet(); return; }
    this.order = this.seatsClockwiseFrom(lead);
    this.idx = 0;
    this.toAct = this.order[0] ?? null;
  }

  private dealUpEach(): void {
    for (const s of this.seats.values()) {
      if (s.folded) continue;
      s.cards.push(this.deck.draw()); s.faceUp.push(true);
    }
  }
  private dealDownEach(): void {
    for (const s of this.seats.values()) {
      if (s.folded) continue;
      s.cards.push(this.deck.draw()); s.faceUp.push(false);
    }
  }

  private lowestDoorSeat(): number {
    let bestSeat: number | null = null;
    let bestRank = 999;
    for (const s of this.seats.values()) {
      const door = s.cards[2]!; // index 2 is the up-card on 3rd street
      const r = rankValue(rankOf(door));
      if (r < bestRank) { bestRank = r; bestSeat = s.seat; }
    }
    return bestSeat!;
  }

  private highestExposedSeat(): number | null {
    // Score exposed cards: pairs/trips first, then high-card chain. Handles 2..5 cards.
    let bestSeat: number | null = null;
    let bestScore = -1;
    for (const s of this.seats.values()) {
      if (s.folded) continue;
      const exposed = s.cards.filter((_, i) => s.faceUp[i]);
      if (exposed.length === 0) continue;
      const score = scoreExposed(exposed);
      if (score > bestScore) { bestScore = score; bestSeat = s.seat; }
    }
    return bestSeat;
  }

  private seatsClockwiseFrom(start: number): number[] {
    const seats = Array.from(this.seats.keys()).sort((a, b) => a - b);
    const idx = seats.indexOf(start);
    if (idx < 0) return seats;
    return [...seats.slice(idx), ...seats.slice(0, idx)];
  }
  private seatsAtStart(): number[] { return Array.from(this.seats.keys()); }
}

/**
 * Score short exposed-card hands for stud "high-hand-leads" rule. Layout
 * (24 bits): [groupCount:4][groupRank:4][k1:4][k2:4][k3:4][k4:4]
 * groupCount = 4..1 (quads, trips, pair, high). groupRank = rank of the group.
 */
function scoreExposed(cards: Card[]): number {
  const ranks = cards.map((c) => rankValue(rankOf(c)));
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const grouped = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const top = grouped[0]!;
  const kickers = grouped.slice(1).map((g) => g[0]).sort((a, b) => b - a);
  let s = top[1];
  s = (s << 4) | (top[0] & 0xf);
  for (let i = 0; i < 4; i++) s = (s << 4) | ((kickers[i] ?? 0) & 0xf);
  return s;
}
