/**
 * Compliance gates: geo-block, age-gate, KYC-required, RG limits.
 * Each gate is a pure function returning a discriminated result so callers
 * can branch on the specific reason and surface the right copy/error code.
 */
import { brand } from "@gametime/branding";
import { getConfig } from "./config";

export type GateOk = { ok: true };
export type GateFail =
  | { ok: false; reason: "geo_blocked"; country?: string }
  | { ok: false; reason: "underage"; minAge: number }
  | { ok: false; reason: "kyc_required"; level: "soft" | "full" }
  | { ok: false; reason: "self_excluded" }
  | { ok: false; reason: "rg_limit"; scope: string };

export type GateResult = GateOk | GateFail;

/**
 * Resolve country from IP using the configured geo provider.
 * Implementation must call MaxMind / ipinfo / ipapi based on env. The default
 * stub returns null which fails closed.
 */
export async function getCountry(ip: string): Promise<string | null> {
  const provider = process.env.GEO_PROVIDER ?? "stub";
  switch (provider) {
    case "stub":
      return null; // fail closed
    // case "ipinfo":
    //   return await ipinfoLookup(ip, process.env.GEO_PROVIDER_API_KEY!);
    default:
      return null;
  }
}

/**
 * Synchronous geo-block using a pre-resolved allowed-countries list.
 * Used by NextAuth (which can't easily do an async lookup in `authorize`)
 * — pass the merged list from the caller. Use `geoBlockAsync` elsewhere.
 */
export function geoBlock(country: string | null, allowedOverride?: string[]): GateResult {
  const allowed = allowedOverride ?? (process.env.ALLOWED_COUNTRIES ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (allowed.length === 0) return { ok: false, reason: "geo_blocked" }; // fail closed
  if (!country) return { ok: false, reason: "geo_blocked" };
  if (!allowed.includes(country.toUpperCase())) {
    return { ok: false, reason: "geo_blocked", country };
  }
  return { ok: true };
}

/** Reads runtime config; preferred everywhere except auth callbacks. */
export async function geoBlockAsync(country: string | null): Promise<GateResult> {
  const cfg = await getConfig();
  return geoBlock(country, cfg.allowedCountries);
}

export async function ageGateAsync(dateOfBirth: Date | null): Promise<GateResult> {
  const cfg = await getConfig();
  if (!dateOfBirth) return { ok: false, reason: "underage", minAge: cfg.rg.minAge };
  return ageGate(dateOfBirth, cfg.rg.minAge);
}

export function ageGate(dateOfBirth: Date | null, minAgeOverride?: number): GateResult {
  const minAge = minAgeOverride ?? brand.config.responsibleGambling.minAge;
  if (!dateOfBirth) return { ok: false, reason: "underage", minAge };
  const now = new Date();
  let years = now.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  const m = now.getUTCMonth() - dateOfBirth.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dateOfBirth.getUTCDate())) years -= 1;
  if (years < minAge) return { ok: false, reason: "underage", minAge };
  return { ok: true };
}

/**
 * Look up the user's KYC status; if the action requires a higher level than
 * they have, return kyc_required. Trigger points:
 *   - depositing for the first time → soft
 *   - withdrawing OR depositing > threshold → full
 */
export function kycGate(
  status: "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED" | "EXPIRED",
  required: "soft" | "full",
): GateResult {
  if (required === "soft") {
    if (status === "VERIFIED" || status === "PENDING") return { ok: true };
    return { ok: false, reason: "kyc_required", level: "soft" };
  }
  if (status === "VERIFIED") return { ok: true };
  return { ok: false, reason: "kyc_required", level: "full" };
}

/**
 * RG deposit/loss/wager limit check. Caller passes the proposed amount in
 * minor units and the running totals over the limit window. Returns rg_limit
 * if any active limit would be breached.
 */
export function rgDepositLimitCheck(args: {
  proposedMinor: bigint;
  dailyTotalMinor: bigint;
  weeklyTotalMinor: bigint;
  monthlyTotalMinor: bigint;
  dailyCapMinor: bigint;
  weeklyCapMinor: bigint;
  monthlyCapMinor: bigint;
}): GateResult {
  if (args.dailyTotalMinor + args.proposedMinor > args.dailyCapMinor) {
    return { ok: false, reason: "rg_limit", scope: "daily" };
  }
  if (args.weeklyTotalMinor + args.proposedMinor > args.weeklyCapMinor) {
    return { ok: false, reason: "rg_limit", scope: "weekly" };
  }
  if (args.monthlyTotalMinor + args.proposedMinor > args.monthlyCapMinor) {
    return { ok: false, reason: "rg_limit", scope: "monthly" };
  }
  return { ok: true };
}

/** Format a gate failure into a user-facing message using the branding copy. */
export function gateMessage(fail: GateFail): string {
  switch (fail.reason) {
    case "geo_blocked":   return brand.copy.errors.geoBlocked;
    case "underage":      return brand.copy.errors.underage;
    case "kyc_required":  return brand.copy.errors.kycRequired;
    case "self_excluded": return brand.copy.errors.selfExcluded;
    case "rg_limit":      return brand.copy.errors.rgLimitHit;
  }
}
