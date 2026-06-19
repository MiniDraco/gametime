/**
 * Transactional-email provider interface. Used for welcome, deposit receipt,
 * withdrawal-processing, and self-exclusion confirmation messages.
 *
 * Operator implements one of: postmark, sendgrid, resend, ses. The dev
 * default is `console` which logs to stdout — useful while iterating without
 * a real provider.
 */
export interface SendArgs {
  to: string;
  subject: string;
  html: string;
  text?: string;
  /** Tracking tag (e.g. "deposit-receipt") for provider analytics. */
  tag?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(args: SendArgs): Promise<{ providerRef: string }>;
}
