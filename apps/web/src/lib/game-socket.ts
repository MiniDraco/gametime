/**
 * Browser-side Socket.IO client.
 *
 * Usage:
 *   const sock = await connectGameSocket();
 *   sock.send({ type: "bj.deal", stakeMinor: "500" });
 *   sock.on("bj.state", (state) => render(state));
 */
"use client";

import { io, type Socket } from "socket.io-client";
import type { ServerMsg, ClientMsg } from "@gametime/shared/messages";

export interface GameSocket {
  raw: Socket;
  send: (msg: ClientMsg) => Promise<unknown>;
  on: <T extends ServerMsg["type"]>(
    type: T,
    handler: (msg: Extract<ServerMsg, { type: T }>) => void,
  ) => () => void;
  close: () => void;
}

export async function connectGameSocket(): Promise<GameSocket> {
  const res = await fetch("/api/game-token", { method: "POST" });
  if (!res.ok) throw new Error("game-token failed");
  const { token, gameServerUrl } = (await res.json()) as { token: string; gameServerUrl: string };

  const sock = io(gameServerUrl, {
    auth: { token },
    transports: ["websocket"],
  });
  await new Promise<void>((resolve, reject) => {
    sock.once("connect", () => resolve());
    sock.once("connect_error", reject);
  });

  const handlers = new Map<string, Set<(m: ServerMsg) => void>>();
  sock.on("msg", (msg: ServerMsg) => {
    const set = handlers.get(msg.type);
    if (!set) return;
    for (const h of set) h(msg);
  });

  return {
    raw: sock,
    send: (msg) =>
      new Promise((resolve) => sock.emit("msg", msg, resolve)),
    on: (type, handler) => {
      let set = handlers.get(type);
      if (!set) { set = new Set(); handlers.set(type, set); }
      set.add(handler as (m: ServerMsg) => void);
      return () => set!.delete(handler as (m: ServerMsg) => void);
    },
    close: () => sock.close(),
  };
}
