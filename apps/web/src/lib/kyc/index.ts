import type { KycProvider } from "./provider";
import { StubKycProvider } from "./stub";
import { getConfigKey } from "../config";
import { getSecret } from "../secrets";

export type KycProviderId = "stub" | "sumsub" | "jumio" | "onfido" | "veriff";

let cache: { id: string; instance: KycProvider } | null = null;

export async function getKycProvider(): Promise<KycProvider> {
  const providers = await getConfigKey("providers");
  const id = (providers.kyc ?? "stub") as KycProviderId;
  if (cache?.id === id) return cache.instance;

  const apiKey = (await getSecret("KYC_PROVIDER_API_KEY")) ?? "";
  const webhookSecret = (await getSecret("KYC_PROVIDER_WEBHOOK_SECRET")) ?? "";

  let instance: KycProvider;
  switch (id) {
    case "stub":
      instance = new StubKycProvider();
      break;
    case "sumsub":
    case "jumio":
    case "onfido":
    case "veriff":
      throw new Error(
        `KYC_PROVIDER="${id}" is selected but no implementation is registered. ` +
          `Implement KycProvider in apps/web/src/lib/kyc/${id}.ts and register here.`,
      );
    default:
      throw new Error(`Unknown KYC_PROVIDER: ${id}`);
  }
  void apiKey; void webhookSecret;
  cache = { id, instance };
  return instance;
}

export function invalidateKycProvider(): void {
  cache = null;
}
