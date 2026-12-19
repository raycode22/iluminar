import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/server/db/schema";
import { sourceEndpoints } from "@/server/db/schema";
import type { SourceFeedConfig } from "@/modules/ingestion/source-config";

type Database = PostgresJsDatabase<typeof schema>;

export type SourceRegistrationResult =
  | { kind: "created"; row: typeof sourceEndpoints.$inferSelect }
  | { kind: "duplicate"; row: typeof sourceEndpoints.$inferSelect }
  | { kind: "conflict" };

export async function registerRssSource(
  database: Database,
  config: SourceFeedConfig,
): Promise<SourceRegistrationResult> {
  return database.transaction(async (transaction) => {
    const [existing] = await transaction
      .select()
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.url, config.url))
      .limit(1);
    if (existing) {
      return existing.ownerEntityId === config.ownerEntityId
        ? { kind: "duplicate", row: existing }
        : { kind: "conflict" };
    }

    // A URL that differs only by its trailing slash is the same feed resource;
    // keep the exact form the publisher serves instead of a duplicate row.
    const equivalentUrl = config.url.endsWith("/")
      ? config.url.replace(/\/+$/, "")
      : `${config.url}/`;
    const [slashEquivalent] = await transaction
      .select()
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.url, equivalentUrl))
      .limit(1);
    if (slashEquivalent) {
      if (slashEquivalent.ownerEntityId !== config.ownerEntityId) {
        return { kind: "conflict" };
      }
      const [updated] = await transaction
        .update(sourceEndpoints)
        .set({ url: config.url })
        .where(eq(sourceEndpoints.id, slashEquivalent.id))
        .returning();
      return { kind: "duplicate", row: updated };
    }

    const [row] = await transaction
      .insert(sourceEndpoints)
      .values({
        ownerEntityId: config.ownerEntityId,
        platform: "web",
        endpointType: "rss_atom",
        url: config.url,
        termsReviewed: config.termsReviewed,
        pollIntervalSeconds: config.pollIntervalSeconds,
        policyReviewedAt: config.termsReviewed ? new Date() : null,
        language: config.language,
        geographicCoverage: config.geographicCoverage,
        sourceTypeFacets: config.sourceTypeFacets,
        mediaFormatFacets: config.mediaFormatFacets,
        metadata: config.rightsPolicy
          ? { rightsPolicy: config.rightsPolicy }
          : {},
      })
      .onConflictDoNothing({ target: sourceEndpoints.url })
      .returning();
    if (row) return { kind: "created", row };
    return { kind: "conflict" };
  });
}
