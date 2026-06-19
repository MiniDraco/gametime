/**
 * Self-service registration. Enforces:
 *   - Email uniqueness
 *   - Password strength (>= 10 chars, mix of cases & digits)
 *   - Age gate (date of birth >= configured min age)
 *   - Geo allowed (stored country must be in ALLOWED_COUNTRIES)
 *   - Terms + age acknowledgement checkboxes
 *
 * Side effects:
 *   - Creates User + Wallet + USER_CASH/USER_BONUS LedgerAccounts
 *   - Triggers KYC applicant creation (soft) — webhook lands later
 *   - Writes AuditLog row
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { ageGateAsync, geoBlockAsync } from "@/lib/compliance";
import { getKycProvider } from "@/lib/kyc";
import { brand } from "@gametime/branding";
import { rateLimit, auditRateLimit, clientIp } from "@/lib/rate-limit";

const schema = z.object({
  email: z.string().email().max(254),
  displayName: z.string().min(2).max(20).regex(/^[A-Za-z0-9_]+$/, "letters, digits, underscore only"),
  password: z.string().min(10).max(128).regex(/[A-Z]/, "uppercase").regex(/[a-z]/, "lowercase").regex(/\d/, "digit"),
  dob: z.string().refine((s) => !Number.isNaN(Date.parse(s)), "valid date"),
  country: z.string().length(2).regex(/^[A-Za-z]{2}$/),
  age_ack: z.union([z.literal("on"), z.literal("true"), z.boolean()]).optional(),
  terms: z.union([z.literal("on"), z.literal("true"), z.boolean()]).optional(),
});

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const ok = await rateLimit({ key: `register:${ip}`, capacity: 3, refillPerSec: 1 / 3600 });
  if (!ok) {
    await auditRateLimit({ key: `register:${ip}`, ip, endpoint: "/api/auth/register" });
    return NextResponse.json({ error: "too many attempts; try again later" }, { status: 429 });
  }

  const ct = req.headers.get("content-type") ?? "";
  let body: Record<string, unknown>;
  if (ct.includes("application/json")) {
    body = await req.json();
  } else {
    const form = await req.formData();
    body = Object.fromEntries(form);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "invalid input" }, { status: 400 });
  }
  const { email, password, dob, country, displayName } = parsed.data;
  if (!parsed.data.age_ack || !parsed.data.terms) {
    return NextResponse.json({ error: "you must accept terms and age confirmation" }, { status: 400 });
  }

  const dobDate = new Date(dob);
  const ageRes = await ageGateAsync(dobDate);
  if (!ageRes.ok) {
    return NextResponse.json({ error: brand.copy.errors.underage }, { status: 403 });
  }
  const geoRes = await geoBlockAsync(country.toUpperCase());
  if (!geoRes.ok) {
    return NextResponse.json({ error: brand.copy.errors.geoBlocked }, { status: 403 });
  }

  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    return NextResponse.json({ error: "email in use" }, { status: 409 });
  }
  const nameTaken = await prisma.user.findFirst({ where: { displayName }, select: { id: true } });
  if (nameTaken) {
    return NextResponse.json({ error: "display name taken" }, { status: 409 });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  // Self-registration is ALWAYS PLAYER. Admin/owner accounts are created
  // exclusively via the /setup wizard (first-run) or by an existing admin
  // through /admin/users. Reading any env-driven bootstrap email here would
  // let anyone who can see the env (logs, error pages, ops staff) grab ADMIN.
  const user = await prisma.user.create({
    data: {
      email,
      displayName,
      passwordHash,
      dateOfBirth: dobDate,
      countryCode: country.toUpperCase(),
      role: "PLAYER",
    },
  });

  // Create wallet + ledger accounts.
  const cash = await prisma.ledgerAccount.create({ data: { type: "USER_CASH", ownerUserId: user.id, currency: "USD" } });
  const bonus = await prisma.ledgerAccount.create({ data: { type: "USER_BONUS", ownerUserId: user.id, currency: "USD" } });
  await prisma.wallet.create({ data: { userId: user.id, cashAccountId: cash.id, bonusAccountId: bonus.id } });

  // Optional: kick off KYC applicant creation (soft level).
  try {
    const kyc = await getKycProvider();
    const { providerRef } = await kyc.createApplicant({
      userId: user.id,
      email: user.email,
      countryCode: user.countryCode,
      dateOfBirth: user.dateOfBirth,
    });
    await prisma.user.update({ where: { id: user.id }, data: { kycProviderId: providerRef } });
  } catch {
    // Stub provider in dev throws if NODE_ENV=production; in dev it returns a fake ref.
  }

  await prisma.auditLog.create({
    data: { action: "USER_REGISTERED", actorId: user.id, subjectId: user.id },
  });

  // Welcome + email-verification link. Best-effort; doesn't block registration.
  try {
    const [{ sendWelcomeEmail, sendVerificationEmail }, { issueToken }] = await Promise.all([
      import("@/lib/email"),
      import("@/lib/tokens"),
    ]);
    await sendWelcomeEmail(user.email);
    const raw = await issueToken({ kind: "verify", userId: user.id, expiresInMs: 24 * 60 * 60_000 });
    await sendVerificationEmail({ to: user.email, rawToken: raw });
  } catch (e) {
    console.warn("post-register email failed:", e);
  }

  return NextResponse.json({ ok: true, redirect: "/login" });
}
