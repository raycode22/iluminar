import { fetch as undiciFetch } from "undici";
import { assertOutboundHostAllowed } from "@/modules/ingestion/outbound-host-policy";
import type { ProviderKey } from "@/modules/providers/types";

const allowedHosts: Record<ProviderKey, string[]> = {
  newsapi_org: ["newsapi.org"],
  freenewsapi_io: ["api.freenewsapi.io"],
  newsdata_io: ["newsdata.io"],
};

export const maximumProviderResponseBytes = 5_000_000;

export type ProviderHttpResponse = {
  status: number;
  headers: Headers;
  body: string;
};

export type ProviderFetch = (
  url: URL,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<ProviderHttpResponse>;

export const defaultProviderFetch: ProviderFetch = async (url, init) => {
  if (url.protocol !== "https:") {
    throw new Error("Provider requests must use HTTPS");
  }
  assertOutboundHostAllowed(url.hostname);
  const response = await undiciFetch(url, {
    headers: init.headers,
    signal: init.signal,
    redirect: "manual",
  });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new Error("Provider redirects are not followed");
  }
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumProviderResponseBytes) {
        await reader.cancel();
        throw new Error("Provider response exceeds the size limit");
      }
      chunks.push(value);
    }
  }
  return {
    status: response.status,
    headers: new Headers([...response.headers.entries()]),
    body: Buffer.concat(chunks).toString("utf8"),
  };
};

export function createProviderFetch(providerKey: ProviderKey): ProviderFetch {
  return async (url, init) => {
    if (url.protocol !== "https:") {
      throw new Error("Provider requests must use HTTPS");
    }
    assertOutboundHostAllowed(url.hostname);
    if (!allowedHosts[providerKey].includes(url.hostname)) {
      throw new Error("Provider request host is not allowlisted");
    }
    return defaultProviderFetch(url, init);
  };
}

export function parseJsonBody(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new Error("Provider returned an invalid JSON response");
  }
}

export function redactedQuotaHeaders(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of headers.entries()) {
    if (/^(x-)?(rate|credits?|quota)/i.test(name) || name === "retry-after") {
      result[name] = value.slice(0, 200);
    }
  }
  return result;
}
