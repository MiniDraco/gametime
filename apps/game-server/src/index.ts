/**
 * gametime game-server entry point.
 * Long-lived Node process that owns authoritative game state and pushes
 * updates to clients over Socket.IO. Persists hand events to Postgres,
 * uses Redis for room presence and rate limits.
 */
import { createServer } from "node:http";
import { Server } from "socket.io";
import pino from "pino";
import { ClientMsg } from "@gametime/shared/messages";
import { authenticateSocket } from "./core/auth.js";
import { rateLimit } from "./middleware/rateLimit.js";
import { handlePokerMessage, disposePokerSubsForSocket, disposeAllPokerRooms } from "./games/poker/handler.js";
import { handleBlackjackMessage } from "./games/blackjack/handler.js";
import { handleSlotsMessage } from "./games/slots/handler.js";

const log = pino({ name: "game-server" });
const PORT = Number(process.env.PORT ?? 4000);

const startedAt = Date.now();

const httpServer = createServer(async (req, res) => {
  if (req.url === "/healthz" || req.url === "/healthz?deep=1") {
    const deep = req.url?.includes("deep=1") ?? false;
    const body: Record<string, unknown> = {
      ok: true,
      service: "gametime-game-server",
      uptimeMs: Date.now() - startedAt,
      ts: new Date().toISOString(),
    };
    if (deep) {
      // Liveness of the Postgres connection used by ledger writes.
      try {
        const { PrismaClient } = await import("@prisma/client");
        const p = new PrismaClient();
        await p.$queryRaw`SELECT 1`;
        await p.$disconnect();
        body.db = "ok";
      } catch (e) {
        body.db = `error: ${(e as Error).message}`;
        body.ok = false;
      }
    }
    res.writeHead(body.ok ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
    return;
  }
  res.writeHead(200, { "content-type": "text/plain" });
  res.end("ok");
});

const io = new Server(httpServer, {
  cors: {
    origin: process.env.APP_URL ?? "http://localhost:3000",
    credentials: true,
  },
  pingInterval: 10_000,
  pingTimeout: 20_000,
});

io.use(authenticateSocket); // attaches socket.data.userId on success

io.on("connection", (socket) => {
  log.info({ userId: socket.data.userId }, "client connected");

  socket.on("msg", async (raw, ack: (resp: unknown) => void) => {
    if (!rateLimit(socket.data.userId, socket.handshake.address)) {
      ack({ type: "error", code: "rate_limited", message: "Slow down." });
      return;
    }
    const parsed = ClientMsg.safeParse(raw);
    if (!parsed.success) {
      ack({ type: "error", code: "bad_message", message: parsed.error.message });
      return;
    }
    const msg = parsed.data;

    try {
      if (msg.type.startsWith("poker.")) {
        await handlePokerMessage(io, socket, msg);
      } else if (msg.type.startsWith("bj.")) {
        await handleBlackjackMessage(io, socket, msg);
      } else if (msg.type.startsWith("slots.")) {
        await handleSlotsMessage(io, socket, msg);
      } else if (msg.type !== "hello") {
        ack({ type: "error", code: "unknown", message: msg.type });
        return;
      }
      ack({ ok: true });
    } catch (err) {
      log.error({ err, userId: socket.data.userId, msg }, "handler failed");
      ack({ type: "error", code: "server_error", message: "Try again." });
    }
  });

  socket.on("disconnect", (reason) => {
    log.info({ userId: socket.data.userId, reason }, "client disconnected");
    // Remove this socket from any seat-subscriber maps so the per-table
    // broadcast no longer holds a reference. Without this the `subs` map
    // grows unbounded as players close tabs.
    disposePokerSubsForSocket(socket);
  });
});

httpServer.listen(PORT, () => {
  log.info({ port: PORT }, "game-server listening");
});

/**
 * Graceful shutdown: stop accepting new connections, give live sockets a
 * brief grace window to finish their current message, then exit. Important
 * for rolling deploys so in-flight hands don't get yanked mid-action.
 */
let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info({ signal }, "shutdown initiated");
  try {
    // Stop the next-hand timers so we don't try to schedule a new hand
    // against a closing connection.
    disposeAllPokerRooms();
    io.disconnectSockets(true);
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await io.close();
  } catch (e) {
    log.error({ err: e }, "shutdown error");
  } finally {
    process.exit(0);
  }
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT",  () => void shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  log.error({ reason }, "unhandled rejection");
});
process.on("uncaughtException", (err) => {
  log.fatal({ err }, "uncaught exception — exiting");
  process.exit(1);
});
