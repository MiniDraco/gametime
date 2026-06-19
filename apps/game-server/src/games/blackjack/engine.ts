/**
 * Blackjack engine — Vegas Strip baseline.
 *
 * Rules:
 *   - 6-deck shoe, reshuffle at 25% penetration
 *   - Dealer stands on soft 17 (S17)
 *   - Blackjack pays 3:2
 *   - Double on any 2 cards, including after split (DAS)
 *   - Split up to 4 hands; aces split → one card each, no resplit, no BJ
 *   - Late surrender allowed
 *   - Insurance offered when dealer up-card is Ace; pays 2:1
 *
 * State machine:
 *   betting → player → dealer → settled
 *
 * Each round is a single object; the handler owns one Round per active user
 * (one round at a time per session). Settlement returns a list of {handIdx, result, payoutMinor}
 * which the handler turns into a single PAYOUT journal.
 */
import type { Card, Rank } from "@gametime/shared/cards";
import { rankOf } from "@gametime/shared/cards";
import { Shoe } from "../../core/deck.js";

export type Phase = "betting" | "player" | "dealer" | "settled";
export type HandResult = "pending" | "win" | "lose" | "push" | "blackjack" | "bust" | "surrender";

export interface PlayerHand {
  cards: Card[];
  stakeMinor: bigint;
  isDoubled: boolean;
  fromSplit: boolean;
  fromAceSplit: boolean;
  result: HandResult;
  payoutMinor: bigint;
  /** Player chose stand / busted / blackjack — no further actions allowed. */
  closed: boolean;
}

export interface RoundView {
  roundId: string;
  phase: Phase;
  dealer: Card[];          // during player phase, only the up-card (index 0) is shown
  hands: PlayerHand[];
  activeHand: number;
  shoeCommit: string;      // published before deal
  shoeSeedReveal?: string; // populated only after settled
}

export class BlackjackRound {
  readonly roundId: string;
  private shoe: Shoe;
  private dealer: Card[] = [];
  private hands: PlayerHand[] = [];
  private active = 0;
  private phase: Phase = "betting";
  private settled = false;

  constructor(opts: { roundId: string; shoe: Shoe; stakeMinor: bigint }) {
    this.roundId = opts.roundId;
    this.shoe = opts.shoe;
    this.hands.push(emptyHand(opts.stakeMinor));
  }

  /** Initial deal: 2 to player, 2 to dealer (one face-down). */
  deal(): RoundView {
    if (this.phase !== "betting") throw new Error("already dealt");
    const h = this.hands[0]!;
    h.cards.push(this.shoe.draw());
    this.dealer.push(this.shoe.draw());
    h.cards.push(this.shoe.draw());
    this.dealer.push(this.shoe.draw());
    this.phase = "player";

    // Naturals.
    const playerBJ = isBlackjack(h.cards);
    const dealerBJ = isBlackjack(this.dealer);
    if (playerBJ || dealerBJ) {
      // If dealer up-card is A or 10, peek and resolve immediately.
      // (For simplicity we resolve naturals immediately even when up-card is small —
      //  it's mathematically equivalent and avoids a separate "peek" sub-state.)
      this.phase = "dealer";
      this.runOutDealer(/*forceStand*/ true);
      this.settle();
    }
    return this.view();
  }

  hit(handIdx: number): RoundView {
    const h = this.requireActive(handIdx);
    if (h.fromAceSplit) throw new Error("aces split: cannot hit");
    h.cards.push(this.shoe.draw());
    if (h.fromSplit && rankOf(h.cards[0]!) !== "A" && handTotal(h.cards).total === 21) {
      // 21 after split is not a "blackjack" but does close the hand.
      h.closed = true;
      this.advanceOrFinish();
    } else if (handTotal(h.cards).total > 21) {
      h.result = "bust";
      h.closed = true;
      this.advanceOrFinish();
    }
    return this.view();
  }

  stand(handIdx: number): RoundView {
    const h = this.requireActive(handIdx);
    h.closed = true;
    this.advanceOrFinish();
    return this.view();
  }

  /** Doubles stake, deals one card, closes the hand. */
  double(handIdx: number): RoundView {
    const h = this.requireActive(handIdx);
    if (h.cards.length !== 2) throw new Error("double only on initial 2 cards");
    if (h.isDoubled) throw new Error("already doubled");
    h.isDoubled = true;
    h.stakeMinor = h.stakeMinor * 2n;
    h.cards.push(this.shoe.draw());
    if (handTotal(h.cards).total > 21) h.result = "bust";
    h.closed = true;
    this.advanceOrFinish();
    return this.view();
  }

  /** Split the active hand into two. Only valid on initial 2 same-rank cards. */
  split(handIdx: number): RoundView {
    const h = this.requireActive(handIdx);
    if (h.cards.length !== 2) throw new Error("split only on initial 2 cards");
    if (rankValueBJ(rankOf(h.cards[0]!)) !== rankValueBJ(rankOf(h.cards[1]!))) {
      throw new Error("split requires same rank value");
    }
    if (this.hands.length >= 4) throw new Error("max 4 hands");

    const isAces = rankOf(h.cards[0]!) === "A";
    const a = h.cards[0]!;
    const b = h.cards[1]!;
    const stake = h.stakeMinor;

    // Replace current hand with first half; insert new second hand right after.
    h.cards = [a, this.shoe.draw()];
    h.fromSplit = true;
    h.fromAceSplit = isAces;
    if (isAces) h.closed = true;

    const newHand = emptyHand(stake);
    newHand.cards = [b, this.shoe.draw()];
    newHand.fromSplit = true;
    newHand.fromAceSplit = isAces;
    if (isAces) newHand.closed = true;
    this.hands.splice(handIdx + 1, 0, newHand);

    if (isAces) this.advanceOrFinish();
    return this.view();
  }

