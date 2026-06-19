/**
 * Operator-editable site identity.
 * Edit ONLY this file (and copy.ts / theme.ts / currency.ts / games.ts)
 * to rebrand the entire site. Nothing else needs to change.
 */
export const config = {
  /** Public-facing site name (header, emails, page titles). */
  siteName: "Gametime",

  /** Short tagline shown on marketing pages. */
  tagline: "Real cards. Real stakes. Played online.",

  /** One-sentence description for SEO meta and OG cards. */
  description:
    "Texas Hold'em, Pot-Limit Omaha, 7-Card Stud, Blackjack, and Slots. Licensed real-money play.",

  /** Public domain (no protocol). Used in emails and OG tags. */
  domain: "gametime.example",

  /** Operator legal entity — appears in footer and T&Cs. */
  legalName: "Operator Holdings Ltd.",

  /**
   * Licensing line shown in the footer. Operator MUST set this to their
   * real licence text — required by every regulator. Example:
   *   "Licensed and regulated by the Malta Gaming Authority — MGA/B2C/123/2024."
   */
  licenseFooter: "[OPERATOR: insert licence number and regulator name here]",

  /** Support contact, used in error pages, emails, and footer. */
  support: {
    email: "support@gametime.example",
    hours: "24/7",
    helpUrl: "/help",
  },

  /** Responsible-gambling helpline / link — REQUIRED in most jurisdictions. */
  responsibleGambling: {
    helplineLabel: "GamCare",
    helplineUrl: "https://www.gamcare.org.uk",
    helplinePhone: "0808 8020 133",
    minAge: 18,
  },

  /** Social links. Empty strings hide the icon. */
  social: {
    twitter: "",
    instagram: "",
    discord: "",
    facebook: "",
  },

  /** Default OG/Twitter share image, relative to /branding/assets. */
  defaultShareImage: "og-default.svg",

  /**
   * Optional referral / promo identifiers — surfaced in admin and
   * analytics, not user-facing.
   */
  internal: {
    operatorId: "OP-000",
    deploymentRegion: "eu-west-1",
  },
} as const;

export type SiteConfig = typeof config;
