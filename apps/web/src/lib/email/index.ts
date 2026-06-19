/**
 * Email service. Picks transport from config.providers.email (or env
 * EMAIL_PROVIDER), reads the API key from the encrypted secret store, and
 * exposes a single `sendEmail()` plus typed convenience helpers per common
 * transactional message.
 */
import type { EmailProvider, SendArgs } from "./provider";
import { ConsoleEmailProvider } from "./console";
import { brand, fillTemplate } from "@gametime/branding";
import { getConfig } from "../config";
import { getSecret } from "../secrets";

let cache: { id: string; instance: EmailProvider } | null = null;

export async function getEmailProvider(): Promise<EmailProvider> {
  const cfg = await getConfig();
  // Email is optional in the runtime config; default to env or "console".
  const id = process.env.EMAIL_PROVIDER ?? "console";
  if (cache?.id === id) return cache.instance;
  const apiKey = (await getSecret("EMAIL_PROVIDER_API_KEY")) ?? "";
  void apiKey; // each implementation pulls what it needs; keeps unused-var lint quiet here
  void cfg;

  let instance: EmailProvider;
  switch (id) {
    case "console":
      instance = new ConsoleEmailProvider();
      break;
    case "postmark":
    case "sendgrid":
    case "resend":
    case "ses":
      throw new Error(
        `EMAIL_PROVIDER="${id}" selected but no implementation is registered. ` +
        `Implement EmailProvider in apps/web/src/lib/email/${id}.ts and register here.`,
      );
    default:
      throw new Error(`Unknown EMAIL_PROVIDER: ${id}`);
  }
  cache = { id, instance };
  return instance;
}

export async function sendEmail(args: SendArgs): Promise<void> {
  const provider = await getEmailProvider();
  await provider.send(args);
}

// ---------- typed helpers ---------------------------------------------------

function appUrl(): string {
  return process.env.APP_URL ?? "http://localhost:3000";
}

export async function sendWelcomeEmail(to: string): Promise<void> {
  const cfg = await getConfig();
  await sendEmail({
    to,
    subject: fillTemplate(brand.copy.emails.welcomeSubject, { siteName: cfg.siteName }),
    html: `<p>Welcome to <strong>${escapeHtml(cfg.siteName)}</strong>.</p>` +
          `<p>Visit your wallet at <a href="${appUrl()}/wallet">${appUrl()}/wallet</a> to get started.</p>` +
          `<p style="color:#888;font-size:12px">${escapeHtml(cfg.licenseFooter)}</p>`,
    text: `Welcome to ${cfg.siteName}. Get started at ${appUrl()}/wallet`,
    tag: "welcome",
  });
}

export async function sendVerificationEmail(args: { to: string; rawToken: string }): Promise<void> {
  const cfg = await getConfig();
  const link = `${appUrl()}/verify-email?t=${encodeURIComponent(args.rawToken)}`;
  await sendEmail({
    to: args.to,
    subject: `Verify your email — ${cfg.siteName}`,
    html: `<p>Click to confirm your email address:</p><p><a href="${link}">${link}</a></p><p>Link expires in 24 hours.</p>`,
    text: `Confirm your email: ${link}`,
    tag: "verify-email",
  });
}

export async function sendPasswordResetEmail(args: { to: string; rawToken: string }): Promise<void> {
  const cfg = await getConfig();
  const link = `${appUrl()}/reset?t=${encodeURIComponent(args.rawToken)}`;
  await sendEmail({
    to: args.to,
    subject: `Reset your ${cfg.siteName} password`,
    html: `<p>Click to choose a new password:</p><p><a href="${link}">${link}</a></p><p>Link expires in 30 minutes. If you didn't ask, ignore this email.</p>`,
    text: `Reset password: ${link}`,
    tag: "password-reset",
  });
}

export async function sendDepositReceipt(args: { to: string; amountFormatted: string }): Promise<void> {
  const cfg = await getConfig();
  await sendEmail({
    to: args.to,
    subject: fillTemplate(brand.copy.emails.depositReceiptSubject, { siteName: cfg.siteName }),
    html: `<p>Your deposit of <strong>${escapeHtml(args.amountFormatted)}</strong> has been credited.</p>` +
          `<p><a href="${appUrl()}/wallet">View wallet →</a></p>`,
    text: `Your deposit of ${args.amountFormatted} has been credited.`,
    tag: "deposit-receipt",
  });
}

export async function sendWithdrawalProcessingEmail(args: { to: string; amountFormatted: string }): Promise<void> {
  const cfg = await getConfig();
  await sendEmail({
    to: args.to,
    subject: fillTemplate(brand.copy.emails.withdrawalProcessingSubject, { siteName: cfg.siteName }),
    html: `<p>Your withdrawal of <strong>${escapeHtml(args.amountFormatted)}</strong> is being processed.</p>` +
          `<p>You'll get another email when funds arrive at your bank.</p>`,
    text: `Your withdrawal of ${args.amountFormatted} is being processed.`,
    tag: "withdrawal-processing",
  });
}

export async function sendWithdrawalReleasedEmail(args: { to: string; amountFormatted: string }): Promise<void> {
  const cfg = await getConfig();
  await sendEmail({
    to: args.to,
    subject: `Withdrawal released — ${cfg.siteName}`,
    html: `<p>Your withdrawal of <strong>${escapeHtml(args.amountFormatted)}</strong> has been approved and dispatched.</p>` +
          `<p>Funds typically arrive within 1–3 business days, depending on your bank.</p>`,
    text: `Withdrawal of ${args.amountFormatted} approved and dispatched.`,
    tag: "withdrawal-released",
  });
}

export async function sendWithdrawalHeldEmail(args: { to: string; amountFormatted: string; reason: string }): Promise<void> {
  const cfg = await getConfig();
  await sendEmail({
    to: args.to,
    subject: `Withdrawal held for review — ${cfg.siteName}`,
    html: `<p>Your withdrawal of <strong>${escapeHtml(args.amountFormatted)}</strong> is on hold pending review.</p>` +
          `<p>Reason: ${escapeHtml(args.reason)}</p>` +
          `<p>Our team will be in touch. Questions: <a href="mailto:${escapeHtml(cfg.supportEmail)}">${escapeHtml(cfg.supportEmail)}</a>.</p>`,
    text: `Withdrawal of ${args.amountFormatted} held for review. Reason: ${args.reason}`,
    tag: "withdrawal-held",
  });
}

export async function sendSelfExclusionConfirmedEmail(args: { to: string; until: string }): Promise<void> {
  const cfg = await getConfig();
  await sendEmail({
    to: args.to,
    subject: fillTemplate(brand.copy.emails.selfExclusionConfirmedSubject, { siteName: cfg.siteName }),
    html: `<p>Your self-exclusion is now active until <strong>${escapeHtml(args.until)}</strong>.</p>` +
          `<p>Login, deposits, and play are blocked for the duration. Reach out to support to reinstate after the period.</p>` +
          `<p style="color:#888;font-size:12px">Help: <a href="${escapeHtml(cfg.rg.helplineUrl)}">${escapeHtml(cfg.rg.helplineLabel)}</a> — ${escapeHtml(cfg.rg.helplinePhone)}</p>`,
    text: `Self-exclusion is active until ${args.until}.`,
    tag: "self-exclusion-confirmed",
  });
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]!));
}
