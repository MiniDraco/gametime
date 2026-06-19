# Compliance — what the operator must obtain before launch

**This document is a developer-prepared checklist, not legal advice.** The operator is responsible for retaining qualified counsel in every jurisdiction where users will play and for verifying that this software meets the regulator's certification requirements there. Items below are the minimum technical seams the codebase exposes; the operator fills them in with licensed providers and reviewed legal text.

## 1. Gambling licence

Real-money play is illegal without a licence. Common options:

| Regulator | Use case | Notes |
|---|---|---|
| Malta Gaming Authority (MGA) | EU/EEA | "B2C Gaming Service" licence; rigorous tech audit |
| UK Gambling Commission (UKGC) | UK only | Strictest in the world; full RG/AML suite required |
| Curaçao eGaming | Many jurisdictions | Lower bar; payment processors are picky |
| Gibraltar / Isle of Man / Kahnawake | Various | |
| US — state-by-state (NJ, PA, MI, WV, CT, NV) | US | Each state has its own regulator; multi-state compacts for poker |

The licence must be displayed in the footer (`branding/src/config.ts > licenseFooter`).

## 2. Payment processor (NOT Stripe)

Stripe's Restricted Businesses list explicitly prohibits gambling. Use a gaming-licensed processor:

- Worldpay Gaming
- PaymentIQ
- Nuvei (formerly SafeCharge)
- Trustly (Pay-N-Play in EU)
- Skrill / NETELLER (Paysafe)
- Apco / Praxis / Paymentology

The codebase exposes a provider interface at `apps/web/src/lib/payments/provider.ts`. Implement that interface for whichever processor is chosen and set `PAYMENT_PROVIDER` in `.env`.

**Webhooks**: every deposit/withdrawal credit/debit MUST be applied via the ledger with an idempotency key set to the processor's unique transaction reference. The schema enforces this with `JournalEntry.idempotencyKey @unique`.

## 3. KYC / AML

Required by every regulator. The codebase exposes a KYC provider interface at `apps/web/src/lib/kyc/provider.ts`. Choose one of:

- Sumsub
- Jumio
- Onfido
- Veriff
- IDNow

Trigger points enforced by middleware:

1. **Before first deposit** — soft check (basic ID).
2. **Before first withdrawal** — full check (ID + address + sometimes selfie).
3. **At cumulative-deposit thresholds** (jurisdiction-specific) — enhanced due diligence.
4. **On suspicious activity flags** — manual review.

`User.kycStatus` and `kycCheckedAt` track state. AML "suspicious activity" reports are the operator's procedural responsibility.

## 4. Geo-blocking

`apps/web/src/lib/compliance.ts` exposes a `geoBlock(ip)` function backed by a configurable provider (MaxMind, ipinfo, ipapi). The list of permitted countries is `ALLOWED_COUNTRIES` in `.env` (comma-separated ISO codes). If empty, ALL traffic is blocked — fail-closed by design.

VPN detection is recommended. Most providers offer it as an add-on flag.

## 5. Age verification

`User.dateOfBirth` is collected at signup and validated against `branding/src/config.ts > responsibleGambling.minAge` (defaults to 18; UK requires 18, some US states 21). The age claim is re-verified during KYC against ID documents.

## 6. Responsible gambling (RG)

The codebase enforces:

- **Deposit limits** — daily / weekly / monthly. Increases require a 24-hour cooling-off (`RG_COOLOFF_INCREASE_DELAY_HOURS`); decreases are immediate.
- **Loss limits** and **wager limits** — same scopes, same rules.
- **Session-time reminders** — pop-up at the user's chosen interval.
- **Cool-off** — voluntary 24h–6w break. Login blocked.
- **Self-exclusion** — minimum 6 months in most jurisdictions, indefinite available.
- **Reality checks** — periodic in-session summary of net win/loss and time elapsed.

UKGC additionally requires participation in **GAMSTOP**; MGA requires the **MGA self-exclusion register**. These are external integrations — the codebase exposes a `ExternalSelfExclusionProvider` interface (TBD; not yet stubbed).

The footer ALWAYS shows the helpline link from `branding/src/config.ts > responsibleGambling`.

## 7. RNG certification

The game server uses a CSPRNG (`crypto.randomBytes`) with HMAC-based pre-commit/reveal so each hand's seed is verifiable post-hoc. **However**, certification by GLI (Gaming Laboratories International), iTech Labs, or BMM Testlabs is REQUIRED before launch in any regulated jurisdiction. The `src/core/rng.ts` module is structured to drop in a certified RNG library if the operator's regulator mandates one.

## 8. Audit log retention

Every admin action and every sensitive event is recorded in `AuditLog`. UKGC requires retention for **3 years** minimum; MGA requires **5 years**. The schema is append-only in practice (no `updatedAt`); operator must back this table up to write-once storage on a daily cadence.

## 9. Player funds segregation

UKGC requires player funds to be held separate from operator funds. The ledger achieves this logically (every player's `USER_CASH` account is distinct from `HOUSE`). The operator must mirror this **physically** at the bank — typically a dedicated trust account at a recognised bank.

## 10. Tax

Many jurisdictions require automatic withholding on winnings above a threshold (e.g. US W-2G at $1,200 for slots). The schema includes a `TAX` ledger account and a `TAX_WITHHOLD` journal kind, but the actual rules and thresholds must be configured per jurisdiction by the operator's tax counsel.

## 11. Pre-launch checklist (operator)

- [ ] Licence issued, number set in `branding/src/config.ts > licenseFooter`
- [ ] Payment provider live keys, webhook secret rotated
- [ ] KYC provider connected, document-rejection flow tested
- [ ] Geo-block tested with VPN from non-permitted country
- [ ] Age-gate tested
- [ ] RG limit flow tested (set, lower, raise + cooling-off)
- [ ] Self-exclusion tested end-to-end (login blocked, deposits blocked, account closed in DB)
- [ ] RNG certification certificate on file
- [ ] AuditLog backups configured to write-once storage
- [ ] Player-funds bank account opened and reconciliation job scheduled
- [ ] Legal copy reviewed and pasted into `branding/src/copy.ts > legal.*`
- [ ] Privacy DPIA and DPO appointed (GDPR, where applicable)
- [ ] Incident-response plan written
