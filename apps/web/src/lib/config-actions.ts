/**
 * Server actions for the setup wizard and the ongoing /admin/config page.
 *
 * Each action is small and writes:
 *   - the relevant SiteConfig keys
 *   - any secrets via setSecret
 *   - an AuditLog row recording what changed
 *
 * The wizard composes them; the admin page calls them individually.
 */
"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { auth, userIdFromSession } from "./auth";
import { prisma } from "./prisma";
import { setConfigBulk, type RuntimeConfig } from "./config";
import { setSecret, type SecretKey } from "./secrets";
import { setupAllowed, markSetupComplete } from "./setup-guard";

// ---------- Setup-time gate ---------------------------------------------------

async function requireSetupOrAdmin(): Promise<string> {
  // During first-run setup there is no admin yet — we trust that
  // setupAllowed() returns true (no admin OR SETUP_TOKEN matched).
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (session?.user && (role === "ADMIN" || role === "OWNER")) {
    return userIdFromSession(session) ?? "system";
  }
  if (await setupAllowed()) return "setup";
  throw new Error("forbidden");
}

async function requireAdmin(): Promise<string> {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!session?.user || (role !== "ADMIN" && role !== "OWNER")) {
    throw new Error("forbidden");
  }
  return userIdFromSession(session) ?? "system";
}

// ---------- Identity ---------------------------------------------------------

export async function saveIdentityAction(formData: FormData): Promise<void> {
  const actor = await requireSetupOrAdmin();
  const patch: Partial<RuntimeConfig> = {
    siteName:   String(formData.get("siteName") ?? "").slice(0, 80),
    tagline:    String(formData.get("tagline") ?? "").slice(0, 200),
    description:String(formData.get("description") ?? "").slice(0, 500),
    domain:     String(formData.get("domain") ?? "").slice(0, 200),
    legalName:  String(formData.get("legalName") ?? "").slice(0, 200),
    licenseFooter: String(formData.get("licenseFooter") ?? "").slice(0, 500),
    supportEmail:  String(formData.get("supportEmail") ?? "").slice(0, 254),
    supportHours:  String(formData.get("supportHours") ?? "").slice(0, 80),
    helpUrl:       String(formData.get("helpUrl") ?? "").slice(0, 500),
  };
  await setConfigBulk(patch, actor);
  await audit(actor, "saveIdentity", { keys: Object.keys(patch) });
  revalidatePath("/admin/config");
}

// ---------- Compliance -------------------------------------------------------

export async function saveComplianceAction(formData: FormData): Promise<void> {
  const actor = await requireSetupOrAdmin();
  const allowed = String(formData.get("allowedCountries") ?? "")
    .split(/[,\s]+/)
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z]{2}$/.test(s));
  const minAge = clamp(Number(formData.get("minAge") ?? 18), 18, 25);
  const helplineLabel = String(formData.get("helplineLabel") ?? "").slice(0, 80);
  const helplineUrl   = String(formData.get("helplineUrl") ?? "").slice(0, 500);
  const helplinePhone = String(formData.get("helplinePhone") ?? "").slice(0, 80);

  await setConfigBulk({
    allowedCountries: allowed,
    rg: { helplineLabel, helplineUrl, helplinePhone, minAge } as RuntimeConfig["rg"],
  }, actor);
  await audit(actor, "saveCompliance", { allowedCountries: allowed, minAge });
  revalidatePath("/admin/config");
}

// ---------- RG defaults ------------------------------------------------------

export async function saveRgDefaultsAction(formData: FormData): Promise<void> {
  const actor = await requireSetupOrAdmin();
  const dailyDepositMajor   = clamp(Number(formData.get("daily")   ?? 500),  0, 1_000_000);
  const weeklyDepositMajor  = clamp(Number(formData.get("weekly")  ?? 2000), 0, 1_000_000);
  const monthlyDepositMajor = clamp(Number(formData.get("monthly") ?? 5000), 0, 1_000_000);
  const cooloffIncreaseDelayHours = clamp(Number(formData.get("cooloff") ?? 24), 1, 720);
  await setConfigBulk({
    rgDefaults: { dailyDepositMajor, weeklyDepositMajor, monthlyDepositMajor, cooloffIncreaseDelayHours },
  }, actor);
  await audit(actor, "saveRgDefaults", { dailyDepositMajor, weeklyDepositMajor, monthlyDepositMajor });
  revalidatePath("/admin/config");
}

// ---------- Providers (selection + secrets) ----------------------------------

