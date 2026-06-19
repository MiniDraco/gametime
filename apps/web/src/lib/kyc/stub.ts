import type { KycProvider, KycWebhookEvent } from "./provider";

export class StubKycProvider implements KycProvider {
  readonly name = "stub";

  constructor() {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "StubKycProvider must NOT run in production. Set KYC_PROVIDER to a real provider (sumsub, jumio, onfido, veriff).",
      );
    }
  }

  async createApplicant(args: { userId: string }): Promise<{ providerRef: string }> {
    return { providerRef: `stub_kyc_${args.userId}` };
  }

  async getVerificationUrl(args: { providerRef: string; returnUrl: string }) {
    return { url: `/dev/fake-kyc?ref=${encodeURIComponent(args.providerRef)}&return=${encodeURIComponent(args.returnUrl)}` };
  }

  async verifyWebhook(_args: { rawBody: string; signature: string }): Promise<KycWebhookEvent> {
    throw new Error("Stub KYC provider does not handle real webhooks.");
  }
}
