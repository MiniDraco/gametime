# CLAUDE.md

Notes for future Claude / contributor sessions on this codebase. Read before editing.

## What this is

Real-money online cardroom platform. Five games (Texas Hold'em, Pot-Limit Omaha, 7-Card Stud, Blackjack, Slots) with full operator self-service for branding, providers, RG limits, KYC, and game catalogue. Built to be handed to a non-technical operator who runs `/setup` once and then never touches code.

See `README.md` for status and `HANDOFF.md` for the operator-facing flow.

## Repo shape

```
gametime/
├── branding/             # Static defaults (theme, copy, logos, currency packs).
├── apps/
│   ├── web/              # Next.js 15. Auth, lobby, wallet, admin, setup wizard.
│   └── game-server/      # Long-lived Node + Socket.IO. Authoritative game state.
├── packages/shared/      # Types + zod message schemas used by both apps.
├── prisma/               # Schema + seed.
└── scripts/              # Operational scripts (reconcile, etc.).
```

Workspaces are pnpm; root scripts run via `pnpm -r`.

## Money rules — non-negotiable

- **All amounts are BIGINT minor units.** Never use `number` or `float` for money. The display layer (`branding/currency.ts > formatMoney`) handles conversion.
- **Every value movement is a balanced JournalEntry** with two or more Postings whose `amountMinor` sum to zero per currency. The pure helper `apps/game-server/src/games/poker/sidepots.ts` and the ledger module enforce this; tests exist for both.
- **Wallet.cashBalanceMinor is a cache.** Authoritative balance is `SUM(Posting.amountMinor)` for the user's `USER_CASH` account. `scripts/reconcile.ts` verifies the cache against the ledger; run `pnpm reconcile` daily in production.
- **Webhooks are idempotent.** Always pass `idempotencyKey` (provider tx ref + event kind). The unique index on `JournalEntry.idempotencyKey` collapses retries to no-ops.

## Compliance assumptions

- **Stripe is not allowed.** Real-money gambling is on Stripe's restricted list. The operator selects a gaming-licensed processor at `/admin/config > Providers`.
- **Geo-block is fail-closed.** Empty `cfg.allowedCountries` blocks everyone. Middleware reads CDN headers (`x-vercel-ip-country`, `cf-ipcountry`, `fly-client-country`).
- **RG limits**: decreases immediate, increases queued behind `cooloffIncreaseDelayHours`. Self-exclusion is min 6 months in most jurisdictions; UI enforces.
- **KYC**: SOFT before first deposit, FULL before first withdrawal. The `withdrawal-actions.ts > requestWithdrawal` action enforces.
- **RNG**: cryptographic, with HMAC commit/reveal per hand. Audited via `audit-exports/rng.log`. Real launch requires GLI / iTech Labs / BMM cert — operator's job, not a code change.

## Editing the runtime config

Three storage tables overlay the static branding:

- `SiteConfig` — JSON-encoded, plain. siteName, licence text, allowed countries, RG defaults, etc.
- `SecretConfig` — AES-256-GCM with `CONFIG_ENCRYPTION_KEY`. Provider API keys.
- `BrandingAsset` — uploaded logos / favicon / OG card. `/api/branding-asset/[...path]` prefers DB rows over the file system.

Helper: `lib/config.ts > getConfig()` returns the merged object. Server components use this directly. Cache TTL is 5 seconds; `setConfigKey` invalidates.

When you add a new operator-tunable setting:
1. Add the key to `RuntimeConfig` in `lib/config.ts`, with a sensible default in `STATIC_DEFAULTS`.
2. Add a form field to `/admin/config` and (if first-run-relevant) `/setup`.
3. Add a server action in `lib/config-actions.ts`.
4. Use `getConfig()` from server components / API routes that need it.

## Adding a game

1. Add a row to `branding/src/games.ts` with id/kind/label/blurb. Lobby + home pick it up automatically.
2. Implement engine + handler under `apps/game-server/src/games/<id>/`.
3. Wire socket message types in `packages/shared/src/messages.ts` (zod-validated on both sides).
4. Add a client component under `apps/web/src/components/games/`.
5. Render it from `app/(lobby)/play/[game]/page.tsx`.

Engines shouldn't talk to Prisma directly for ledger ops — call `core/ledger-client.ts` helpers so audit + idempotency stay consistent.

## Adding a payment / KYC / email provider

Each is a registry pattern: implement the interface in a single file under `lib/<kind>/<id>.ts`, register in `lib/<kind>/index.ts`, then the operator selects it in `/admin/config`. API keys come from `lib/secrets.ts > getSecret()`.

Stub providers exist for dev. They throw in production to fail loudly.

## Conventions

- **Prefer editing existing files**. The repo is mostly final-shape; new files should be a real addition, not a parallel implementation.
- **Server components first**. Use `"use client"` only for interactivity (Socket.IO, forms with state, modals). Server actions are the default mutation path.
- **No money in URLs**, no money via JSON `number`. Always `bigint` → string when crossing the wire.
- **No PII in logs**. The audit log captures actor / subject IDs, not contents.
- **Fail-closed**: if compliance state is missing or unknown, deny.
- **Always idempotent on webhook**. Use `payment:${providerRef}:${kind}` keys.
- **Display copy lives in `branding/src/copy.ts`**. Components import from there. Don't hard-code English strings.

## Testing

- `pnpm test` runs the vitest suites: hand evaluator, side-pot algorithm, blackjack engine, slots smoke, deck determinism, hold'em state machine.
- `VITEST_RUN_RTP=1 pnpm test` additionally runs the slots Monte-Carlo (skipped by default; ~30 s).
- Reality-check audit, KYC-verified emails, and reconciliation each have a clean dev path; for end-to-end use the dev fake-checkout and watch the console transport.

## Common gotchas

- **Postgres NULL ≠ NULL in unique indexes**. System ledger accounts use deterministic IDs (`sys-HOUSE`, etc.) instead of relying on a unique on `(type, ownerUserId)` with null owner.
- **Server-component / client-component boundary**: functions can't be props. Pre-format strings server-side (see `RealityCheck` for the pattern).
- **NextAuth v5 `authorize` is sync-friendly**: don't await long-running operations there. We do hit the DB once for password + 2FA verify; that's fine. Anything heavier should happen elsewhere.
- **JWT lifetime in `/api/game-token` is 60 s**. Browser reconnects refresh it. If you need longer-lived tokens, change `claims.exp` AND update the matching check in `apps/game-server/src/core/auth.ts`.
- **Setup is locked once `setup_complete: true` is in `SiteConfig`**. Use `SETUP_TOKEN` env var to re-open via `/setup?token=…`.

## Things deliberately NOT in this scaffold

- Player chat / table emotes (out of scope for v1).
- Tournament scheduling.
- Multi-currency wallets (would require currency-conversion ledger flows).
- Player notifications inbox.
- A11y audit (basic landmarks present; full WCAG sweep is a launch task).
- A Redis-backed rate limiter (in-process only — fine for single instance).
- 1-billion-spin RTP cert (dev Monte-Carlo is just a sanity check).

If you're tempted to add any of these, confirm with the operator first that it's actually wanted before spending the scope.
