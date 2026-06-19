/**
 * Mint a short-lived game-server token for the signed-in user.
 *
 * Token format: base64url(JSON{sub,role,iat,exp}).hmacSha256-base64url
 * Verified on the game-server in core/auth.ts using the shared
 * GAME_SERVER_INTERNAL_TOKEN secret.
 *
 * Lifetime: 60 seconds. Client refreshes before reconnect.
 */
import { NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import { auth, userIdFromSession } from "@/lib/auth";
import { getLiveStatus } from "@/lib/session-status";

const SECRET = process.env.GAME_SERVER_INTERNAL_TOKEN ?? "";

export async function POST() {
  const session = await auth();
  const userId = userIdFromSession(session);
  if (!session?.user || !userId) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }
  if (!SECRET) {
    return NextResponse.json({ error: "GAME_SERVER_INTERNAL_TOKEN not configured" }, { status: 500 });
  }
  // Live status check: deny minting a play token to any user who has been
  // suspended, self-excluded, or put themselves on cool-off since their last
  // sign-in (the JWT does NOT reflect these changes).
  const live = await getLiveStatus(userId);
  if (!live.ok) {
    return NextResponse.json({ error: "account_not_playable" }, { status: 403 });
  }
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    sub: session.user.id,
    role: (session.user as { role?: string }).role ?? "PLAYER",
    iat: now,
    exp: now + 60,
  };
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const sig = createHmac("sha256", SECRET).update(body).digest("base64url");
  return NextResponse.json({
    token: `${body}.${sig}`,
    gameServerUrl: process.env.GAME_SERVER_URL ?? "http://localhost:4000",
  });
}
