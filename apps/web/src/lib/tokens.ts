/**
 * Single-use, time-limited tokens for email verification and password reset.
 *
 * The DB stores SHA-256(token), not the raw token. The raw token is only ever
 * present in the email link we send the user. If the DB leaks, tokens are
 * useless (attacker would need the raw value too).
 *
 *   const raw = await issueToken({ kind: "reset", userId, expiresInMs: 30 * 60_000 });
 *   sendEmail(`https://site/.../?t=${raw}`);
 *
 *   const result = await consumeToken({ kind: "reset", token: incomingRaw });
 *   if (!result.ok) → invalid / expired / used
 */
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./prisma";

const TOKEN_BYTES = 32;

export type TokenKind = "reset" | "verify";

export async function issueToken(args: {
  kind: TokenKind;
  userId: string;
  expiresInMs: number;
  ip?: string;
}): Promise<string> {
  const raw = randomBytes(TOKEN_BYTES).toString("base64url");
  const tokenHash = sha256(raw);
  const expiresAt = new Date(Date.now() + args.expiresInMs);

  if (args.kind === "reset") {
    await prisma.passwordResetToken.create({
      data: { userId: args.userId, tokenHash, expiresAt, ip: args.ip ?? null },
    });
  } else {
    await prisma.emailVerificationToken.create({
      data: { userId: args.userId, tokenHash, expiresAt },
    });
  }
  return raw;
}

export async function consumeToken(args: {
  kind: TokenKind;
  token: string;
}): Promise<{ ok: true; userId: string } | { ok: false; reason: "not_found" | "expired" | "used" }> {
  const tokenHash = sha256(args.token);
  const row = args.kind === "reset"
    ? await prisma.passwordResetToken.findUnique({ where: { tokenHash } })
    : await prisma.emailVerificationToken.findUnique({ where: { tokenHash } });
  if (!row) return { ok: false, reason: "not_found" };
  if (row.usedAt) return { ok: false, reason: "used" };
  if (row.expiresAt < new Date()) return { ok: false, reason: "expired" };

  // Mark used.
  if (args.kind === "reset") {
    await prisma.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: new Date() } });
  } else {
    await prisma.emailVerificationToken.update({ where: { id: row.id }, data: { usedAt: new Date() } });
  }
  return { ok: true, userId: row.userId };
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}
