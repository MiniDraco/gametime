/**
 * Encrypted-secret storage.
 *
 *   setSecret("PAYMENT_PROVIDER_API_KEY", "sk_live_…", actorId)
 *   getSecret("PAYMENT_PROVIDER_API_KEY")
 *
 * AES-256-GCM. Master key comes from `CONFIG_ENCRYPTION_KEY` (32 bytes hex).
 * The same secret can also be set via env (matching name) — that wins as a
 * fallback so dev / CI work without a populated DB. Operator-set DB values
 * always override env.
 *
 * NEVER log decrypted secrets. The admin UI only shows a 4-char hint.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { prisma } from "./prisma";

/** Lazily resolve the master key. Throws on call when missing. Module-load
 *  remains safe so test runners and build steps that don't touch encryption
 *  don't crash on import. */
function masterKey(): Buffer {
  const hex = process.env.CONFIG_ENCRYPTION_KEY ?? "";
  if (!hex) throw new Error("CONFIG_ENCRYPTION_KEY not set; cannot encrypt/decrypt secret");
  const buf = Buffer.from(hex, "hex");
  if (buf.length !== 32) throw new Error("CONFIG_ENCRYPTION_KEY must be 32 bytes (64 hex chars)");
  return buf;
}

/** Plaintext if set; null otherwise. Falls back to process.env[key] if DB empty. */
export async function getSecret(key: string): Promise<string | null> {
  const row = await prisma.secretConfig.findUnique({ where: { key } });
  if (row) return decrypt(row.ciphertext, row.iv);
  const fromEnv = process.env[key];
  return fromEnv && fromEnv.length > 0 ? fromEnv : null;
}

export async function setSecret(args: {
  key: string;
  plaintext: string;
  actorId: string;
}): Promise<void> {
  if (!args.plaintext) {
    // Empty string = clear the secret.
    await prisma.secretConfig.deleteMany({ where: { key: args.key } });
    return;
  }
  const { ciphertext, iv } = encrypt(args.plaintext);
  const hint = args.plaintext.slice(-4);
  await prisma.secretConfig.upsert({
    where: { key: args.key },
    create: { key: args.key, ciphertext, iv, hint, updatedBy: args.actorId },
    update: { ciphertext, iv, hint, updatedBy: args.actorId },
  });
}

export async function listSecretHints(): Promise<Array<{ key: string; hint: string | null; updatedAt: Date }>> {
  return prisma.secretConfig.findMany({
    select: { key: true, hint: true, updatedAt: true },
    orderBy: { key: "asc" },
  });
}

function encrypt(plaintext: string): { ciphertext: string; iv: string } {
  const key = masterKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Pack ciphertext || tag for storage; auth-tag is 16 bytes.
  return {
    ciphertext: Buffer.concat([enc, tag]).toString("base64"),
    iv: iv.toString("base64"),
  };
}

function decrypt(ciphertextB64: string, ivB64: string): string {
  const key = masterKey();
  const buf = Buffer.from(ciphertextB64, "base64");
  const iv = Buffer.from(ivB64, "base64");
  const enc = buf.subarray(0, buf.length - 16);
  const tag = buf.subarray(buf.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
  return dec.toString("utf8");
}

/** Stable list of secret keys the admin UI should expose. */
export const SECRET_KEYS = [
  "PAYMENT_PROVIDER_API_KEY",
  "PAYMENT_PROVIDER_WEBHOOK_SECRET",
  "PAYMENT_PROVIDER_MERCHANT_ID",
  "KYC_PROVIDER_API_KEY",
  "KYC_PROVIDER_WEBHOOK_SECRET",
  "GEO_PROVIDER_API_KEY",
  "GAME_SERVER_INTERNAL_TOKEN",
] as const;

export type SecretKey = (typeof SECRET_KEYS)[number];
