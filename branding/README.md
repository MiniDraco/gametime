# Branding

This directory is the **single source of truth** for everything operator-customizable on the site. Edit files here only — no other code change is needed to rebrand the entire product.

## What lives here

| File | What to edit | Reflected in |
|---|---|---|
| `src/config.ts` | Site name, domain, support email, legal name, license footer, social links | Headers, footers, emails, page titles, SEO |
| `src/theme.ts` | Colors, fonts, radii, shadows, motion timings | Tailwind utilities + injected CSS variables |
| `src/copy.ts` | Every user-visible string (marketing, lobby, game UI, errors, emails) | All UI text |
| `src/currency.ts` | Currency code/symbol, "chip" display mode, storefront packs | Wallet, shop, history |
| `src/games.ts` | Which games appear in the lobby, labels, blurbs | Lobby cards, routing |
| `assets/` | `logo.svg`, `logo-mark.svg`, `favicon.svg`, `og-default.svg` | Header, OG cards, favicon |

## How it gets consumed

Every app imports from a single namespace:

```ts
import { brand } from "@gametime/branding";

brand.config.siteName               // "Gametime"
brand.theme.colors.brand[500]       // "#f97316"
brand.copy.lobby.title              // "Lobby"
brand.formatMoney(1234n)            // "$12.34"
brand.asset("logo.svg")             // "/branding/assets/logo.svg"
```

The Tailwind config in `apps/web/tailwind.config.ts` reads `theme.ts` directly so brand colors are usable as `bg-brand-500`, `text-felt`, etc.

The web app's root layout calls `themeToCssVars(theme)` and writes them onto `:root`, so any non-Tailwind code can use `var(--color-brand-500)`.

## Replacing the logo

Drop your `logo.svg` and `logo-mark.svg` into `assets/` (overwrite the placeholders). Use SVG when possible. If you must use raster, save as `logo.png` and update the file extension in any consumers — components read the filename via `brand.asset(...)`, so this is a one-line change in `config.ts` if you change the name.

Recommended sizes if using raster:
- `logo`: 480 × 112 px (header), transparent background
- `logo-mark`: 256 × 256 px (favicon source, app icon)
- `og-default`: 1200 × 630 px (Open Graph share card)

## Multi-tenant / per-operator branding

For SaaS / white-label use, set `BRANDING_OVERRIDE_DIR` in `.env` to a path that mirrors this directory's structure. The web app prefers files there when present and falls back to `branding/` here. (See `apps/web/src/lib/branding-loader.ts`.)

## Things deliberately NOT in this directory

- **Legal copy** (Terms, Privacy, AML/KYC, Responsible Play). The placeholders in `copy.ts` MUST be replaced with text reviewed by the operator's legal counsel before launch — they are not legal advice.
- **License number / regulator name**. Set in `config.ts > licenseFooter`. Required by every regulator.
- **Currency / payment provider keys**. Those live in `.env`, not here.
- **Game rules / RTP / payout tables**. Those live in `apps/game-server/src/games/*` and are part of the certified game logic; rebranding does not change them.
