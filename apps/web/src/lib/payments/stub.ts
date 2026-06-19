/**
 * Default stub provider — used in dev/CI only. Refuses to run if NODE_ENV=production.
 * Lets the rest of the system be exercised end-to-end without a real processor.
 */
import type { PaymentProvider, ParsedWebhookEvent, CheckoutSession } from "./provider";

export class StubPaymentProvider implements PaymentProvider {
  readonly name = "stub";

  constructor() {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "StubPaymentProvider must NOT run in production. Set PAYMENT_PROVIDER to a licensed processor.",
      );
    }
  }

  async createCheckoutSession(args: {
    userId: string;
    packId: string;
    amountMinor: bigint;
    currency: string;
    successUrl: string;
    cancelUrl: string;
  }): Promise<CheckoutSession> {
    const providerRef = `stub_${Date.now()}_${args.userId}_${args.packId}`;
    // In dev, redirect straight to a fake "success" route that simulates a webhook.
    return {
      redirectUrl: `/dev/fake-checkout?providerRef=${encodeURIComponent(providerRef)}&amount=${args.amountMinor.toString()}&pack=${args.packId}`,
      providerRef,
    };
  }

  async initiatePayout(_args: {
    userId: string;
    amountMinor: bigint;
    currency: string;
  }): Promise<{ providerRef: string }> {
    return { providerRef: `stub_payout_${Date.now()}` };
  }

  async verifyWebhook(_args: {
    rawBody: string;
    signature: string;
  }): Promise<ParsedWebhookEvent> {
    throw new Error(
      "Stub provider does not verify real webhooks. Replace with a licensed processor.",
    );
  }
}
