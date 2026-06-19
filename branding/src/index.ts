/**
 * Single import surface for the entire app.
 *   import { brand } from "@gametime/branding";
 *   brand.config.siteName
 *   brand.theme.colors.brand[500]
 *   brand.copy.lobby.title
 *   brand.formatMoney(12345n)
 */
export { config } from "./config.js";
export type { SiteConfig } from "./config.js";

export { theme, themeToCssVars } from "./theme.js";
export type { Theme } from "./theme.js";

export { copy, fillTemplate } from "./copy.js";
export type { Copy } from "./copy.js";

export { currency, formatMoney, parseMoney } from "./currency.js";
export type { Currency, CurrencyPack } from "./currency.js";

export { games, gameById, enabledGames } from "./games.js";
export type { GameId, GameKind, GameMeta } from "./games.js";

import { config } from "./config.js";
import { theme, themeToCssVars } from "./theme.js";
import { copy, fillTemplate } from "./copy.js";
import { currency, formatMoney, parseMoney } from "./currency.js";
import { games, gameById, enabledGames } from "./games.js";

/** Convenience namespace — `brand.config.siteName`, etc. */
export const brand = {
  config,
  theme,
  copy,
  currency,
  games,
  gameById,
  enabledGames,
  themeToCssVars,
  formatMoney,
  parseMoney,
  fillTemplate,
} as const;

/**
 * Resolve an asset path. The web app aliases `/branding/assets/*` to this
 * directory, so callers can do:
 *   <img src={brand.asset("logo.svg")} />
 */
export function asset(filename: string): string {
  return `/branding/assets/${filename.replace(/^\/+/, "")}`;
}
