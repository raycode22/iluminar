import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type SafeFetchResult =
  | { ok: true; status: number; body: string; contentType: string | null }
  | { ok: false; status: number | null; errorCode: string; message: string };

function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const parts = address.split(".").map(Number);
    return (
      parts[0] === 10 ||
      parts[0] === 127 ||
      parts[0] === 0 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127)
    );
  }
  const normalized = address.toLowerCase();
  return (
    normalized === "::1" ||
    normalized === "::" ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe8") ||
    normalized.startsWith("fe9") ||
    normalized.startsWith("fea") ||
    normalized.startsWith("feb") ||
    normalized.startsWith("ff")
  );
}

async function validateUrl(value: string): Promise<URL> {
  const url = new URL(value);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only HTTP and HTTPS feeds are permitted");
  }
  if (url.username || url.password) {
    throw new Error("URL credentials are not permitted");
  }
  if (isIP(url.hostname)) {
    if (isPrivateAddress(url.hostname))
      throw new Error("Private addresses are blocked");
  } else {
    const addresses = await lookup(url.hostname, { all: true });
    if (
      addresses.length === 0 ||
      addresses.some((address) => isPrivateAddress(address.address))
    ) {
      throw new Error("Resolved address is blocked");
    }
  }
  return url;
}

export async function safeFetchFeed(
  value: string,
  options: {
    timeoutMs?: number;
    maxBytes?: number;
  } = {},
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxBytes = options.maxBytes ?? 2_000_000;
  let url: URL;

  try {
    url = await validateUrl(value);
  } catch (error) {
    return {
      ok: false,
      status: null,
      errorCode: "INVALID_FEED_URL",
      message: error instanceof Error ? error.message : "Invalid feed URL",
    };
  }

  try {
    for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
      const response = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          accept:
            "application/rss+xml, application/atom+xml, application/xml, text/xml",
          "user-agent": "Iluminar-News-Intelligence/1.0",
        },
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) {
          return {
            ok: false,
            status: response.status,
            errorCode: "REDIRECT_WITHOUT_LOCATION",
            message: "Feed redirect had no location",
          };
        }
        url = await validateUrl(new URL(location, url).toString());
        continue;
      }

      if (!response.ok) {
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
        return {
          ok: false,
          status: response.status,
          errorCode: "UNSUPPORTED_CONTENT_TYPE",
          message: "Feed content type is not XML",
        };
      }

      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > maxBytes) {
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
        body: new TextDecoder().decode(buffer),
        contentType,
      };
    }

    return {
      ok: false,
      status: null,
      errorCode: "TOO_MANY_REDIRECTS",
      message: "Feed exceeded redirect limit",
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      errorCode: "FEED_FETCH_FAILED",
      message: error instanceof Error ? error.message : "Feed fetch failed",
    };
  }
}
