/**
 * Payment provider interface.
 *
 * IMPORTANT: Stripe is NOT permitted for real-money gambling.
 * The operator must pick a gaming-licensed processor (Worldpay Gaming,
 * PaymentIQ, Nuvei, Trustly, etc.) and implement this interface.
 *
 * Each implementation MUST be idempotent on `processWebhookEvent`:
 * the same provider transaction reference must never credit a wallet twice.
 * Use the provider reference as the JournalEntry.idempotencyKey.
 */

export type CheckoutSession = {
  /** Where to redirect the user — usually a hosted payment page. */
  redirectUrl: string;
  /** Provider's reference for this checkout attempt. */
  providerRef: string;
};

export type ParsedWebhookEvent =
  | {
      kind: "deposit.captured";
      providerRef: string;
      userId: string;
      amountMinor: bigint;
      currency: string;
      packId?: string;
    }
  | {
      kind: "deposit.failed";
      providerRef: string;
      userId: string;
      failureCode: string;
      failureMessage: string;
    }
  | {
      kind: "deposit.refunded";
      providerRef: string;
      userId: string;
      amountMinor: bigint;
    }
  | {
      kind: "deposit.chargeback";
      providerRef: string;
      userId: string;
      amountMinor: bigint;
    }
  | {
      kind: "withdrawal.paid";
      providerRef: string;
      userId: string;
      amountMinor: bigint;
    }
  | {
      kind: "withdrawal.failed";
      providerRef: string;
      userId: string;
      failureCode: string;
      failureMessage: string;
    };

export interface PaymentProvider {
  /** Display name surfaced in admin UI. */
  readonly name: string;

  /**
   * Create a checkout session for a logged-in user buying a chip pack.
   * Returns a redirect URL the user is sent to. The provider eventually
   * fires a webhook which is handled by `processWebhookEvent`.
   */
  createCheckoutSession(args: {
    userId: string;
    packId: string;
    amountMinor: bigint;
    currency: string;
    successUrl: string;
    cancelUrl: string;
  }): Promise<CheckoutSession>;

  /**
   * Initiate a payout to the user's verified payment instrument.
   * Returns the provider's reference; the actual completion arrives via webhook.
   */
  initiatePayout(args: {
    userId: string;
    amountMinor: bigint;
    currency: string;
  }): Promise<{ providerRef: string }>;

  /** Verify webhook signature and parse the raw body. Throws on invalid sig. */
  verifyWebhook(args: {
    rawBody: string;
    signature: string;
  }): Promise<ParsedWebhookEvent>;
}
