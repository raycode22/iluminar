import { z } from "zod";
import type { ProviderArticle, ProviderKey } from "@/modules/providers/types";
import { canonicalizeArticleUrl } from "@/modules/ingestion/url";

const field = (value: unknown): string | undefined => {
  if (typeof value === "string") return value.trim() || undefined;
  if (Array.isArray(value)) {
    const first = value.find((entry) => typeof entry === "string");
    return typeof first === "string" ? first.trim() || undefined : undefined;
  }
  return undefined;
};

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export const providerArticleSchema = z.object({
  providerKey: z.enum(["newsapi_org", "freenewsapi_io", "newsdata_io"]),
  providerArticleId: z.string().min(1).max(1000),
  title: z.string().min(1).max(1000),
  url: z
    .string()
    .url()
    .max(4096)
    .refine((value) => {
      const url = new URL(value);
      return (
        (url.protocol === "http:" || url.protocol === "https:") &&
        !url.username &&
        !url.password
      );
    }, "Provider article URLs must be credential-free HTTP or HTTPS"),
  publisherName: z.string().min(1).max(300),
  publisherDomain: z.string().max(300).nullable(),
  author: z.string().max(500).optional(),
  description: z.string().max(5000).optional(),
  publishedAt: z.string().datetime().optional(),
  providerTimestamp: z.string().datetime().optional(),
  imageUrl: z.string().url().max(4096).optional(),
  language: z.string().max(40).optional(),
  category: z.string().max(200).optional(),
  raw: z.record(z.string(), z.unknown()),
});

export function domainFromUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function toIsoDate(value: unknown): string | undefined {
  const raw = field(value);
  if (!raw) return undefined;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function normalizeProviderArticle(input: {
  providerKey: ProviderKey;
  providerArticleId?: unknown;
  title?: unknown;
  url?: unknown;
  publisherName?: unknown;
  publisherDomain?: unknown;
  publisherUrl?: unknown;
  author?: unknown;
  description?: unknown;
  publishedAt?: unknown;
  providerTimestamp?: unknown;
  imageUrl?: unknown;
  language?: unknown;
  category?: unknown;
  raw: unknown;
}): ProviderArticle | null {
  const rawUrl = field(input.url);
  if (!rawUrl) return null;
  // Provider URLs differ only by tracking parameters for the same article.
  // Canonicalize before persistence so one article yields one record.
  let url: string;
  try {
    url = canonicalizeArticleUrl(rawUrl);
  } catch {
    return null;
  }
  const parsed = providerArticleSchema.safeParse({
    providerKey: input.providerKey,
    providerArticleId:
      field(input.providerArticleId) ??
      `${input.providerKey}:${url.slice(0, 900)}`,
    title: field(input.title) ?? "Untitled",
    url,
    publisherName:
      field(input.publisherName) ?? domainFromUrl(url) ?? "Unknown",
    publisherDomain:
      field(input.publisherDomain) ??
      domainFromUrl(field(input.publisherUrl)) ??
      domainFromUrl(url),
    author: field(input.author),
    description: field(input.description),
    publishedAt: toIsoDate(input.publishedAt),
    providerTimestamp: toIsoDate(input.providerTimestamp),
    imageUrl: field(input.imageUrl),
    language: field(input.language),
    category: field(input.category),
    raw: record(input.raw),
  });
  return parsed.success ? parsed.data : null;
}

export function arrayFrom(payload: unknown, keys: string[]): unknown[] {
  if (Array.isArray(payload)) return payload;
  const root = record(payload);
  for (const key of keys) {
    const value = root[key];
    if (Array.isArray(value)) return value;
  }
  return [];
}

/**
 * Provider error envelopes are not empty successful pages. Mapping them to a
 * typed error lets collection rotate on quota/outage failures and stop on
 * authentication or configuration failures instead of resetting the circuit.
 */
export function assertProviderPayloadSuccess(
  providerKey: ProviderKey,
  payload: unknown,
): void {
  const root = record(payload);
  const status = field(root.status)?.toLowerCase();
  const errorContainer = record(root.error);
  const resultsContainer = record(root.results);
  const code =
    field(errorContainer.code) ??
    field(root.code) ??
    field(resultsContainer.code);
  const message =
    field(errorContainer.message) ??
    field(root.message) ??
    field(resultsContainer.message);
  const articleCount = ["articles", "results", "data"].reduce<number>(
    (total, key) => {
      const value = root[key];
      return total + (Array.isArray(value) ? value.length : 0);
    },
    0,
  );
  if (articleCount > 0) return;
  const looksLikeError = status === "error" || code !== undefined;
  if (!looksLikeError) return;
  const combined = `${code ?? ""} ${message ?? ""}`.toLowerCase();
  const errorCode = /rate|limit|quota|too many/.test(combined)
    ? "RATE_LIMITED"
    : /key|auth|token|credential|forbidden|permission/.test(combined)
      ? "AUTHENTICATION_FAILED"
      : "INVALID_PROVIDER_RESPONSE";
  throw Object.assign(
    new Error(
      `${providerKey} provider error${code ? ` ${code}` : ""}${
        message ? `: ${message.slice(0, 300)}` : ""
      }`,
    ),
    { code: errorCode },
  );
}
