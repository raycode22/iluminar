import { lookup } from "node:dns/promises";
import type { LookupAddress, LookupOptions } from "node:dns";
import ipaddr from "ipaddr.js";
import { Agent, fetch as undiciFetch } from "undici";
import {
  assertOutboundHostAllowed,
  OutboundHostDeniedError,
} from "@/modules/ingestion/outbound-host-policy";

export type SafeFetchResult =
  | {
      ok: true;
      status: number;
      body: string;
      contentType: string | null;
      etag?: string | null;
      lastModified?: string | null;
      notModified?: boolean;
    }
  | { ok: false; status: number | null; errorCode: string; message: string };

type ResolvedAddress = LookupAddress;
type SafeHttpResponse = Awaited<ReturnType<typeof undiciFetch>>;
type PinnedLookup = (
  hostname: string,
  options: LookupOptions,
  callback: (
    error: NodeJS.ErrnoException | null,
    address: string | LookupAddress[],
    family?: number,
  ) => void,
) => void;

export type PinnedDestination = {
  hostname: string;
  address: string;
  family: number;
};

export type SafeFetchOptions = {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  onRequest?: (url: URL, redirectCount: number) => Promise<void>;
  /** Extra request headers (lower-case names), validated before use. */
  requestHeaders?: Record<string, string>;
};

function validatedRequestHeaders(
  headers: Record<string, string> | undefined,
):
  | { ok: true; headers: Record<string, string> }
  | { ok: false; message: string } {
  if (!headers) return { ok: true, headers: {} };
  for (const [name, value] of Object.entries(headers)) {
    if (!/^[a-z0-9-]+$/.test(name)) {
      return { ok: false, message: "Request header names must be lower-case" };
    }
    if (/[\r\n]/.test(value)) {
      return {
        ok: false,
        message: "Request header values must be single-line",
      };
    }
  }
  return { ok: true, headers };
}

export type SafeFetchDependencies = {
  resolve: (hostname: string) => Promise<ResolvedAddress[]>;
  request: typeof undiciFetch;
  createAgent: (destination: PinnedDestination, timeoutMs: number) => Agent;
};

export class SafeFetchPolicyError extends Error {
  constructor(
    readonly errorCode: string,
    message: string,
  ) {
    super(message);
  }
}

