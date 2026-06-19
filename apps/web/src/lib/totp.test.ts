/**
 * TOTP coverage. Verifies our RFC 6238 implementation against the spec's
 * published test vectors and covers ±1-step skew tolerance.
 *
 * Spec test vectors (T0=0, X=30, SHA-1, secret = "12345678901234567890"
 * which is base32 "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"):
 *   t=59           → 287082
 *   t=1111111109   → 081804
 *   t=1111111111   → 050471
 *   t=1234567890   → 005924
 *   t=2000000000   → 279037
 */
import { describe, it, expect } from "vitest";
import { totpCode, verifyTotp, generateBase32Secret, generateRecoveryCodes } from "./totp";

const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // RFC 6238 test secret

describe("TOTP - RFC 6238 vectors", () => {
  it("t=59 → 287082", () => expect(totpCode(SECRET, 59)).toBe("287082"));
  it("t=1111111109 → 081804", () => expect(totpCode(SECRET, 1111111109)).toBe("081804"));
  it("t=1111111111 → 050471", () => expect(totpCode(SECRET, 1111111111)).toBe("050471"));
  it("t=1234567890 → 005924", () => expect(totpCode(SECRET, 1234567890)).toBe("005924"));
  it("t=2000000000 → 279037", () => expect(totpCode(SECRET, 2000000000)).toBe("279037"));
});

describe("verifyTotp", () => {
  it("accepts current step", () => {
    const t = 1234567890;
    expect(verifyTotp(SECRET, totpCode(SECRET, t), t)).toBe(true);
  });
  it("accepts ±1-step skew", () => {
    const t = 1234567890;
    expect(verifyTotp(SECRET, totpCode(SECRET, t - 30), t)).toBe(true);
    expect(verifyTotp(SECRET, totpCode(SECRET, t + 30), t)).toBe(true);
  });
  it("rejects ±2-step skew", () => {
    const t = 1234567890;
    expect(verifyTotp(SECRET, totpCode(SECRET, t - 60), t)).toBe(false);
    expect(verifyTotp(SECRET, totpCode(SECRET, t + 60), t)).toBe(false);
  });
  it("rejects non-numeric input", () => {
    expect(verifyTotp(SECRET, "abcdef")).toBe(false);
    expect(verifyTotp(SECRET, "12345")).toBe(false);
    expect(verifyTotp(SECRET, "1234567")).toBe(false);
  });
  it("strips whitespace", () => {
    const code = totpCode(SECRET, 1234567890);
    const spaced = code.slice(0, 3) + " " + code.slice(3);
    expect(verifyTotp(SECRET, spaced, 1234567890)).toBe(true);
  });
});

describe("secret + recovery code generation", () => {
  it("generates a 32-char base32 secret by default", () => {
    const s = generateBase32Secret();
    expect(s).toMatch(/^[A-Z2-7]{32,}$/);
  });
  it("generates unique recovery codes", () => {
    const codes = generateRecoveryCodes(50);
    expect(new Set(codes).size).toBe(50);
    for (const c of codes) expect(c).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}$/);
  });
});
