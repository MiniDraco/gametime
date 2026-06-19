# gametime

Real-money online cardroom platform — Texas Hold'em, Pot-Limit Omaha, 7-Card Stud, Blackjack, and Slots. Built for a licensed operator to deploy under their own brand.

> **Not a turnkey casino.** Real-money operation requires a gambling licence in every jurisdiction users play from, a gaming-licensed payment processor (not Stripe), KYC/AML integration, and certified RNG. See [`COMPLIANCE.md`](./COMPLIANCE.md) for what the operator must obtain, and [`HANDOFF.md`](./HANDOFF.md) for the launch checklist.

## What's in the box

- **`branding/`** — single source of truth for the operator's identity. Site name, theme, copy, currency packs, logo assets. Edit only this directory to rebrand the entire site.
- **`apps/web/`** — Next.js 15 app for marketing, lobby, wallet, shop, history, admin.
- **`apps/game-server/`** — long-lived Node/Socket.IO server that owns authoritative game state.
- **`packages/shared/`** — TypeScript types and message contracts shared between web and game-server.
- **`prisma/`** — Postgres schema with a strict double-entry ledger, KYC state, RG limits, and an immutable audit log.

## Architecture at a glance

```
┌────────────┐     HTTPS      ┌────────────────┐
│  Browser   │ ─────────────▶ │  apps/web      │
│            │                │  (Next.js)     │
│            │ ◀─────────────│  Auth, Wallet,  │
└──────┬─────┘                │  Shop, Admin    │
       │                      └────────┬────────┘
       │ Socket.IO (JWT)                │ Postgres + Redis
       │                                ▼
       │                        ┌────────────────┐
       └──────────────────────▶│ apps/game-server│
                                │ (Socket.IO)    │
                                │ Authoritative  │
                                │ game state +   │
                                │ commit/reveal  │
                                │ RNG + ledger   │
                                └────────────────┘
```

Money never moves without a `JournalEntry` with balanced postings. Every webhook carries an idempotency key. Wallet balances are cached for fast reads but always recomputable from postings.

## Status

| Area | State |
|---|---|
| Monorepo + tooling | ✅ |
| Branding pipeline | ✅ — fully wired, all UI text/colors/logo flow from `branding/` |
| Prisma schema (ledger, KYC, RG, audit) | ✅ |
| Payment-provider interface + stub | ✅ — operator implements their licensed processor |
| KYC-provider interface + stub | ✅ — operator implements their licensed provider |
| Compliance gates (geo, age, KYC, RG) | ✅ utilities; provider-side lookups stubbed |
| Web app shell (marketing, lobby, shop, wallet, admin layout) | ✅ |
| Auth (NextAuth scaffolding) | ✅ scaffolded; Prisma user lookup pending |
| Game-server transport + RNG + ledger seam | ✅ |
| Blackjack engine + UI (Vegas Strip rules, splits, doubles, surrender) | ✅ |
| Slots engine + UI (5-reel, 9-line, certified-style paytable seam) | ✅ |
| Poker hand evaluator (5/7-card + Omaha must-use-2) | ✅ |
| Texas Hold'em engine + table room (NL, side pots, rake, turn timer) | ✅ |
| Pot-Limit Omaha (4 hole, must-use-2, pot-limit sizing) | ✅ |
| 7-Card Stud (fixed-limit, antes, bring-in, deal pattern) | ✅ |
| Game UI components (Card, Blackjack, Slots, Poker table) | ✅ |
| Web → game-server JWT mint + Socket.IO client wrapper | ✅ |
| Hand-history viewer + per-hand provable-fair detail | ✅ |
| Admin: overview, users, transactions, audit, withdrawals (with server actions) | ✅ |
| Auth: NextAuth + Prisma + bcrypt + age/geo gates + register API + server-action signin | ✅ |
| Withdrawal request flow (KYC + self-exclusion gated) | ✅ |
| RG self-management page: limits with cool-off, take-a-break, self-exclude | ✅ |
| RG enforcement at deposit + audit logging on rejection | ✅ |
| KYC start page (creates applicant, hands user the provider verification URL) | ✅ |
| Edge middleware: fail-closed geo-block + /blocked landing | ✅ |
| **`/setup` first-run wizard** (Identity → Branding → Compliance → Limits → Providers → Owner → 🔥 Bake) | ✅ |
| **`/admin/config` ongoing edits** (same six sections, available to admin any time) | ✅ |
| Admin: `/admin/tables` (PokerTable CRUD), `/admin/slots` (SlotMachine CRUD), `/admin/rg` (breaches dashboard) | ✅ |
| **Encrypted secret store** (AES-256-GCM via `CONFIG_ENCRYPTION_KEY`) for provider keys | ✅ |
| **DB-backed branding overrides**: site name, license, helpline, logo, favicon, OG card — no redeploy | ✅ |
| Legal pages (`/legal/{terms,privacy,responsible,aml}`) + `/help` FAQ | ✅ |
| Reality-check banner (UKGC-mandated) with audit-logged dismissal | ✅ |
| Payment webhook: deposit/refund/chargeback/withdrawal-paid/withdrawal-failed all wired idempotently | ✅ |
| KYC webhook: verified/rejected/pending → `User.kycStatus` | ✅ |
| Email service (interface + console transport; welcome + self-exclusion wired) | ✅ |
| Rate limiting on login / register / checkout (token-bucket + audit on rejection) | ✅ |
| Health endpoint (`/api/health?deep=1` probes DB + game-server + key presence) | ✅ |
| Dev fake-checkout (exercise the full deposit flow without a licensed processor) | ✅ |
| Logout, admin badge, and session indicator in header | ✅ |
| Player profile (display name, change password, resend verification, 2FA) | ✅ |
| Email verification token + dedicated `/verify-email` landing | ✅ |
| Forgot/reset password flow with hashed tokens (rate-limited, user-enumeration safe) | ✅ |
| Admin **TOTP 2FA** (RFC 6238 inline + recovery codes + login enforcement + inline QR SVG) | ✅ |
| Email helpers: welcome, verify, reset, deposit-receipt, withdrawal-{processing,released,held}, self-exclusion | ✅ |
| Reconciliation script (`pnpm reconcile`) verifying Wallet cache vs ledger postings | ✅ |
| Stale-token cleanup (`pnpm cleanup-tokens`) | ✅ |
| Game-server graceful SIGTERM/SIGINT shutdown + `/healthz?deep=1` JSON probe | ✅ |
| CSP + HSTS + COOP + Permissions-Policy + Referrer-Policy in `next.config.ts` | ✅ |
| Custom `not-found.tsx` and `error.tsx` boundary with audit-logged digest | ✅ |
| Centralized JSON logger (`lib/logger.ts`) | ✅ |
| Admin transaction explorer searchable by user (id/email) and hand id | ✅ |
| `robots.ts` + `sitemap.ts` for SEO | ✅ |
| Slots Monte-Carlo RTP test (gated by `VITEST_RUN_RTP=1`) | ✅ |
| Unit tests: hand evaluator, side-pots, blackjack, slots, deck, hold'em state machine, PLO sizing, **TOTP RFC 6238 vectors**, **rate-limit token bucket** | ✅ |

