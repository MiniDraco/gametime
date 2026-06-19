/**
 * KYC provider interface. Required for any real-money operation.
 *
 * Trigger points (enforced by the deposit/withdrawal API routes):
 *   - First deposit                → soft check
 *   - First withdrawal              → full check
 *   - Cumulative deposits over a jurisdiction-specific threshold → enhanced
 *   - Suspicious-activity flag      → manual review
 */

export type KycLevel = "soft" | "full" | "enhanced";

export type KycWebhookEvent =
  | {
      kind: "kyc.verified";
      providerRef: string;
      level: KycLevel;
    }
  | {
      kind: "kyc.rejected";
      providerRef: string;
      reason: string;
    }
  | {
      kind: "kyc.pending_documents";
      providerRef: string;
    };

export interface KycProvider {
  readonly name: string;

  /** Create an applicant in the provider; return their reference. */
  createApplicant(args: {
    userId: string;
    email: string;
    countryCode: string | null;
    dateOfBirth: Date | null;
  }): Promise<{ providerRef: string }>;

  /** Hosted document-upload URL for the user. */
  getVerificationUrl(args: {
    providerRef: string;
    level: KycLevel;
    returnUrl: string;
  }): Promise<{ url: string }>;

  /** Verify webhook signature + parse. Throws on invalid sig. */
  verifyWebhook(args: { rawBody: string; signature: string }): Promise<KycWebhookEvent>;
}
