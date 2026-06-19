/**
 * Operator config — same surfaces as the setup wizard, but available
 * permanently to admins after launch. Single page; sections collapse with
 * <details>. Each section's Save action is independent so a partial change
 * doesn't require touching the rest.
 *
 * This page is the operator's one-stop shop: rebrand, change provider, swap
 * API keys, tune RG, toggle games, upload a new logo, all without touching
 * code or env files.
 */
import Link from "next/link";
import { brand } from "@gametime/branding";
import { getConfig } from "@/lib/config";
import { listSecretHints } from "@/lib/secrets";
import {
  saveIdentityAction,
  saveComplianceAction,
  saveRgDefaultsAction,
  saveProvidersAction,
  saveGameCatalogAction,
  uploadBrandingAssetAction,
} from "@/lib/config-actions";

export default async function AdminConfigPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string; ok?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const cfg = await getConfig();
  const hints = await listSecretHints();
  const hintMap = new Map(hints.map((h) => [h.key, h.hint ?? ""]));

  return (
    <div>
      <h1 className="font-display text-2xl text-text-hi">Site configuration</h1>
      <p className="mt-1 text-sm text-text-mid">
        Everything an operator can change without a redeploy. Changes save to the database and apply within seconds.
      </p>

      {sp.ok && (
        <div className="mt-4 rounded-md border border-win/40 bg-win/10 p-3 text-sm text-win">Saved.</div>
      )}
      {sp.error && (
        <div className="mt-4 rounded-md border border-loss/40 bg-loss/10 p-3 text-sm text-loss">{sp.error}</div>
      )}

      {/* IDENTITY ----------------------------------------------------------- */}
      <Section title="Site identity" subtitle="Name, tagline, support, legal" open={sp.section === "identity"}>
        <form action={saveIdentityAction} className="space-y-4">
          <Field name="siteName" label="Site name" defaultValue={cfg.siteName} />
          <Field name="tagline" label="Tagline" defaultValue={cfg.tagline} />
          <Field name="description" label="Description" defaultValue={cfg.description} />
          <Field name="domain" label="Domain" defaultValue={cfg.domain} />
          <Field name="legalName" label="Legal entity" defaultValue={cfg.legalName} />
          <Field name="licenseFooter" label="Licence footer" defaultValue={cfg.licenseFooter} />
          <div className="grid gap-4 md:grid-cols-2">
            <Field name="supportEmail" label="Support email" type="email" defaultValue={cfg.supportEmail} />
            <Field name="supportHours" label="Support hours" defaultValue={cfg.supportHours} />
          </div>
          <Field name="helpUrl" label="Help URL" defaultValue={cfg.helpUrl} />
          <SaveBtn />
        </form>
      </Section>

      {/* BRANDING ASSETS ---------------------------------------------------- */}
      <Section title="Branding assets" subtitle="Logo, mark, favicon, OG card" open={sp.section === "branding"}>
        <p className="text-sm text-text-mid">
          Upload to override the in-repo defaults. Files are stored in the database and served via <code>/branding/assets/*</code>.
        </p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {[
            { key: "logo.svg", label: "Header logo" },
            { key: "logo-mark.svg", label: "Square mark" },
            { key: "favicon.svg", label: "Favicon" },
            { key: "og-default.svg", label: "OG share card" },
          ].map((a) => (
            <form key={a.key} action={uploadBrandingAssetAction} className="flex items-center gap-3 rounded-md border border-surface-3 bg-surface-2 p-3">
              <img src={`/branding/assets/${a.key}?_=${Date.now()}`} alt={a.label} className="h-10 w-auto rounded bg-surface-0 p-1" />
              <div className="flex-1">
                <div className="text-sm font-medium text-text-hi">{a.label}</div>
                <input type="hidden" name="key" value={a.key} />
                <input type="file" name="file" accept="image/svg+xml,image/png,image/jpeg,image/webp,image/x-icon" className="mt-1 text-xs" />
              </div>
              <button className="rounded border border-brand-500/40 px-3 py-1 text-xs text-brand-300 hover:bg-brand-500/10">
                Upload
              </button>
            </form>
          ))}
        </div>
        <p className="mt-3 text-xs text-text-lo">
          Theme colours live in <code>branding/src/theme.ts</code> and require a Tailwind rebuild. Open a follow-up build to change them.
        </p>
      </Section>

      {/* COMPLIANCE --------------------------------------------------------- */}
      <Section title="Compliance" subtitle="Allowed countries, age, helpline" open={sp.section === "compliance"}>
        <form action={saveComplianceAction} className="space-y-4">
          <Field
            name="allowedCountries" label="Allowed countries (comma-separated ISO codes)"
            defaultValue={cfg.allowedCountries.join(", ")}
            hint="Empty list blocks everyone. Must match your operating licence."
          />
          <div className="grid gap-4 md:grid-cols-2">
            <Field name="minAge" label="Minimum legal age" type="number" min={18} max={25} defaultValue={String(cfg.rg.minAge)} />
            <Field name="helplineLabel" label="Helpline name" defaultValue={cfg.rg.helplineLabel} />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Field name="helplineUrl" label="Helpline URL" defaultValue={cfg.rg.helplineUrl} />
            <Field name="helplinePhone" label="Helpline phone" defaultValue={cfg.rg.helplinePhone} />
          </div>
          <SaveBtn />
        </form>
      </Section>

      {/* RG defaults -------------------------------------------------------- */}
      <Section title="Default RG limits" subtitle="Applied to new players" open={sp.section === "rg"}>
        <form action={saveRgDefaultsAction} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <Field name="daily"   label={`Daily (${brand.currency.symbol})`}   type="number" min={0} defaultValue={String(cfg.rgDefaults.dailyDepositMajor)} />
            <Field name="weekly"  label={`Weekly (${brand.currency.symbol})`}  type="number" min={0} defaultValue={String(cfg.rgDefaults.weeklyDepositMajor)} />
            <Field name="monthly" label={`Monthly (${brand.currency.symbol})`} type="number" min={0} defaultValue={String(cfg.rgDefaults.monthlyDepositMajor)} />
          </div>
          <Field name="cooloff" label="Cooling-off (hours) for limit increases" type="number" min={1} max={720} defaultValue={String(cfg.rgDefaults.cooloffIncreaseDelayHours)} />
          <SaveBtn />
        </form>
      </Section>

      {/* PROVIDERS ---------------------------------------------------------- */}
      <Section title="Providers + API keys" subtitle="Payment, KYC, geo-IP" open={sp.section === "providers"}>
        <form action={saveProvidersAction} className="space-y-6">
          <ProviderBlock
            title="Payment processor"
            select={{ name: "payment", value: cfg.providers.payment, options: ["stub", "worldpay-gaming", "paymentiq", "nuvei", "trustly", "skrill", "neteller"] }}
            secrets={[
              { name: "PAYMENT_PROVIDER_API_KEY", label: "API key", hint: hintMap.get("PAYMENT_PROVIDER_API_KEY") },
              { name: "PAYMENT_PROVIDER_WEBHOOK_SECRET", label: "Webhook secret", hint: hintMap.get("PAYMENT_PROVIDER_WEBHOOK_SECRET") },
              { name: "PAYMENT_PROVIDER_MERCHANT_ID", label: "Merchant ID", hint: hintMap.get("PAYMENT_PROVIDER_MERCHANT_ID") },
            ]}
          />
          <ProviderBlock
            title="KYC provider"
            select={{ name: "kyc", value: cfg.providers.kyc, options: ["stub", "sumsub", "jumio", "onfido", "veriff"] }}
            secrets={[
              { name: "KYC_PROVIDER_API_KEY", label: "API key", hint: hintMap.get("KYC_PROVIDER_API_KEY") },
              { name: "KYC_PROVIDER_WEBHOOK_SECRET", label: "Webhook secret", hint: hintMap.get("KYC_PROVIDER_WEBHOOK_SECRET") },
            ]}
          />
          <ProviderBlock
            title="Geo-IP provider"
            select={{ name: "geo", value: cfg.providers.geo, options: ["stub", "ipinfo", "ipapi", "maxmind"] }}
            secrets={[
              { name: "GEO_PROVIDER_API_KEY", label: "API key", hint: hintMap.get("GEO_PROVIDER_API_KEY") },
            ]}
          />
          <SaveBtn />
        </form>
      </Section>

      {/* GAME CATALOG ------------------------------------------------------- */}
      <Section title="Game catalogue" subtitle="Toggle which games appear in the lobby" open={sp.section === "games"}>
        <form action={saveGameCatalogAction} className="space-y-3">
          {brand.games.map((g) => (
            <label key={g.id} className="flex items-center gap-3 rounded-md border border-surface-3 bg-surface-2 p-3">
              <input
                type="checkbox" name={`enabled_${g.id}`}
                defaultChecked={cfg.gameEnabled[g.id] ?? g.enabled}
                className="h-4 w-4"
              />
              <div className="flex-1">
                <div className="font-medium text-text-hi">{g.label}</div>
                <div className="text-xs text-text-lo">{g.blurb}</div>
              </div>
              <span className="text-xs uppercase tracking-wider text-text-lo">{g.kind}</span>
            </label>
          ))}
          <SaveBtn />
        </form>
      </Section>

      <div className="mt-8 text-xs text-text-lo">
        Need to change colours, fonts, or game rules? Those live in <code>branding/src/theme.ts</code> and{" "}
        <code>apps/game-server/src/games/*</code>. They require a redeploy.{" "}
        <Link href="/admin" className="underline hover:text-text-hi">← Back to admin</Link>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------- atoms

function Section({
  title, subtitle, open, children,
}: { title: string; subtitle: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="mt-6 rounded-lg border border-surface-3 bg-surface-1 p-5">
      <summary className="flex cursor-pointer items-center justify-between gap-3">
        <div>
          <div className="font-display text-xl text-text-hi">{title}</div>
          <div className="text-sm text-text-mid">{subtitle}</div>
        </div>
        <span className="text-text-lo">⇕</span>
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}

function Field({
  name, label, defaultValue, hint, type = "text", min, max,
}: {
  name: string; label: string; defaultValue?: string; hint?: string; type?: string; min?: number; max?: number;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-text-mid">{label}</span>
      <input
        name={name} type={type} defaultValue={defaultValue} min={min} max={max}
        className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
      />
      {hint && <span className="mt-1 block text-xs text-text-lo">{hint}</span>}
    </label>
  );
}

function ProviderBlock({
  title, select, secrets,
}: {
  title: string;
  select: { name: string; value: string; options: string[] };
  secrets: Array<{ name: string; label: string; hint?: string }>;
}) {
  return (
    <div className="rounded-md border border-surface-3 bg-surface-2 p-4">
      <div className="mb-3 text-sm uppercase tracking-wider text-text-lo">{title}</div>
      <label className="block">
        <span className="mb-1 block text-sm text-text-mid">Provider</span>
        <select
          name={select.name} defaultValue={select.value}
          className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
        >
          {select.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
      {secrets.map((s) => (
        <label key={s.name} className="mt-3 block">
          <span className="mb-1 block text-sm text-text-mid">{s.label}</span>
          <input
            name={s.name} type="password"
            placeholder={s.hint ? `… (last 4: ${s.hint})` : "Paste new value"}
            className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 font-mono text-sm text-text-hi focus:border-brand-500 focus:outline-none"
          />
          <span className="mt-1 block text-xs text-text-lo">
            {s.hint ? "A value is set. Paste new to replace; leave blank to keep." : "Not set."}
          </span>
        </label>
      ))}
    </div>
  );
}

function SaveBtn() {
  return (
    <div className="flex justify-end pt-2">
      <button className="rounded-md bg-brand-500 px-5 py-2 font-medium text-ink hover:bg-brand-400">
        Save
      </button>
    </div>
  );
}
