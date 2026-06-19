/**
 * Socket.IO message contracts between web client and game-server.
 * Wire format is JSON; runtime validated with zod on both sides.
 */
import { z } from "zod";

// -----------------------------------------------------------------------------
// Auth handshake — client presents a short-lived JWT minted by the web app.
// -----------------------------------------------------------------------------
export const HelloMsg = z.object({
  type: z.literal("hello"),
  token: z.string(),
});
export type HelloMsg = z.infer<typeof HelloMsg>;

// -----------------------------------------------------------------------------
// Generic
// -----------------------------------------------------------------------------
export const ErrorMsg = z.object({
  type: z.literal("error"),
  code: z.string(),
  message: z.string(),
});
export type ErrorMsg = z.infer<typeof ErrorMsg>;

// -----------------------------------------------------------------------------
// Poker (Hold'em / Omaha / Stud share most actions; Stud differs in deal)
// -----------------------------------------------------------------------------
export const PokerActionMsg = z.discriminatedUnion("type", [
  z.object({ type: z.literal("poker.sit"), tableId: z.string(), seat: z.number().int(), buyInMinor: z.string() }),
  z.object({ type: z.literal("poker.standUp"), tableId: z.string() }),
  z.object({ type: z.literal("poker.fold"), handId: z.string() }),
  z.object({ type: z.literal("poker.check"), handId: z.string() }),
  z.object({ type: z.literal("poker.call"), handId: z.string() }),
  z.object({ type: z.literal("poker.bet"), handId: z.string(), amountMinor: z.string() }),
  z.object({ type: z.literal("poker.raise"), handId: z.string(), toMinor: z.string() }),
  z.object({ type: z.literal("poker.allIn"), handId: z.string() }),
]);
export type PokerActionMsg = z.infer<typeof PokerActionMsg>;

// State broadcast — public view (hole cards omitted; sent only to owner).
export const PokerTableState = z.object({
  type: z.literal("poker.state"),
  tableId: z.string(),
  handId: z.string().nullable(),
  game: z.enum(["holdem", "omaha", "stud"]),
  street: z.enum(["preflop", "flop", "turn", "river", "showdown", "idle"]),
  community: z.array(z.string()),
  potMinor: z.string(),
  toActSeat: z.number().int().nullable(),
  seats: z.array(z.object({
    seat: z.number().int(),
    userId: z.string().nullable(),
    displayName: z.string().nullable(),
    stackMinor: z.string(),
    committedMinor: z.string(),
    folded: z.boolean(),
    sittingOut: z.boolean(),
  })),
  /** Sent only to the seated user, never broadcast. */
  yourHole: z.array(z.string()).optional(),
});
export type PokerTableState = z.infer<typeof PokerTableState>;

// -----------------------------------------------------------------------------
// Blackjack
// -----------------------------------------------------------------------------
export const BlackjackActionMsg = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bj.deal"), stakeMinor: z.string() }),
  z.object({ type: z.literal("bj.hit"), roundId: z.string(), handIndex: z.number().int() }),
  z.object({ type: z.literal("bj.stand"), roundId: z.string(), handIndex: z.number().int() }),
  z.object({ type: z.literal("bj.double"), roundId: z.string(), handIndex: z.number().int() }),
  z.object({ type: z.literal("bj.split"), roundId: z.string() }),
  z.object({ type: z.literal("bj.surrender"), roundId: z.string() }),
]);
export type BlackjackActionMsg = z.infer<typeof BlackjackActionMsg>;

export const BlackjackState = z.object({
  type: z.literal("bj.state"),
  roundId: z.string(),
  phase: z.enum(["betting", "player", "dealer", "settled"]),
  dealer: z.array(z.string()),                      // dealer up-card visible during play
  hands: z.array(z.object({
    cards: z.array(z.string()),
    stakeMinor: z.string(),
    isDoubled: z.boolean(),
    isSplit: z.boolean(),
    result: z.enum(["pending", "win", "lose", "push", "blackjack", "bust"]).default("pending"),
    payoutMinor: z.string().optional(),
  })),
});
export type BlackjackState = z.infer<typeof BlackjackState>;

// -----------------------------------------------------------------------------
// Slots
// -----------------------------------------------------------------------------
export const SlotsActionMsg = z.discriminatedUnion("type", [
  z.object({ type: z.literal("slots.spin"), machineId: z.string(), stakeMinor: z.string(), lines: z.number().int() }),
]);
export type SlotsActionMsg = z.infer<typeof SlotsActionMsg>;

export const SlotsResult = z.object({
  type: z.literal("slots.result"),
  spinId: z.string(),
  reels: z.array(z.array(z.string())),
  paylineHits: z.array(z.object({
    line: z.number().int(),
    symbol: z.string(),
    count: z.number().int(),
    payoutMinor: z.string(),
  })),
  totalPayoutMinor: z.string(),
  newBalanceMinor: z.string(),
});
export type SlotsResult = z.infer<typeof SlotsResult>;

// -----------------------------------------------------------------------------
// Server-to-client envelope
// -----------------------------------------------------------------------------
export const ServerMsg = z.union([
  ErrorMsg,
  PokerTableState,
  BlackjackState,
  SlotsResult,
]);
export type ServerMsg = z.infer<typeof ServerMsg>;

export const ClientMsg = z.union([
  HelloMsg,
  PokerActionMsg,
  BlackjackActionMsg,
  SlotsActionMsg,
]);
export type ClientMsg = z.infer<typeof ClientMsg>;