function normalizeHostname(hostname: string): string {
  const withoutBrackets =
    hostname.startsWith("[") && hostname.endsWith("]")
      ? hostname.slice(1, -1)
      : hostname;
  const normalized = withoutBrackets.replace(/\.$/, "").toLowerCase();
  if (
    normalized.length === 0 ||
    normalized.length > 253 ||
    normalized.includes("%") ||
    /\s|[/\\?#@]/.test(normalized)
  ) {
    throw new Error("Malformed hostname");
  }
  return normalized;
}

export function isPermittedPublicAddress(address: string): boolean {
  try {
    const parsed = ipaddr.parse(address);
    if (
      parsed.kind() === "ipv6" &&
      "isIPv4MappedAddress" in parsed &&
      parsed.isIPv4MappedAddress()
    ) {
      return false;
    }
    return parsed.range() === "unicast";
  } catch {
    return false;
  }
}

export function createPinnedLookup(
  expectedHostname: string,
  address: string,
  family: number,
): PinnedLookup {
  const parsedAddress = ipaddr.parse(address);
  if (
    !isPermittedPublicAddress(address) ||
    (family !== 4 && family !== 6) ||
    parsedAddress.kind() !== (family === 4 ? "ipv4" : "ipv6")
  ) {
    throw new Error(
      "Pinned connection address is not a permitted public address",
    );
  }
  const expected = normalizeHostname(expectedHostname);
  return (hostname, options, callback) => {
    let requested: string;
    try {
      requested = normalizeHostname(hostname);
    } catch {
      const error: NodeJS.ErrnoException = Object.assign(
        new Error("Connection hostname differs from validated destination"),
        { code: "ENOTFOUND" },
      );
      callback(error, "", 0);
      return;
    }
    if (requested !== expected) {
      const error: NodeJS.ErrnoException = Object.assign(
        new Error("Connection hostname differs from validated destination"),
        { code: "ENOTFOUND" },
      );
      callback(error, "", 0);
      return;
    }
    if (options.all) {
      callback(null, [{ address, family }]);
      return;
    }
    callback(null, address, family);
  };
}

async function resolveDestination(
  value: string,
  resolve: SafeFetchDependencies["resolve"],
): Promise<{ url: URL; destination: PinnedDestination }> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Feed URL is malformed");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only HTTP and HTTPS feeds are permitted");
  }
  if (url.username || url.password) {
    throw new Error("URL credentials are not permitted");
  }

  const hostname = normalizeHostname(url.hostname);
  assertOutboundHostAllowed(hostname);
  let addresses: ResolvedAddress[];
  const literal = ipaddr.isValid(hostname) ? ipaddr.parse(hostname) : null;
  if (literal) {
    if (
      literal.kind() === "ipv6" &&
      "isIPv4MappedAddress" in literal &&
      literal.isIPv4MappedAddress()
    ) {
      throw new Error("IPv4-mapped IPv6 destinations are blocked");
    }
    addresses = [
      {
        address: literal.toString(),
        family: literal.kind() === "ipv4" ? 4 : 6,
      },
    ];
  } else {
    if (
      hostname
        .split(".")
        .some(
          (label) =>
            label.length === 0 ||
            label.length > 63 ||
            !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label),
        )
    ) {
      throw new Error("Malformed hostname");
    }
    try {
      addresses = await resolve(hostname);
    } catch {
      throw new Error("Hostname could not be resolved");
    }
  }

  if (
    addresses.length === 0 ||
    addresses.some(
      ({ address, family }) =>
        !isPermittedPublicAddress(address) ||
        (family !== 4 && family !== 6) ||
        ipaddr.parse(address).kind() !== (family === 4 ? "ipv4" : "ipv6"),
    )
  ) {
    throw new Error("Resolved address is blocked");
  }

  const selected = addresses[0];
  return {
    url,
    destination: {
      hostname,
      address: selected.address,
      family: selected.family,
    },
  };
}

async function readBoundedBody(
  response: SafeHttpResponse,
  maxBytes: number,
): Promise<string | null> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const defaultDependencies: SafeFetchDependencies = {
  resolve: async (hostname) =>
    lookup(hostname, { all: true, order: "verbatim" }),
  request: undiciFetch,
  createAgent: (destination, timeoutMs) =>
    new Agent({
      connect: {
        lookup: createPinnedLookup(
          destination.hostname,
          destination.address,
          destination.family,
        ),
        timeout: timeoutMs,
        maxCachedSessions: 0,
      },
      connections: 1,
      pipelining: 0,
    }),
};

export async function safeFetchFeed(
  value: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  return safeFetchFeedWithDependencies(value, options, defaultDependencies);
}

