/**
 * Payment-provider registry. Provider id and API keys are read from runtime
 * config (`SiteConfig.providers.payment` + `SecretConfig.PAYMENT_PROVIDER_*`)
 * with env fallback so dev / fresh installs work.
 *
 * Each licensed provider is a separate file the operator drops in; this
 * registry just maps id → constructor. The `getPaymentProvider` call is
 * async-ready (returns a promise) so future providers can pull keys lazily.
 */
import type { PaymentProvider } from "./provider";
import { StubPaymentProvider } from "./stub";
import { getConfigKey } from "../config";
import { getSecret } from "../secrets";

export type ProviderId =
  | "stub"
  | "worldpay-gaming"
  | "paymentiq"
  | "nuvei"
  | "trustly"
  | "skrill"
  | "neteller";

let cache: { id: string; instance: PaymentProvider } | null = null;

export async function getPaymentProvider(): Promise<PaymentProvider> {
  const providers = await getConfigKey("providers");
  const id = (providers.payment ?? "stub") as ProviderId;
  if (cache?.id === id) return cache.instance;

  // Operator-specific keys are fetched here so each provider gets just what
  // it needs, without bloating each constructor's signature.
  const apiKey = (await getSecret("PAYMENT_PROVIDER_API_KEY")) ?? "";
  const webhookSecret = (await getSecret("PAYMENT_PROVIDER_WEBHOOK_SECRET")) ?? "";
  const merchantId = (await getSecret("PAYMENT_PROVIDER_MERCHANT_ID")) ?? "";

  let instance: PaymentProvider;
  switch (id) {
    case "stub":
      instance = new StubPaymentProvider();
      break;
    case "worldpay-gaming":
    case "paymentiq":
    case "nuvei":
    case "trustly":
    case "skrill":
    case "neteller":
      throw new Error(
        `PAYMENT_PROVIDER="${id}" is selected but no implementation is registered. ` +
          `Implement PaymentProvider in apps/web/src/lib/payments/${id}.ts and register here. ` +
          `Keys are available via the secret store: apiKey, webhookSecret, merchantId.`,
      );
    default:
      throw new Error(`Unknown PAYMENT_PROVIDER: ${id}`);
  }
  // Avoid unused-var warnings when no provider consumes them yet.
  void apiKey; void webhookSecret; void merchantId;
  cache = { id, instance };
  return instance;
}

/** Drop the cached provider — called after the operator changes settings. */
export function invalidatePaymentProvider(): void {
  cache = null;
}
