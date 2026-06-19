/**
 * Console transport — logs the email to stdout. Used in dev/CI.
 * Refuses to run in production to avoid silently dropping mail.
 */
import type { EmailProvider, SendArgs } from "./provider";

export class ConsoleEmailProvider implements EmailProvider {
  readonly name = "console";
  constructor() {
    if (process.env.NODE_ENV === "production") {
      throw new Error("ConsoleEmailProvider must NOT run in production. Set EMAIL_PROVIDER to a real transport.");
    }
  }
  async send(args: SendArgs): Promise<{ providerRef: string }> {
    console.log(`\n[email:${args.tag ?? "—"}] → ${args.to}`);
    console.log(`  subject: ${args.subject}`);
    console.log(`  body:\n    ${(args.text ?? args.html).replace(/\n/g, "\n    ")}\n`);
    return { providerRef: `console_${Date.now()}` };
  }
}
