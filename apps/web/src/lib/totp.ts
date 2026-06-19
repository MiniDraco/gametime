/**
 * TOTP (RFC 6238 / HOTP RFC 4226) — base32 secret, 6 digits, 30s step,
 * SHA-1 HMAC. ±1-step skew tolerance for clock drift. No external deps.
 *
 * Compatible with Google Authenticator / 1Password / Authy / Microsoft
 * Authenticator. Generates standard `otpauth://totp/...` URIs for QR codes.
 */
import { createHmac, randomBytes } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const DIGITS = 6;

export function generateBase32Secret(bytes = 20): string {
  const buf = randomBytes(bytes);
  let bits = "";
  for (const b of buf) bits += b.toString(2).padStart(8, "0");
  let out = "";
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5).padEnd(5, "0");
    out += ALPHABET[parseInt(chunk, 2)];
  }
  return out;
}

export function otpauthUri(args: { secret: string; account: string; issuer: string }): string {
  const enc = (s: string): string => encodeURIComponent(s);
  return `otpauth://totp/${enc(args.issuer)}:${enc(args.account)}?secret=${args.secret}&issuer=${enc(args.issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

export function totpCode(secret: string, atSeconds: number = Math.floor(Date.now() / 1000)): string {
  const counter = Math.floor(atSeconds / STEP_SECONDS);
  return hotpCode(base32Decode(secret), counter);
}

export function verifyTotp(secret: string, code: string, atSeconds?: number): boolean {
  const cleaned = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleaned)) return false;
  const now = atSeconds ?? Math.floor(Date.now() / 1000);
  // ±1 step tolerance.
  for (const delta of [-1, 0, 1]) {
    if (totpCode(secret, now + delta * STEP_SECONDS) === cleaned) return true;
  }
  return false;
}

function hotpCode(key: Buffer, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  const bin =
    ((hmac[offset]!     & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) <<  8) |
     (hmac[offset + 3]! & 0xff);
  return (bin % 10 ** DIGITS).toString().padStart(DIGITS, "0");
}

function base32Decode(s: string): Buffer {
  const cleaned = s.replace(/=+$/, "").toUpperCase();
  let bits = "";
  for (const ch of cleaned) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) continue;
    bits += v.toString(2).padStart(5, "0");
  }
  const out = Buffer.alloc(Math.floor(bits.length / 8));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  return out;
}

/** Generate N human-readable recovery codes (8 chars, dash-separated). */
export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const buf = randomBytes(5);
    let s = "";
    for (const b of buf) s += ALPHABET[b % 32];
    codes.push(`${s.slice(0, 4)}-${s.slice(4)}`);
  }
  return codes;
}