All five game engines are wired end-to-end (deal → action → settle → ledger), the player-facing surface (lobby, shop, wallet, history with provable-fair detail) is in, the admin back-office is functional with server-action mutations, and the **operator can rebrand and reconfigure end-to-end through the UI** — see [`HANDOFF.md`](./HANDOFF.md). Before launch the operator's developer must still:

- Implement the **licensed payment + KYC providers** behind the existing `PaymentProvider` / `KycProvider` interfaces (the keys are pasted via the wizard, but the SDK glue is per-provider work)
- Submit `apps/game-server/src/core/rng.ts` and each `src/games/*/engine.ts` module for **RNG certification** (GLI / iTech Labs / BMM)
- Replace the legal-copy placeholders in `branding/src/copy.ts` with text reviewed by counsel
- Wire a real geo-IP provider in `apps/web/src/lib/compliance.ts > getCountry` (the middleware already reads CDN headers; this is the fallback path)
- Run `pnpm test` — current suites cover the hand evaluator, side-pot algorithm, blackjack engine, slots, and deck determinism. The cert lab will want stronger Monte-Carlo RTP coverage on slots and additional adversarial poker-engine tests.

## Quickstart (dev)

```bash
# 1. Install
pnpm install

# 2. Bring up infrastructure
docker run -d --name gametime-pg \
  -e POSTGRES_USER=gametime -e POSTGRES_PASSWORD=gametime -e POSTGRES_DB=gametime \
  -p 5432:5432 postgres:16
docker run -d --name gametime-redis -p 6379:6379 redis:7

# 3. Configure
cp .env.example .env       # then edit; ALLOWED_COUNTRIES is fail-closed when blank

# 4. Database
pnpm db:push               # apply schema
pnpm db:seed               # bootstrap admin + sample tables

# 5. Run
pnpm dev                   # runs web (3000) + game-server (4000) in parallel
```

Open [http://localhost:3000](http://localhost:3000).

## Rebranding

The operator does this in the browser, not the codebase:

1. Open `/setup` on a fresh deploy. Fill in the wizard.
2. After Bake, ongoing edits live at `/admin/config` — six sections covering identity, branding assets (logo upload), compliance, RG limits, providers + API keys, and the game catalogue.

Anything stored in DB (`SiteConfig`, `SecretConfig`, `BrandingAsset`) updates within seconds. The static defaults in `branding/` are the fallback shown until the operator overrides them.

Things that still require a code change + redeploy:
- Theme palette (`branding/src/theme.ts`) — Tailwind generates utilities at build time.
- Game rules / RTP (`apps/game-server/src/games/*`) — part of the certified RNG bundle.
- Legal copy (`branding/src/copy.ts > legal.*`) — must be drafted by counsel and committed.

See [`branding/README.md`](./branding/README.md) for the static side and [`HANDOFF.md`](./HANDOFF.md) for the operator-facing flow.

## Operator handoff

See [`HANDOFF.md`](./HANDOFF.md) for the step-by-step checklist: licence, payment provider, KYC provider, geo-block config, RG limits, deployment, smoke tests.

## License

Proprietary; intended for delivery to a single licensed operator.
