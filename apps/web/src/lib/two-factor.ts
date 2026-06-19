/**
 * 2FA persistence + verification.
 *
 *   start2faEnrolment(userId)  → returns { secret, otpauthUri, recoveryCodes }
 *                                Stores AES-encrypted secret + bcrypt-hashed
 *                                recovery codes; not yet enabled.
 *   confirm2faEnrolment(userId, code) → flips `enabledAt` if `code` is valid.
 *   disable2fa(userId)
 *   verify2fa(userId, code) → true if a TOTP code OR an unused recovery
 *                              code matches. Recovery codes are consumed.
 *
 * Recovery codes are bcrypt-hashed (work factor 10): a leaked DB does NOT
 * let an attacker brute-force them in seconds the way unsalted SHA-256 would.
 *
 * `verify2fa` returns false when no 2FA is enrolled — callers must check
 * enrollment via `is2faEnabled` first if they want a pass-through.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import { generateBase32Secret, generateRecoveryCodes, otpauthUri, verifyTotp } from "./totp";
import { brand } from "@gametime/branding";
import { getConfig } from "./config";

/** Lazily resolve the master key. Throws on call when missing — module-load
 *  doesn't crash so vitest / build steps that don't touch encryption work. */
function masterKey(): Buffer {
  const hex = process.env.CONFIG_ENCRYPTION_KEY ?? "";
  if (!hex) throw new Error("CONFIG_ENCRYPTION_KEY not set; cannot encrypt/decrypt 2FA secret");
  const buf = Buffer.from(hex, "hex");
  if (buf.length !== 32) throw new Error("CONFIG_ENCRYPTION_KEY must be 32 bytes (64 hex chars)");
  return buf;
}

function encrypt(plaintext: string): { ciphertext: string; iv: string } {
  const key = masterKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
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
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

/** Bcrypt hash of a recovery code. Work factor 10 — slow enough to defeat
 *  brute-force from a leaked DB, fast enough that login latency is fine. */
async function hashRecovery(code: string): Promise<string> {
  return bcrypt.hash(normalizeCode(code), 10);
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export async function start2faEnrolment(userId: string, accountLabel: string): Promise<{
  secret: string;
  otpauthUri: string;
  recoveryCodes: string[];
}> {
  const cfg = await getConfig();
  const secret = generateBase32Secret();
  const recoveryCodes = generateRecoveryCodes(10);
  const recoveryHashes = await Promise.all(recoveryCodes.map(hashRecovery));
  const { ciphertext, iv } = encrypt(secret);

  await prisma.twoFactorSecret.upsert({
    where: { userId },
    create: { userId, ciphertext, iv, recoveryHashes, enabledAt: null },
    update: { ciphertext, iv, recoveryHashes, enabledAt: null },
  });

  const uri = otpauthUri({
    secret,
    account: accountLabel,
    issuer: cfg.siteName || brand.config.siteName,
  });
  return { secret, otpauthUri: uri, recoveryCodes };
}

export async function confirm2faEnrolment(userId: string, code: string): Promise<boolean> {
  const row = await prisma.twoFactorSecret.findUnique({ where: { userId } });
  if (!row) return false;
  const secret = decrypt(row.ciphertext, row.iv);
  if (!verifyTotp(secret, code)) return false;
  await prisma.twoFactorSecret.update({
    where: { userId },
    data: { enabledAt: new Date() },
  });
  return true;
}

export async function disable2fa(userId: string): Promise<void> {
  await prisma.twoFactorSecret.deleteMany({ where: { userId } });
}

export async function is2faEnabled(userId: string): Promise<boolean> {
  const row = await prisma.twoFactorSecret.findUnique({
    where: { userId },
    select: { enabledAt: true },
  });
  return !!row?.enabledAt;
}

/**
 * Verify a TOTP code OR consume a recovery code. Returns true on success.
 * IMPORTANT contract: returns FALSE when 2FA isn't enrolled — callers that
 * need pass-through behaviour must check `is2faEnabled` first. The previous
 * "return true on no-2FA" path was a footgun: anyone calling verify2fa
 * outside the auth flow would silently allow no-2FA users through any check.
 */
export async function verify2fa(userId: string, code: string): Promise<boolean> {
  const row = await prisma.twoFactorSecret.findUnique({ where: { userId } });
  if (!row || !row.enabledAt) return false;
  const secret = decrypt(row.ciphertext, row.iv);
  if (verifyTotp(secret, code)) return true;

  // Recovery code path: linear scan of the (≤10) bcrypt hashes.
  const normalized = normalizeCode(code);
  for (const h of row.recoveryHashes) {
    if (await bcrypt.compare(normalized, h)) {
      await prisma.twoFactorSecret.update({
        where: { userId },
        data: { recoveryHashes: row.recoveryHashes.filter((rh) => rh !== h) },
      });
      return true;
    }
  }
  return false;
}
