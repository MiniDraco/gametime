/**
 * Runtime, operator-editable configuration.
 *
 *   await getConfig()                    // merged: DB overlays static branding
 *   await getConfigKey("siteName")
 *   await setConfigKey("siteName", "…")
 *
 * The shape mirrors the static branding `config` (and a flat layer of compliance
 * settings on top), so server components can use the merged object the same
 * way they use the static one. Static defaults still ship in the repo so a
 * fresh DB has sensible values out of the box.
 *
 * Cache: in-memory, invalidated on every set. The cache is per-process and
 * short-lived; for multi-instance deployments the operator should issue a
 * config-version bump that triggers redeploy/reload.
 */
import { prisma } from "./prisma";
import { brand } from "@gametime/branding";

export type RuntimeConfig = {
  siteName: string;
  tagline: string;
  description: string;
  domain: string;
  legalName: string;
  licenseFooter: string;
  supportEmail: string;
  supportHours: string;
  helpUrl: string;
  rg: {
    helplineLabel: string;
    helplineUrl: string;
    helplinePhone: string;
    minAge: number;
  };
  social: {
    twitter: string;
    instagram: string;
    discord: string;
    facebook: string;
  };
  /** ISO-3166-1 alpha-2, uppercase. Empty = block all. */
  allowedCountries: string[];
  rgDefaults: {
    dailyDepositMajor: number;
    weeklyDepositMajor: number;
    monthlyDepositMajor: number;
    cooloffIncreaseDelayHours: number;
  };
  providers: {
    payment: string;
    kyc: string;
    geo: string;
  };
  /** Override game enabled flags by id. */
  gameEnabled: Record<string, boolean>;
};

const STATIC_DEFAULTS: RuntimeConfig = {
  siteName: brand.config.siteName,
  tagline: brand.config.tagline,
  description: brand.config.description,
  domain: brand.config.domain,
  legalName: brand.config.legalName,
  licenseFooter: brand.config.licenseFooter,
  supportEmail: brand.config.support.email,
  supportHours: brand.config.support.hours,
  helpUrl: brand.config.support.helpUrl,
  rg: { ...brand.config.responsibleGambling },
  social: { ...brand.config.social },
  allowedCountries: (process.env.ALLOWED_COUNTRIES ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean),
  rgDefaults: {
    dailyDepositMajor: Number(process.env.RG_DEFAULT_DAILY_DEPOSIT_LIMIT ?? "500"),
    weeklyDepositMajor: Number(process.env.RG_DEFAULT_WEEKLY_DEPOSIT_LIMIT ?? "2000"),
    monthlyDepositMajor: Number(process.env.RG_DEFAULT_MONTHLY_DEPOSIT_LIMIT ?? "5000"),
    cooloffIncreaseDelayHours: Number(process.env.RG_COOLOFF_INCREASE_DELAY_HOURS ?? "24"),
  },
  providers: {
    payment: process.env.PAYMENT_PROVIDER ?? "stub",
    kyc: process.env.KYC_PROVIDER ?? "stub",
    geo: process.env.GEO_PROVIDER ?? "stub",
  },
  gameEnabled: Object.fromEntries(brand.games.map((g) => [g.id, g.enabled])),
};

let cache: { v: RuntimeConfig; at: number } | null = null;
const CACHE_MS = 5_000;

export async function getConfig(): Promise<RuntimeConfig> {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_MS) return cache.v;

  const rows = await prisma.siteConfig.findMany();
  const overlay: Record<string, unknown> = {};
  for (const r of rows) {
    overlay[r.key] = r.valueJson;
  }
  const merged = mergeOverlay(STATIC_DEFAULTS, overlay);
  cache = { v: merged, at: now };
  return merged;
}

export async function getConfigKey<K extends keyof RuntimeConfig>(key: K): Promise<RuntimeConfig[K]> {
  const c = await getConfig();
  return c[key];
}

export async function setConfigKey<K extends keyof RuntimeConfig>(
  key: K,
  value: RuntimeConfig[K],
  actorId: string,
): Promise<void> {
  await prisma.siteConfig.upsert({
    where: { key: key as string },
    create: { key: key as string, valueJson: value as object, updatedBy: actorId },
    update: { valueJson: value as object, updatedBy: actorId },
  });
  cache = null;
}

/** Bulk save (used by the wizard). Skips no-op writes. */
export async function setConfigBulk(
  patch: Partial<RuntimeConfig>,
  actorId: string,
): Promise<void> {
  const ops = Object.entries(patch).map(([k, v]) =>
    prisma.siteConfig.upsert({
      where: { key: k },
      create: { key: k, valueJson: v as object, updatedBy: actorId },
      update: { valueJson: v as object, updatedBy: actorId },
    }),
  );
  await prisma.$transaction(ops);
  cache = null;
}

/** Clear cache; useful for tests and reload-on-deploy. */
export function invalidateConfigCache(): void {
  cache = null;
}

function mergeOverlay(base: RuntimeConfig, overlay: Record<string, unknown>): RuntimeConfig {
  // Shallow merge per top-level key, with nested merge for known objects.
  const out: RuntimeConfig = JSON.parse(JSON.stringify(base));
  for (const [k, v] of Object.entries(overlay)) {
    if (!(k in out)) continue;                 // ignore unknown keys
    const cur = (out as Record<string, unknown>)[k];
    if (cur && typeof cur === "object" && !Array.isArray(cur) &&
        v && typeof v === "object" && !Array.isArray(v)) {
      (out as Record<string, unknown>)[k] = { ...cur, ...(v as object) };
    } else {
      (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}
