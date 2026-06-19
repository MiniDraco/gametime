/**
 * Setup wizard. Runs only when no admin exists yet (or when SETUP_TOKEN is
 * provided as ?token=). Walks the operator through six steps; each step's
 * Save & continue button posts a server action that persists the section
 * to SiteConfig / SecretConfig / BrandingAsset and increments `step`.
 *
 * The final step ("Bake") creates the OWNER account, marks setup complete,
 * and redirects to /login.
 */
import Link from "next/link";
import { redirect } from "next/navigation";
import { brand } from "@gametime/branding";
import { getConfig } from "@/lib/config";
import { listSecretHints } from "@/lib/secrets";
import {
  saveIdentityAction,
  saveComplianceAction,
  saveRgDefaultsAction,
  saveProvidersAction,
  uploadBrandingAssetAction,
  createFirstAdminAction,
} from "@/lib/config-actions";

const STEPS = [
  { id: "identity",  title: "Identity",   blurb: "Name, domain, support" },
  { id: "branding",  title: "Branding",   blurb: "Logo + assets" },
  { id: "compliance",title: "Compliance", blurb: "Licence, geo, age" },
  { id: "rg",        title: "Limits",     blurb: "Default RG limits" },
  { id: "providers", title: "Providers",  blurb: "Payment + KYC keys" },
  { id: "admin",     title: "Owner",      blurb: "Create your account" },
] as const;
type StepId = (typeof STEPS)[number]["id"];

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string; error?: string; ok?: string; token?: string }>;
}) {
  const sp = await searchParams;
  const step = (STEPS.find((s) => s.id === sp.step)?.id ?? "identity") as StepId;
  const cfg = await getConfig();
  const hints = await listSecretHints();
  const hintMap = new Map(hints.map((h) => [h.key, h.hint ?? ""]));

  return (
    <div>
      <h1 className="font-display text-3xl text-text-hi">Welcome — let's get your site live</h1>
      <p className="mt-1 text-sm text-text-mid">
        You'll fill in a few sections, click <strong className="text-brand-300">Bake</strong>, and start playing.
        Most settings can be changed later in <code>/admin/config</code>.
      </p>

      <Stepper current={step} />

      {sp.error && (
        <div className="mt-4 rounded-md border border-loss/40 bg-loss/10 p-3 text-sm text-loss">
          {sp.error}
        </div>
      )}
      {sp.ok && (
        <div className="mt-4 rounded-md border border-win/40 bg-win/10 p-3 text-sm text-win">
          Saved.
        </div>
      )}

      <div className="mt-6">
        {step === "identity"   && <IdentityStep cfg={cfg} />}
        {step === "branding"   && <BrandingStep />}
        {step === "compliance" && <ComplianceStep cfg={cfg} />}
        {step === "rg"         && <RgStep cfg={cfg} />}
        {step === "providers"  && <ProvidersStep cfg={cfg} hintMap={hintMap} />}
        {step === "admin"      && <AdminStep />}
      </div>
    </div>
  );
}

// -------------------------------------------------------------------- stepper

