import { env } from "@/server/env";
import { freeNewsApiIoAdapter } from "@/modules/providers/freenewsapi-io";
import { newsApiOrgAdapter } from "@/modules/providers/newsapi-org";
import { newsDataIoAdapter } from "@/modules/providers/newsdata-io";
import type { ProviderAdapter, ProviderKey } from "@/modules/providers/types";

export const providerAdapters: Record<ProviderKey, ProviderAdapter> = {
  newsapi_org: newsApiOrgAdapter,
  freenewsapi_io: freeNewsApiIoAdapter,
  newsdata_io: newsDataIoAdapter,
};

const credentialVariables: Record<ProviderKey, string> = {
  newsapi_org: "NEWSAPIORG_KEY",
  freenewsapi_io: "FREENEWSAPIIO_KEY",
  newsdata_io: "NEWSDATAIO_KEY",
};

export function providerCredential(
  providerKey: ProviderKey,
): string | undefined {
  switch (providerKey) {
    case "newsapi_org":
      return env.NEWSAPIORG_KEY;
    case "freenewsapi_io":
      return env.FREENEWSAPIIO_KEY;
    case "newsdata_io":
      return env.NEWSDATAIO_KEY;
  }
}

export function providerCredentialVariable(providerKey: ProviderKey): string {
  return credentialVariables[providerKey];
}

export function providerIsCredentialConfigured(
  providerKey: ProviderKey,
): boolean {
  return Boolean(providerCredential(providerKey));
}
