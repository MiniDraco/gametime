/**
 * Socket auth — the web app mints a short-lived JWT (signed with
 * GAME_SERVER_INTERNAL_TOKEN) when a logged-in user navigates to a game.
 * The client passes it on the Socket.IO handshake; we verify and stash
 * the userId on socket.data.
 */
import type { Socket } from "socket.io";
import { createHmac, timingSafeEqual } from "node:crypto";

const SECRET = process.env.GAME_SERVER_INTERNAL_TOKEN ?? "";

export function authenticateSocket(
  socket: Socket,
  next: (err?: Error) => void,
): void {
  const token = socket.handshake.auth?.token as string | undefined;
  if (!token) return next(new Error("missing token"));

  const decoded = verifyToken(token);
  if (!decoded) return next(new Error("invalid token"));
  if (decoded.exp < Date.now() / 1000) return next(new Error("expired"));

  socket.data.userId = decoded.sub;
  socket.data.role = decoded.role ?? "PLAYER";
  next();
}

type Claims = { sub: string; role: string; iat: number; exp: number };

function verifyToken(token: string): Claims | null {
  if (!SECRET) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;

  const expected = createHmac("sha256", SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Claims;
  } catch {
    return null;
  }
}
