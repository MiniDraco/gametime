/**
 * Poker socket handler.
 *
 * Routes poker.* messages to the right Room, broadcasts state changes back
 * to subscribed sockets. State is broadcast PUBLIC (no hole cards); each
 * seated socket additionally receives `yourHole` privately.
 */
import type { Server, Socket } from "socket.io";
import { PrismaClient } from "@prisma/client";
import type { PokerActionMsg, PokerTableState } from "@gametime/shared/messages";
import { Room } from "./room.js";
import { StudRoom } from "./stud-room.js";
import type { Variant, BettingMode, HandSnapshot } from "./engine.js";

const prisma = new PrismaClient();

type AnyRoom =
  | { kind: "holdem-omaha"; variant: Variant; room: Room }
  | { kind: "stud"; room: StudRoom };

const rooms = new Map<string /*tableId*/, AnyRoom>();
/** seat-to-socket map per table, for sending private hole cards. */
const subs = new Map<string /*tableId*/, Map<number /*seat*/, Set<string /*socketId*/>>>();

export async function handlePokerMessage(
  io: Server,
  socket: Socket,
  msg: PokerActionMsg,
): Promise<void> {
  const userId: string = socket.data.userId;

  if (msg.type === "poker.sit") {
    const wrapper = await getOrCreateRoom(io, msg.tableId);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    try {
      await wrapper.room.sit({
        seat: msg.seat,
        userId,
        displayName: user?.displayName ?? userId.slice(0, 6),
        buyInMinor: BigInt(msg.buyInMinor),
      });
      addSub(msg.tableId, msg.seat, socket.id);
      socket.join(`table:${msg.tableId}`);
      socket.data.tableId = msg.tableId;
      socket.data.seat = msg.seat;
    } catch (e) {
      socket.emit("msg", { type: "error", code: "sit_failed", message: (e as Error).message });
    }
    return;
  }

  if (msg.type === "poker.standUp") {
    const wrapper = rooms.get(msg.tableId);
    if (!wrapper) return;
    const seat = socket.data.seat as number | undefined;
    if (seat === undefined) return;
    if (wrapper.kind === "holdem-omaha") await wrapper.room.standUp(seat);
    // StudRoom doesn't yet support mid-hand standUp; players exit at hand end.
    removeSub(msg.tableId, seat, socket.id);
    return;
  }

  const tableId: string | undefined = socket.data.tableId;
  const seat: number | undefined = socket.data.seat;
  if (!tableId || seat === undefined) {
    socket.emit("msg", { type: "error", code: "not_seated", message: "must sit first" });
    return;
  }
  const wrapper = rooms.get(tableId);
  if (!wrapper) return;

  try {
    if (wrapper.kind === "holdem-omaha") {
      switch (msg.type) {
        case "poker.fold":   await wrapper.room.action(seat, "fold"); break;
        case "poker.check":  await wrapper.room.action(seat, "check"); break;
        case "poker.call":   await wrapper.room.action(seat, "call"); break;
        case "poker.bet":    await wrapper.room.action(seat, "bet", BigInt(msg.amountMinor)); break;
        case "poker.raise":  await wrapper.room.action(seat, "raise", BigInt(msg.toMinor)); break;
        case "poker.allIn":  await wrapper.room.action(seat, "allIn"); break;
      }
    } else {
      // Stud: fixed-limit, ignores any amounts on bet/raise.
      switch (msg.type) {
        case "poker.fold":   await wrapper.room.action(seat, "fold"); break;
        case "poker.check":  await wrapper.room.action(seat, "check"); break;
        case "poker.call":   await wrapper.room.action(seat, "call"); break;
        case "poker.bet":    await wrapper.room.action(seat, "bet"); break;
        case "poker.raise":  await wrapper.room.action(seat, "raise"); break;
        case "poker.allIn":  await wrapper.room.action(seat, "allIn"); break;
      }
    }
  } catch (e) {
    socket.emit("msg", { type: "error", code: "illegal_action", message: (e as Error).message });
  }
}