function Stepper({ current }: { current: StepId }) {
  const idx = STEPS.findIndex((s) => s.id === current);
  return (
    <ol className="mt-6 flex flex-wrap gap-2 text-xs">
      {STEPS.map((s, i) => {
        const done = i < idx;
        const active = i === idx;
        return (
          <li key={s.id} className={`rounded-md border px-3 py-2 ${
            active ? "border-brand-500 bg-brand-500/10 text-text-hi"
                   : done ? "border-win/40 bg-win/10 text-win"
                   : "border-surface-3 text-text-mid"
          }`}>
            <Link href={`/setup?step=${s.id}`} className="block">
              <div className="font-medium">{i + 1}. {s.title}</div>
              <div className="text-text-lo">{s.blurb}</div>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------- 1. identity

function IdentityStep({ cfg }: { cfg: Awaited<ReturnType<typeof getConfig>> }) {
  async function action(fd: FormData): Promise<void> {
    "use server";
    await saveIdentityAction(fd);
    redirect("/setup?step=branding&ok=1");
  }
  return (
    <form action={action} className="space-y-4 rounded-lg border border-surface-3 bg-surface-1 p-6">
      <Field name="siteName" label="Site name" defaultValue={cfg.siteName} hint="Header, emails, page titles." />
      <Field name="tagline"  label="Tagline" defaultValue={cfg.tagline} />
      <Field name="description" label="Short description" defaultValue={cfg.description} hint="SEO + Open Graph card." />
      <Field name="domain" label="Domain (no protocol)" defaultValue={cfg.domain} hint="e.g. play.acme-cards.com" />
      <Field name="legalName" label="Legal entity name" defaultValue={cfg.legalName} hint="Footer + T&Cs." />
      <Field name="licenseFooter" label="Licence text" defaultValue={cfg.licenseFooter} hint="Required by every regulator." />
      <div className="grid gap-4 md:grid-cols-2">
        <Field name="supportEmail" label="Support email" type="email" defaultValue={cfg.supportEmail} />
        <Field name="supportHours" label="Support hours" defaultValue={cfg.supportHours} />
      </div>
      <Field name="helpUrl" label="Help URL" defaultValue={cfg.helpUrl} hint="Knowledge base / FAQ." />
      <SaveButton next="branding">Save & continue →</SaveButton>
    </form>
  );
}

// ---------------------------------------------------------------- 2. branding

async function BrandingStep() {
  async function action(fd: FormData): Promise<void> {
    "use server";
    await uploadBrandingAssetAction(fd);
    redirect("/setup?step=branding&ok=1");
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-text-mid">
        Upload your logo, mark, favicon, and OG share image. SVG preferred. PNG/JPEG/WEBP also accepted (≤ 512&nbsp;KB each).
        Skip any you don't have — defaults will continue to render.
      </p>
      {[
        { key: "logo.svg",      label: "Header logo",     hint: "Around 480 × 112 px transparent." },
        { key: "logo-mark.svg", label: "Square mark",     hint: "256 × 256, used for app icon." },
        { key: "favicon.svg",   label: "Favicon",         hint: "32 × 32 SVG or ICO." },
        { key: "og-default.svg",label: "Share card (OG)", hint: "1200 × 630, used on social shares." },
      ].map((a) => (
        <form key={a.key} action={action} className="flex items-center gap-3 rounded-lg border border-surface-3 bg-surface-1 p-4">
          <div className="flex-1">
            <div className="font-medium text-text-hi">{a.label}</div>
            <div className="text-xs text-text-lo">{a.hint}</div>
            <img
              src={`/branding/assets/${a.key}?_=${Date.now()}`}
              alt={a.label}
              className="mt-2 h-12 w-auto rounded bg-surface-0 p-1"
            />
          </div>
          <div className="flex flex-col items-end gap-2">
            <input type="hidden" name="key" value={a.key} />
            <input type="file" name="file" accept="image/svg+xml,image/png,image/jpeg,image/webp,image/x-icon" className="text-xs text-text-mid" />
            <button className="rounded-md border border-brand-500/40 px-3 py-1 text-xs text-brand-300 hover:bg-brand-500/10">
              Upload
            </button>
          </div>
        </form>
      ))}
      <div className="flex justify-end pt-2">
        <Link href="/setup?step=compliance" className="rounded-md bg-brand-500 px-5 py-2 font-medium text-ink hover:bg-brand-400">
          Continue →
        </Link>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 3. compliance

function ComplianceStep({ cfg }: { cfg: Awaited<ReturnType<typeof getConfig>> }) {
  async function action(fd: FormData): Promise<void> {
    "use server";
    await saveComplianceAction(fd);
    redirect("/setup?step=rg&ok=1");
  }
  return (
    <form action={action} className="space-y-4 rounded-lg border border-surface-3 bg-surface-1 p-6">
      <Field
        name="allowedCountries"
        label="Allowed countries"
        defaultValue={cfg.allowedCountries.join(", ")}
        hint="Comma-separated ISO codes (e.g. GB, MT, DE). EMPTY = block all traffic. This list must match your licence."
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Field name="minAge" label="Minimum legal age" type="number" min={18} max={25} defaultValue={String(cfg.rg.minAge)} />
        <Field name="helplineLabel" label="Helpline name" defaultValue={cfg.rg.helplineLabel} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field name="helplineUrl" label="Helpline URL" defaultValue={cfg.rg.helplineUrl} />
        <Field name="helplinePhone" label="Helpline phone" defaultValue={cfg.rg.helplinePhone} />
      </div>
      <SaveButton next="rg">Save & continue →</SaveButton>
    </form>
  );
}

// ---------------------------------------------------------------- 4. RG defaults

function RgStep({ cfg }: { cfg: Awaited<ReturnType<typeof getConfig>> }) {
  async function action(fd: FormData): Promise<void> {
    "use server";
    await saveRgDefaultsAction(fd);
    redirect("/setup?step=providers&ok=1");
  }
  const sym = brand.currency.symbol;
  return (
    <form action={action} className="space-y-4 rounded-lg border border-surface-3 bg-surface-1 p-6">
      <p className="text-sm text-text-mid">
        Default deposit caps applied to new players. Each player can lower (immediate) or raise (after a cooling-off) their own.
      </p>
      <div className="grid gap-4 md:grid-cols-3">
        <Field name="daily"   label={`Daily   (${sym})`} type="number" min={0} defaultValue={String(cfg.rgDefaults.dailyDepositMajor)} />
        <Field name="weekly"  label={`Weekly  (${sym})`} type="number" min={0} defaultValue={String(cfg.rgDefaults.weeklyDepositMajor)} />
        <Field name="monthly" label={`Monthly (${sym})`} type="number" min={0} defaultValue={String(cfg.rgDefaults.monthlyDepositMajor)} />
      </div>
      <Field
        name="cooloff" label="Cooling-off delay for raises (hours)" type="number" min={1} max={720}
        defaultValue={String(cfg.rgDefaults.cooloffIncreaseDelayHours)}
        hint="Limit increases take effect after this many hours. UKGC mandates ≥ 24."
      />
      <SaveButton next="providers">Save & continue →</SaveButton>
    </form>
  );
}

// ---------------------------------------------------------------- 5. providers

function ProvidersStep({
  cfg, hintMap,
}: {
  cfg: Awaited<ReturnType<typeof getConfig>>;
  hintMap: Map<string, string>;
}) {
  async function action(fd: FormData): Promise<void> {
    "use server";
    await saveProvidersAction(fd);
    redirect("/setup?step=admin&ok=1");
  }
  return (
    <form action={action} className="space-y-6 rounded-lg border border-surface-3 bg-surface-1 p-6">
      <p className="text-sm text-text-mid">
        Pick your gaming-licensed providers. Stripe is <strong>not</strong> permitted for real-money play.
        API keys are encrypted at rest with your <code>CONFIG_ENCRYPTION_KEY</code>.
      </p>

      <Section title="Payment processor">
        <div className="grid gap-4 md:grid-cols-2">
          <Select name="payment" label="Provider" value={cfg.providers.payment}
            options={["stub", "worldpay-gaming", "paymentiq", "nuvei", "trustly", "skrill", "neteller"]} />
        </div>
        <SecretField name="PAYMENT_PROVIDER_API_KEY"      label="API key"        hint={hintMap.get("PAYMENT_PROVIDER_API_KEY")} />
        <SecretField name="PAYMENT_PROVIDER_WEBHOOK_SECRET" label="Webhook secret" hint={hintMap.get("PAYMENT_PROVIDER_WEBHOOK_SECRET")} />
        <SecretField name="PAYMENT_PROVIDER_MERCHANT_ID"  label="Merchant ID"    hint={hintMap.get("PAYMENT_PROVIDER_MERCHANT_ID")} />
      </Section>

      <Section title="KYC provider">
        <Select name="kyc" label="Provider" value={cfg.providers.kyc}
          options={["stub", "sumsub", "jumio", "onfido", "veriff"]} />
        <SecretField name="KYC_PROVIDER_API_KEY"      label="API key"        hint={hintMap.get("KYC_PROVIDER_API_KEY")} />
        <SecretField name="KYC_PROVIDER_WEBHOOK_SECRET" label="Webhook secret" hint={hintMap.get("KYC_PROVIDER_WEBHOOK_SECRET")} />
      </Section>

      <Section title="Geo-IP provider">
        <Select name="geo" label="Provider" value={cfg.providers.geo}
          options={["stub", "ipinfo", "ipapi", "maxmind"]} />
        <SecretField name="GEO_PROVIDER_API_KEY" label="API key" hint={hintMap.get("GEO_PROVIDER_API_KEY")} />
      </Section>

      <SaveButton next="admin">Save & continue →</SaveButton>
    </form>
  );
}

// ---------------------------------------------------------------- 6. owner

function AdminStep() {
  async function action(fd: FormData): Promise<void> {
    "use server";
    await createFirstAdminAction(fd);
  }
  return (
    <form action={action} className="space-y-4 rounded-lg border border-surface-3 bg-surface-1 p-6">
      <p className="text-sm text-text-mid">
        Create your operator account. This will be the OWNER role — full admin access.
      </p>
      <Field name="email" label="Owner email" type="email" />
      <Field name="password" label="Password (12+ chars)" type="password" hint="Mix upper, lower, digits. Use a password manager." />
      <p className="text-xs text-text-lo">
        After clicking <strong className="text-brand-300">Bake</strong>, the wizard locks. You can keep editing settings at <code>/admin/config</code>.
      </p>
      <button type="submit" className="rounded-md bg-brand-500 px-8 py-3 font-medium text-ink shadow-glow hover:bg-brand-400">
        🔥 Bake
      </button>
    </form>
  );
}

// ---------------------------------------------------------------- form atoms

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

function Select({
  name, label, value, options,
}: {
  name: string; label: string; value: string; options: string[];
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-text-mid">{label}</span>
      <select
        name={name} defaultValue={value}
        className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
      >
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

function SecretField({ name, label, hint }: { name: string; label: string; hint?: string }) {
  return (
    <label className="mt-3 block">
      <span className="mb-1 block text-sm text-text-mid">{label}</span>
      <input
        name={name} type="password"
        placeholder={hint ? `… (last 4: ${hint})` : "Paste new value"}
        className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 font-mono text-sm text-text-hi focus:border-brand-500 focus:outline-none"
      />
      <span className="mt-1 block text-xs text-text-lo">
        {hint ? "A value is set. Paste a new one to replace; leave blank to keep." : "Not yet set."}
      </span>
    </label>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-surface-3 bg-surface-2 p-4">
      <div className="mb-3 text-sm uppercase tracking-wider text-text-lo">{title}</div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function SaveButton({ next, children }: { next: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-end pt-2">
      <button name="next" value={next} className="rounded-md bg-brand-500 px-5 py-2 font-medium text-ink hover:bg-brand-400">
        {children}
      </button>
    </div>
  );
}
