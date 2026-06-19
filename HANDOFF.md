# Handoff guide — no-tech operator onboarding

Goal: a non-technical operator receives the deployed app and brings the site live by filling in a few forms. **They don't need to touch code or env files.**

## TL;DR — for the operator

1. Open `https://your-domain/setup` on the deployed site (the developer hands you this URL).
2. Fill in the six sections: Identity → Branding → Compliance → Limits → Providers → Owner.
3. Click **🔥 Bake** at the end.
4. Sign in. You're live.

For ongoing edits, go to **Admin → ⚙ Config** at `/admin/config`. Same six sections, available any time.

---

## What the developer must do first (one-time deploy)

These are the things that genuinely require a developer/SRE — they happen once at hosting time, not per-operator-change.

### 1. Provision infrastructure
- Postgres 14+ (e.g. Neon, RDS, Cloud SQL)
- Redis 6+ (e.g. Upstash, Elasticache)
- Two app hosts: Next.js for web, Node for game-server (Vercel + Fly.io is a clean split)
- Audit-log archive bucket with object-lock (e.g. S3 Object Lock) for write-once retention

### 2. Set the bare-minimum environment variables on the web host

Only these are required for the wizard to function:

| Var | Purpose | How to generate |
|---|---|---|
| `DATABASE_URL` | Postgres connection | provided by managed DB |
| `REDIS_URL` | Redis connection | provided by managed Redis |
| `AUTH_SECRET` | NextAuth session signing | `openssl rand -base64 32` |
| `CONFIG_ENCRYPTION_KEY` | Encrypts API keys the operator pastes | `openssl rand -hex 32` |
| `RNG_SEED_HMAC_KEY` | Per-hand commit secret | `openssl rand -hex 32` |
| `GAME_SERVER_INTERNAL_TOKEN` | Web ↔ game-server JWT signing | `openssl rand -hex 32` |
| `APP_URL` | Public web URL | `https://your-domain` |
| `GAME_SERVER_URL` | Public game-server URL | `https://gs.your-domain` |
| `SETUP_TOKEN` | Optional escape hatch | `openssl rand -hex 32` |

Notes:
- **No payment / KYC keys here** — the operator pastes those into the wizard and they're encrypted at rest with `CONFIG_ENCRYPTION_KEY`.
- **No `ALLOWED_COUNTRIES` here** — the operator picks them in the wizard.
- The dev geo-block middleware reads CDN headers (`x-vercel-ip-country` / `cf-ipcountry` / `fly-client-country`); make sure your edge injects one.
- `SETUP_TOKEN` lets you re-open the wizard later via `/setup?token=…` if the operator gets locked out.

### 3. Apply schema and start the apps

```bash
pnpm install
pnpm db:push      # or db:migrate in production
pnpm --filter @gametime/web start
pnpm --filter @gametime/game-server start
```

### 4. Send the operator the URL

`https://your-domain/setup` — that's it. Until they finish, no admin exists, the wizard is the only authenticated page they need.

---

## What the operator does in /setup

| Step | What you fill in | Effect |
|---|---|---|
| 1. Identity | Site name, tagline, domain, support email, **licence text** | Header / footer / page titles / OG cards / emails update everywhere |
| 2. Branding | Upload logo, square mark, favicon, OG share image (SVG/PNG/WEBP, ≤512KB) | Stored in DB, served via `/branding/assets/*`. Defaults from repo continue to render for anything you skip. |
| 3. Compliance | **Allowed countries** (must match licence), legal age, helpline label/URL/phone | Feeds the geo-block middleware, the age-gate at signup, and the footer's responsible-gambling line |
| 4. Limits | Default daily/weekly/monthly deposit caps; cooling-off hours for limit raises | Applied to new players; each can lower (immediate) or raise (after cooling-off) their own |
| 5. Providers | Select payment / KYC / geo provider; paste API keys (encrypted) | Plumbs every deposit, withdrawal, KYC submission, and geo-IP lookup |
| 6. Owner | Email + 12-char-min password | Creates your OWNER user, marks setup complete |

After Bake, the wizard locks. You can keep editing everything except the OWNER creation at `/admin/config`.

---

## Where each setting lives

