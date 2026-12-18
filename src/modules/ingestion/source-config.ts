import { z } from "zod";
import { canonicalizeArticleUrl } from "@/modules/ingestion/url";

export const sourceFeedConfigSchema = z.object({
  ownerEntityId: z.string().uuid(),
  url: z.string().url(),
  pollIntervalSeconds: z.number().int().min(300).max(86400).default(3600),
  termsReviewed: z.boolean(),
  rightsPolicy: z.string().max(2000).optional(),
});

export type SourceFeedConfig = z.infer<typeof sourceFeedConfigSchema>;

export function normalizeSourceFeedConfig(input: unknown): SourceFeedConfig {
  const parsed = sourceFeedConfigSchema.parse(input);
  return {
    ...parsed,
    url: canonicalizeArticleUrl(parsed.url),
  };
}