async function getOrCreateRoom(io: Server, tableId: string): Promise<AnyRoom> {
  const existing = rooms.get(tableId);
  if (existing) return existing;

  const t = await prisma.pokerTable.findUnique({ where: { id: tableId } });
  if (!t) throw new Error("no such table");

  if (t.game === "STUD") {
    const room = new StudRoom({
      config: {
        tableId,
        smallBetMinor: t.bigBlindMinor,                  // SB unit (3rd/4th)
        bigBetMinor: t.bigBlindMinor * 2n,                // BB unit (5th-7th)
        bringInMinor: t.smallBlindMinor,
        anteMinor: t.smallBlindMinor / 2n,
        rakePercent: t.rakePercent,
        rakeCapMinor: t.rakeCapMinor,
        maxSeats: t.maxSeats,
      },
      onUpdate: () => broadcastStud(io, tableId),
    });
    const wrapper: AnyRoom = { kind: "stud", room };
    rooms.set(tableId, wrapper);
    return wrapper;
  }

  const variant: Variant = t.game === "OMAHA" ? "omaha" : "holdem";
  const bettingMode: BettingMode = variant === "omaha" ? "pot-limit" : "no-limit";
  const room = new Room({
    config: {
      tableId,
      variant,
      bettingMode,
      smallBlindMinor: t.smallBlindMinor,
      bigBlindMinor: t.bigBlindMinor,
      rakePercent: t.rakePercent,
      rakeCapMinor: t.rakeCapMinor,
      maxSeats: t.maxSeats,
    },
    onUpdate: (snap, handDbId) => broadcast(io, tableId, snap, variant, handDbId),
    onSettlement: () => { /* hooks for analytics, push notifications, etc. */ },
  });
  const wrapper: AnyRoom = { kind: "holdem-omaha", variant, room };
  rooms.set(tableId, wrapper);
  return wrapper;
}

function broadcastStud(io: Server, tableId: string): void {
  // Stud snapshots are richer (per-card faceUp). For v1 we emit a compact
  // PokerTableState-shaped message so the same client component renders.
  // TODO: extend the shared `messages` schema with a stud-specific state.
  io.to(`table:${tableId}`).emit("msg", {
    type: "poker.state",
    tableId,
    handId: null,
    game: "stud",
    street: "idle",
    community: [],
    potMinor: "0",
    toActSeat: null,
    seats: [],
  } satisfies PokerTableState);
}

function broadcast(io: Server, tableId: string, snap: HandSnapshot | null, variant: Variant, handDbId: string | null): void {
  if (!snap) {
    io.to(`table:${tableId}`).emit("msg", {
      type: "poker.state",
      tableId,
      handId: null,
      game: variant,
      street: "idle",
      community: [],
      potMinor: "0",
      toActSeat: null,
      seats: [],
    } satisfies PokerTableState);
    return;
  }

  // Public broadcast (no hole cards).
  const publicState: PokerTableState = {
    type: "poker.state",
    tableId,
    handId: handDbId,
    game: variant,
    street: snap.street,
    community: snap.community.slice(),
    potMinor: snap.potMinor.toString(),
    toActSeat: snap.toActSeat,
    seats: snap.seats.map((s) => ({
      seat: s.seat,
      userId: s.userId,
      displayName: s.displayName,
      stackMinor: s.stackMinor.toString(),
      committedMinor: s.committedMinor.toString(),
      folded: s.folded,
      sittingOut: s.sittingOut,
    })),
  };
  io.to(`table:${tableId}`).emit("msg", publicState);

  // Per-seat private hole cards (only at showdown is this also revealed publicly).
  const seatSubs = subs.get(tableId);
  if (!seatSubs) return;
  for (const s of snap.seats) {
    const sockets = seatSubs.get(s.seat);
    if (!sockets) continue;
    for (const sid of sockets) {
      io.to(sid).emit("msg", { ...publicState, yourHole: s.hole.slice() });
    }
  }
}

function addSub(tableId: string, seat: number, sid: string): void {
  let m = subs.get(tableId);
  if (!m) { m = new Map(); subs.set(tableId, m); }
  let set = m.get(seat);
  if (!set) { set = new Set(); m.set(seat, set); }
  set.add(sid);
}
function removeSub(tableId: string, seat: number, sid: string): void {
  subs.get(tableId)?.get(seat)?.delete(sid);
}

/**
 * Called from the global `socket.on("disconnect")` so that closed-tab
 * sockets don't accumulate forever in the per-table subs map.
 */
export function disposePokerSubsForSocket(socket: Socket): void {
  for (const [, seatMap] of subs) {
    for (const [, sids] of seatMap) {
      sids.delete(socket.id);
    }
  }
}

/**
 * Clear all next-hand timers + dispose every Room/StudRoom on game-server
 * shutdown. Without this, in-flight setTimeout-driven hand starts would
 * race against a closing Prisma connection.
 */
export function disposeAllPokerRooms(): void {
  for (const [, wrapper] of rooms) {
    try {
      if (wrapper.kind === "holdem-omaha") wrapper.room.dispose();
      else                                   wrapper.room.dispose();
    } catch {
      // best effort
    }
  }
}