| Setting | Storage | Live without redeploy? |
|---|---|---|
| Site name, tagline, support, licence text | `SiteConfig` table | ✅ |
| Logo / favicon / OG card | `BrandingAsset` table (binary) | ✅ |
| Payment / KYC / geo provider selection | `SiteConfig` | ✅ |
| Provider API keys / webhook secrets | `SecretConfig` (AES-256-GCM) | ✅ |
| Allowed countries | `SiteConfig` | ✅ |
| Default RG limits | `SiteConfig` | ✅ |
| Min legal age | `SiteConfig` | ✅ |
| Helpline label / URL / phone | `SiteConfig` | ✅ |
| Game catalogue (toggle which games show) | `SiteConfig` | ✅ |
| **Theme colours** (Tailwind palette) | `branding/src/theme.ts` | ❌ requires rebuild |
| **Game rules / RTP / payout tables** | `apps/game-server/src/games/*` | ❌ part of certified RNG; requires redeploy + recert |
| **Legal copy (Terms, Privacy, AML, RG policy)** | `branding/src/copy.ts` | ❌ requires redeploy (ships with placeholders the operator's counsel must replace before launch) |

---

## Pre-launch checklist (operator)

- [ ] Licence number / regulator pasted into "Licence text"
- [ ] Allowed countries set (verified against licence — fail-closed when empty)
- [ ] Payment provider selected, live keys pasted, webhook URL registered with the processor
- [ ] KYC provider selected, live keys pasted, webhook URL registered
- [ ] Geo-IP provider configured
- [ ] Logo + favicon + OG card uploaded
- [ ] Helpline link and phone valid for your jurisdiction (UKGC requires GamCare; MGA requires the MGA self-exclusion register — those are separate integrations the developer must add per market)
- [ ] RNG certification certificate on file (developer hands this to you)
- [ ] AuditLog backups configured to write-once storage (developer)
- [ ] Player-funds bank account opened (operator + bank)
- [ ] Legal copy (Terms, Privacy, AML, RG) reviewed by counsel, then dropped into `branding/src/copy.ts` (developer pushes a build)
- [ ] Smoke-tested: VPN from non-permitted country → blocked; under-age signup → blocked; deposit attempt over your daily limit → blocked + audit row written; self-exclusion → login blocked; one full hand played; provable-fair commit/reveal verifies on `/history/<id>`

---

## Day-2 ops (developer)

Cron these:

| Cadence | Command | What it does |
|---|---|---|
| Daily | `pnpm reconcile` | Verifies `Wallet.cashBalanceMinor` == `SUM(Posting.amountMinor)`. Exits 1 on drift; alert on it. |
| Daily | `pnpm cleanup-tokens` | Removes expired password-reset and email-verification tokens; old used tokens after 30 days. |
| Daily | (operator-script) | Back up `AuditLog`, `JournalEntry`, `Posting` to S3 with Object Lock for regulator retention. |
| Quarterly | (manual) | Rotate `CONFIG_ENCRYPTION_KEY` (re-encrypt every `SecretConfig` row), `AUTH_SECRET`, payment + KYC webhook secrets. |

Monitor:

- `/admin` for `Pending withdrawals`, `Pending KYC`, `RG breaches (24h)`, `Self-exclusions (active)` counters.
- `/admin/rg?since=30` for the regulator-facing breach detail.
- Game-server `/healthz?deep=1` from your load balancer / synthetic monitor.
- Web `/api/health?deep=1` likewise.

When admin access is lost:
- Set `SETUP_TOKEN` in env, restart, visit `/setup?token=<value>` to re-open the wizard.

## Encryption key rotation (CONFIG_ENCRYPTION_KEY)

When you rotate the master key:
1. Set the new key in env alongside the old (e.g. `CONFIG_ENCRYPTION_KEY` = new, keep old in `CONFIG_ENCRYPTION_KEY_PREV` if you wire that fallback).
2. Run a one-shot migration: read every `SecretConfig` row decrypted with the old key, re-encrypt with the new, update.
3. Drop the old key.

The current `lib/secrets.ts` does NOT yet support a fallback key — operators wanting zero-downtime rotation should add it. Otherwise, take the maintenance window: stop traffic, rotate, restart.
