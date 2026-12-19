import { z } from "zod";

export const sourceFeedConfigSchema = z.object({
  ownerEntityId: z.string().uuid(),
  url: z.string().url(),
  pollIntervalSeconds: z.number().int().min(300).max(86400).default(3600),
  termsReviewed: z.boolean(),
  rightsPolicy: z.string().max(2000).optional(),
  language: z.string().trim().max(40).optional(),
  geographicCoverage: z
    .array(z.string().trim().min(1).max(80))
    .max(20)
    .default([]),
  sourceTypeFacets: z
    .array(z.string().trim().min(1).max(80))
    .max(20)
    .default([]),
  mediaFormatFacets: z
    .array(z.string().trim().min(1).max(80))
    .max(20)
    .default([]),
});

export type SourceFeedConfig = z.infer<typeof sourceFeedConfigSchema>;

export function normalizeFeedEndpointUrl(value: string): string {
  const url = new URL(value.trim());
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS feed endpoints are supported");
  }
  if (url.username || url.password) {
    throw new Error("Feed endpoints must not contain credentials");
  }
  url.hostname = url.hostname.toLowerCase();
  url.hash = "";
  if (
    (url.protocol === "https:" && url.port === "443") ||
    (url.protocol === "http:" && url.port === "80")
  ) {
    url.port = "";
  }
  return url.toString();
}

export function normalizeSourceFeedConfig(input: unknown): SourceFeedConfig {
  const parsed = sourceFeedConfigSchema.parse(input);
  return {
    ...parsed,
    // Feed paths are significant; unlike article URLs, a trailing slash must be
    // preserved because some servers return different responses for each form.
    url: normalizeFeedEndpointUrl(parsed.url),
  };
}