  surrender(handIdx: number): RoundView {
    const h = this.requireActive(handIdx);
    if (h.cards.length !== 2 || h.fromSplit) throw new Error("surrender only on initial unsplit hand");
    h.result = "surrender";
    h.payoutMinor = h.stakeMinor / 2n; // half stake returned
    h.closed = true;
    this.advanceOrFinish();
    return this.view();
  }

  view(): RoundView {
    return {
      roundId: this.roundId,
      phase: this.phase,
      // Hide dealer hole card during player phase.
      dealer: this.phase === "player" ? [this.dealer[0]!] : this.dealer.slice(),
      hands: this.hands.map((h) => ({ ...h, cards: [...h.cards] })),
      activeHand: this.active,
      shoeCommit: this.shoe.commit,
      shoeSeedReveal: this.settled ? this.shoe.seed : undefined,
    };
  }

  /** Net-cash flow from this round's settlement: total payouts (winnings include returned stake). */
  totalPayoutMinor(): bigint {
    return this.hands.reduce((acc, h) => acc + h.payoutMinor, 0n);
  }

  /** Total stake originally committed (used for ledger debit at deal time). */
  totalStakeMinor(): bigint {
    return this.hands.reduce((acc, h) => acc + h.stakeMinor, 0n);
  }

  // ---------- internals ----------

  private requireActive(handIdx: number): PlayerHand {
    if (this.phase !== "player") throw new Error(`not player phase: ${this.phase}`);
    if (handIdx !== this.active) throw new Error("not the active hand");
    const h = this.hands[handIdx];
    if (!h) throw new Error("no such hand");
    if (h.closed) throw new Error("hand closed");
    return h;
  }

  private advanceOrFinish(): void {
    while (this.active < this.hands.length && this.hands[this.active]!.closed) {
      this.active += 1;
    }
    if (this.active >= this.hands.length) {
      // All player hands closed — go to dealer phase, unless every hand is busted/surrendered.
      const anyLive = this.hands.some((h) => h.result === "pending" || h.result === "blackjack");
      this.phase = "dealer";
      if (anyLive) this.runOutDealer(false);
      this.settle();
    }
  }

  private runOutDealer(forceStand: boolean): void {
    if (forceStand) return;
    // Dealer stands on soft 17 (S17). For H17 rules, change `>= 17` to also draw on soft 17.
    while (true) {
      const { total } = handTotal(this.dealer);
      if (total >= 17) break;
      this.dealer.push(this.shoe.draw());
    }
  }

  private settle(): void {
    const dealerBJ = isBlackjack(this.dealer);
    const dealerTotal = handTotal(this.dealer).total;
    const dealerBust = dealerTotal > 21;

    for (const h of this.hands) {
      if (h.result === "surrender") continue; // payout already set
      if (h.result === "bust") { h.payoutMinor = 0n; continue; }

      const playerBJ = !h.fromSplit && isBlackjack(h.cards);
      if (playerBJ && dealerBJ)            { h.result = "push";       h.payoutMinor = h.stakeMinor; continue; }
      if (playerBJ && !dealerBJ)           { h.result = "blackjack";  h.payoutMinor = h.stakeMinor + (h.stakeMinor * 3n) / 2n; continue; }
      if (!playerBJ && dealerBJ)           { h.result = "lose";       h.payoutMinor = 0n; continue; }

      const pt = handTotal(h.cards).total;
      if (dealerBust)                       { h.result = "win";  h.payoutMinor = h.stakeMinor * 2n; continue; }
      if (pt > dealerTotal)                 { h.result = "win";  h.payoutMinor = h.stakeMinor * 2n; continue; }
      if (pt < dealerTotal)                 { h.result = "lose"; h.payoutMinor = 0n; continue; }
      h.result = "push";                    h.payoutMinor = h.stakeMinor;
    }
    this.phase = "settled";
    this.settled = true;
  }
}

// ---------- helpers ----------

function emptyHand(stake: bigint): PlayerHand {
  return {
    cards: [],
    stakeMinor: stake,
    isDoubled: false,
    fromSplit: false,
    fromAceSplit: false,
    result: "pending",
    payoutMinor: 0n,
    closed: false,
  };
}

export function rankValueBJ(r: Rank): number {
  if (r === "A") return 11;       // soft; downgraded by handTotal when needed
  if (r === "T" || r === "J" || r === "Q" || r === "K") return 10;
  return Number(r);
}

export function handTotal(cards: Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    const v = rankValueBJ(rankOf(c));
    total += v;
    if (rankOf(c) === "A") aces += 1;
  }
  while (total > 21 && aces > 0) { total -= 10; aces -= 1; }
  // Soft if at least one ace still counts as 11 (i.e., we didn't downgrade them all).
  const soft = aces > 0 && cards.some((c) => rankOf(c) === "A");
  return { total, soft };
}

export function isBlackjack(cards: Card[]): boolean {
  return cards.length === 2 && handTotal(cards).total === 21;
}