export async function safeFetchFeedWithDependencies(
  value: string,
  options: SafeFetchOptions,
  dependencies: SafeFetchDependencies,
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxBytes = options.maxBytes ?? 2_000_000;
  const maxRedirects = options.maxRedirects ?? 5;
  const extraHeaders = validatedRequestHeaders(options.requestHeaders);
  if (!extraHeaders.ok) {
    return {
      ok: false,
      status: null,
      errorCode: "INVALID_REQUEST_HEADER",
      message: extraHeaders.message,
    };
  }
  const deadline = Date.now() + timeoutMs;
  let nextUrl = value;

  for (
    let redirectCount = 0;
    redirectCount <= maxRedirects;
    redirectCount += 1
  ) {
    let validated: Awaited<ReturnType<typeof resolveDestination>>;
    try {
      validated = await resolveDestination(nextUrl, dependencies.resolve);
    } catch (error) {
      if (error instanceof OutboundHostDeniedError) {
        return {
          ok: false,
          status: null,
          errorCode: "HOST_DENIED",
          message: error.message,
        };
      }
      return {
        ok: false,
        status: null,
        errorCode:
          redirectCount === 0 ? "INVALID_FEED_URL" : "INVALID_REDIRECT_URL",
        message: error instanceof Error ? error.message : "Invalid feed URL",
      };
    }

    try {
      await options.onRequest?.(validated.url, redirectCount);
    } catch (error) {
      if (error instanceof OutboundHostDeniedError) {
        return {
          ok: false,
          status: null,
          errorCode: "HOST_DENIED",
          message: error.message,
        };
      }
      return {
        ok: false,
        status: null,
        errorCode:
          error instanceof SafeFetchPolicyError
            ? error.errorCode
            : "REQUEST_POLICY_REJECTED",
        message:
          error instanceof Error
            ? error.message
            : "The request was rejected by policy",
      };
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      return {
        ok: false,
        status: null,
        errorCode: "FEED_TIMEOUT",
        message: "Feed request timed out",
      };
    }

    const agent = dependencies.createAgent(validated.destination, remainingMs);
    try {
      const response = await dependencies.request(validated.url, {
        dispatcher: agent,
        redirect: "manual",
        signal: AbortSignal.timeout(remainingMs),
        headers: {
          accept:
            "application/rss+xml, application/atom+xml, application/xml, text/xml, text/plain",
          "user-agent": "Iluminar-News-Intelligence/1.0",
          ...extraHeaders.headers,
        },
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) {
          return {
            ok: false,
            status: response.status,
            errorCode: "REDIRECT_WITHOUT_LOCATION",
            message: "Feed redirect had no location",
          };
        }
        if (redirectCount === maxRedirects) {
          return {
            ok: false,
            status: response.status,
            errorCode: "TOO_MANY_REDIRECTS",
            message: "Feed exceeded redirect limit",
          };
        }
        try {
          nextUrl = new URL(location, validated.url).toString();
        } catch {
          return {
            ok: false,
            status: response.status,
            errorCode: "INVALID_REDIRECT_URL",
            message: "Feed redirect location is malformed",
          };
        }
        continue;
      }

      if (response.status === 304) {
        await response.body?.cancel();
        return {
          ok: true,
          status: 304,
          body: "",
          contentType: null,
          etag: null,
          lastModified: null,
          notModified: true,
        };
      }

      if (!response.ok) {
        await response.body?.cancel();
        return {
          ok: false,
          status: response.status,
          errorCode: "FEED_HTTP_ERROR",
          message: `Feed returned HTTP ${response.status}`,
        };
      }

      const contentType = response.headers.get("content-type");
      if (
        contentType &&
        !/(xml|rss|atom)/i.test(contentType) &&
        !/text\/plain/i.test(contentType)
      ) {
        await response.body?.cancel();
        return {
          ok: false,
          status: response.status,
          errorCode: "UNSUPPORTED_CONTENT_TYPE",
          message: "Feed content type is not XML or plain text",
        };
      }

      const body = await readBoundedBody(response, maxBytes);
      if (body === null) {
        return {
          ok: false,
          status: response.status,
          errorCode: "FEED_TOO_LARGE",
          message: `Feed exceeds ${maxBytes} bytes`,
        };
      }
      return {
        ok: true,
        status: response.status,
        body,
        contentType,
        etag: response.headers.get("etag"),
        lastModified: response.headers.get("last-modified"),
        notModified: false,
      };
    } catch (error) {
      return {
        ok: false,
        status: null,
        errorCode: "FEED_FETCH_FAILED",
        message: error instanceof Error ? error.message : "Feed fetch failed",
      };
    } finally {
      await agent.close();
    }
  }

  return {
    ok: false,
    status: null,
    errorCode: "TOO_MANY_REDIRECTS",
    message: "Feed exceeded redirect limit",
  };
}
