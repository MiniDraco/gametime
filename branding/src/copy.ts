/**
 * All user-visible long-form copy.
 * Strict rule: components MUST NOT hard-code English strings.
 * Always import from here so the operator can re-word everything in one place.
 *
 * Keys are namespaced by surface (marketing, lobby, game, legal, errors).
 * Add a new key here, then reference it via `copy.<namespace>.<key>`.
 */
export const copy = {
  marketing: {
    heroTitle: "Real cards. Real stakes.",
    heroSubtitle:
      "Texas Hold'em, Pot-Limit Omaha, 7-Card Stud, Blackjack, and Slots — all on one licensed cardroom.",
    ctaPrimary: "Play now",
    ctaSecondary: "How it works",
    featureBullets: [
      "Provably fair play with audited RNG",
      "Instant deposits, fast withdrawals",
      "24/7 support and responsible-play tools",
      "Bank-grade encryption and KYC",
    ],
  },

  auth: {
    loginTitle: "Welcome back",
    loginSubtitle: "Sign in to continue.",
    registerTitle: "Create your account",
    registerSubtitle: "You must be of legal age to play.",
    ageGateLabel: "I confirm I am of legal age in my jurisdiction.",
    termsAcceptLabel:
      "I accept the Terms of Service, Privacy Policy, and Responsible Play policy.",
  },

  lobby: {
    title: "Lobby",
    sectionPoker: "Poker",
    sectionTable: "Table games",
    sectionSlots: "Slots",
    walletLabel: "Balance",
    depositCta: "Deposit",
    withdrawCta: "Withdraw",
  },

  game: {
    sitOut: "Sit out",
    sitIn: "Sit in",
    leaveTable: "Leave table",
    fold: "Fold",
    check: "Check",
    call: "Call",
    bet: "Bet",
    raise: "Raise",
    allIn: "All in",
    deal: "Deal",
    hit: "Hit",
    stand: "Stand",
    double: "Double",
    split: "Split",
    spin: "Spin",
    timeBank: "Time bank",
    waitingForPlayers: "Waiting for players",
    yourTurn: "Your turn",
    handWinner: (name: string, amount: string) => `${name} wins ${amount}`,
  },

  shop: {
    title: "Buy chips",
    subtitle: "Top up your wallet to join cash games.",
    packCardCta: "Buy",
    legalNote:
      "Purchases are processed by a licensed payment provider. Chips have monetary value within this site only.",
  },

  responsibleGambling: {
    title: "Play responsibly",
    body: "Set deposit limits, take a break, or self-exclude at any time. Help is available {helplineLabel}: {helplinePhone}.",
    setLimitsCta: "Set my limits",
    coolOffCta: "Take a break",
    selfExcludeCta: "Self-exclude",
  },

  legal: {
    /** Operator MUST replace all of these with reviewed legal copy. */
    termsTitle: "Terms of Service",
    termsPlaceholder:
      "[OPERATOR: insert reviewed Terms of Service here. The provided text is a placeholder, not legal advice.]",
    privacyTitle: "Privacy Policy",
    privacyPlaceholder:
      "[OPERATOR: insert reviewed Privacy Policy here. The provided text is a placeholder, not legal advice.]",
    responsibleTitle: "Responsible Play",
    responsiblePlaceholder:
      "[OPERATOR: insert reviewed Responsible Play policy here. The provided text is a placeholder, not legal advice.]",
    amlTitle: "AML & KYC",
    amlPlaceholder:
      "[OPERATOR: insert reviewed AML/KYC notice here. The provided text is a placeholder, not legal advice.]",
  },

  errors: {
    geoBlocked:
      "Play is not available in your jurisdiction. If you believe this is incorrect, contact support.",
    underage: "You must meet the minimum legal age to play.",
    kycRequired:
      "Please complete identity verification before depositing or withdrawing.",
    rgLimitHit:
      "You've reached a deposit limit you set. Limits can be reduced immediately or increased after a cooling-off period.",
    selfExcluded:
      "Your account is currently self-excluded. Contact support for details.",
    insufficientBalance: "Not enough chips. Top up to continue.",
    serverDown: "Game server is temporarily unavailable. Please try again shortly.",
    sessionExpired: "Your session expired. Please sign in again.",
  },

  emails: {
    welcomeSubject: "Welcome to {siteName}",
    depositReceiptSubject: "Your {siteName} deposit receipt",
    withdrawalProcessingSubject: "Your withdrawal is being processed",
    selfExclusionConfirmedSubject: "Your self-exclusion is now active",
  },
} as const;

export type Copy = typeof copy;

/**
 * Tiny template helper so copy entries can include {placeholders}.
 * Keeps the dependency surface zero — no i18n library needed yet.
 */
export function fillTemplate(
  template: string,
  vars: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) =>
    k in vars ? String(vars[k]) : `{${k}}`,
  );
}