export async function saveProvidersAction(formData: FormData): Promise<void> {
  const actor = await requireSetupOrAdmin();
  const payment = String(formData.get("payment") ?? "stub");
  const kyc     = String(formData.get("kyc") ?? "stub");
  const geo     = String(formData.get("geo") ?? "stub");
  await setConfigBulk({ providers: { payment, kyc, geo } }, actor);

  // Save any provided secrets — empty string clears.
  const secretFields: SecretKey[] = [
    "PAYMENT_PROVIDER_API_KEY",
    "PAYMENT_PROVIDER_WEBHOOK_SECRET",
    "PAYMENT_PROVIDER_MERCHANT_ID",
    "KYC_PROVIDER_API_KEY",
    "KYC_PROVIDER_WEBHOOK_SECRET",
    "GEO_PROVIDER_API_KEY",
  ];
  for (const k of secretFields) {
    const v = formData.get(k);
    if (v === null) continue;                   // field absent → don't touch
    const s = String(v);
    if (s === "" && !formData.has(`${k}__clear`)) continue;
    await setSecret({ key: k, plaintext: s, actorId: actor });
  }
  await audit(actor, "saveProviders", { payment, kyc, geo });
  revalidatePath("/admin/config");
}

// ---------- Game catalogue ---------------------------------------------------

export async function saveGameCatalogAction(formData: FormData): Promise<void> {
  const actor = await requireSetupOrAdmin();
  const enabled: Record<string, boolean> = {};
  for (const id of ["holdem", "omaha", "stud", "blackjack", "slots"]) {
    enabled[id] = formData.get(`enabled_${id}`) === "on";
  }
  await setConfigBulk({ gameEnabled: enabled }, actor);
  await audit(actor, "saveGameCatalog", { enabled });
  revalidatePath("/admin/config");
}

// ---------- First-run admin creation -----------------------------------------

export async function createFirstAdminAction(formData: FormData): Promise<void> {
  if (!(await setupAllowed())) throw new Error("setup is locked");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!/^.+@.+\..+$/.test(email)) redirect("/setup?step=admin&error=invalid+email");
  if (password.length < 12) redirect("/setup?step=admin&error=password+must+be+12%2B+chars");

  // CRITICAL: refuse to upsert. If a user with this email already exists,
  // someone with SETUP_TOKEN could otherwise promote them to OWNER and reset
  // their password. Setup is for *creating* the first owner only.
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) redirect("/setup?step=admin&error=email+already+registered+as+a+player");

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({
    data: { email, passwordHash, role: "OWNER", emailVerified: new Date() },
    select: { id: true },
  });
  const cash = await prisma.ledgerAccount.upsert({
    where: { type_ownerUserId_currency: { type: "USER_CASH", ownerUserId: user.id, currency: "USD" } },
    create: { type: "USER_CASH", ownerUserId: user.id, currency: "USD" },
    update: {},
  });
  const bonus = await prisma.ledgerAccount.upsert({
    where: { type_ownerUserId_currency: { type: "USER_BONUS", ownerUserId: user.id, currency: "USD" } },
    create: { type: "USER_BONUS", ownerUserId: user.id, currency: "USD" },
    update: {},
  });
  await prisma.wallet.upsert({
    where: { userId: user.id },
    create: { userId: user.id, cashAccountId: cash.id, bonusAccountId: bonus.id },
    update: {},
  });
  await markSetupComplete(user.id);
  redirect("/login?registered=1");
}

// ---------- Logo / asset upload ---------------------------------------------

export async function uploadBrandingAssetAction(formData: FormData): Promise<void> {
  const actor = await requireSetupOrAdmin();
  const key = String(formData.get("key") ?? "").replace(/[^a-zA-Z0-9._-]/g, "");
  if (!key) return;
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return;
  if (file.size > 512 * 1024) {
    redirect("/admin/config?section=branding&error=file+too+large+(max+512kb)");
  }
  const ALLOWED = new Set(["image/svg+xml", "image/png", "image/x-icon", "image/jpeg", "image/webp"]);
  if (!ALLOWED.has(file.type)) {
    redirect("/admin/config?section=branding&error=unsupported+file+type");
  }
  const data = Buffer.from(await file.arrayBuffer());
  await prisma.brandingAsset.upsert({
    where: { key },
    create: { key, contentType: file.type, data, updatedBy: actor },
    update: { contentType: file.type, data, updatedBy: actor },
  });
  await audit(actor, "uploadAsset", { key, size: file.size });
  revalidatePath("/admin/config");
}

// ---------- helpers ----------------------------------------------------------

async function audit(actorId: string, action: string, detail: object): Promise<void> {
  const enumAction = action === "uploadAsset" ? "ADMIN_BRANDING_UPLOADED" : "ADMIN_CONFIG_CHANGED";
  await prisma.auditLog.create({
    data: {
      action: enumAction,
      actorId: actorId === "setup" ? null : actorId,
      detailJson: { configAction: action, ...detail },
    },
  });
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, isFinite(n) ? n : lo));
}
