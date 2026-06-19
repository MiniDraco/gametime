/**
 * Currency display + chip-pack catalogue.
 *
 * Internally, all balances and bets are stored in **minor units** as
 * BIGINT in the database (e.g. 100 = $1.00 USD). This avoids floating
 * point. The branding layer only controls how those units are SHOWN.
 */
export const currency = {
  /** ISO-4217 code stored on every transaction row. */
  code: "USD",

  /** Symbol shown to users. */
  symbol: "$",

  /** Minor units per major unit (cents per dollar). */
  minorPerMajor: 100,

  /** Locale used for Intl.NumberFormat. */
  locale: "en-US",

  /**
   * The on-site "chip" — purely cosmetic. The DB still stores minor units.
   * Set displayAsChips=true to render "Ch 1,250" instead of "$12.50".
   */
  chip: {
    displayAsChips: false,
    name: "Chip",
    namePlural: "Chips",
    abbreviation: "Ch",
    /** How many minor units one chip represents (must be integer). */
    minorPerChip: 1,
  },

  /**
   * Storefront packs. Operator edits this list; the shop page is generated
   * from it. `priceMinor` is the **fiat** price the licensed payment
   * processor charges. `creditMinor` is what gets credited to the wallet
   * (you can include bonus credit here).
   */
  packs: [
    {
      id: "starter",
      label: "Starter Pack",
      priceMinor: 500,        // $5.00
      creditMinor: 500,       // $5.00
      bonusLabel: null,
      featured: false,
    },
    {
      id: "regular",
      label: "Regular Pack",
      priceMinor: 2000,       // $20.00
      creditMinor: 2200,      // +10% bonus
      bonusLabel: "+10%",
      featured: true,
    },
    {
      id: "stack",
      label: "Stack",
      priceMinor: 5000,       // $50.00
      creditMinor: 5750,      // +15% bonus
      bonusLabel: "+15%",
      featured: false,
    },
    {
      id: "big-stack",
      label: "Big Stack",
      priceMinor: 10000,      // $100.00
      creditMinor: 12000,     // +20% bonus
      bonusLabel: "+20%",
      featured: false,
    },
    {
      id: "high-roller",
      label: "High Roller",
      priceMinor: 50000,      // $500.00
      creditMinor: 65000,     // +30% bonus
      bonusLabel: "+30%",
      featured: false,
    },
  ],
} as const;

export type Currency = typeof currency;
export type CurrencyPack = (typeof currency.packs)[number];

/**
 * Format a minor-unit integer for display. Honours `chip.displayAsChips`.
 */
export function formatMoney(minor: bigint | number): string {
  const n = typeof minor === "bigint" ? Number(minor) : minor;
  if (currency.chip.displayAsChips) {
    const chips = Math.floor(n / currency.chip.minorPerChip);
    return `${currency.chip.abbreviation} ${chips.toLocaleString(currency.locale)}`;
  }
  const formatter = new Intl.NumberFormat(currency.locale, {
    style: "currency",
    currency: currency.code,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return formatter.format(n / currency.minorPerMajor);
}

/** Parse a user-typed amount (e.g. "12.50") into minor units. Throws on bad input. */
export function parseMoney(input: string): bigint {
  const cleaned = input.trim().replace(/[^\d.\-]/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`Invalid money string: "${input}"`);
  }
  const [whole, frac = ""] = cleaned.split(".");
  const padded = (frac + "00").slice(0, 2);
  const sign = whole!.startsWith("-") ? -1n : 1n;
  const wholeAbs = whole!.replace("-", "");
  return sign * (BigInt(wholeAbs) * BigInt(currency.minorPerMajor) + BigInt(padded));
}
