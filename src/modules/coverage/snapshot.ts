import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  contentItems,
  entities,
  sourceEndpoints,
  storyClusterItems,
  storyClusters,
} from "@/server/db/schema";
import {
  presentPublisherName,
  resolvedProviderKey,
  resolvedPublisherName,
} from "@/modules/articles/queries";
import { cleanDisplayText } from "@/modules/articles/text";
import {
  calculateCoverageShare,
  type CoverageShareSummary,
  type CoverageShareWindow,
} from "@/modules/coverage/share";

const snapshotInputSchema = z.object({
  windowDays: z.number().int().min(1).max(365).default(30),
  now: z.coerce.date().default(() => new Date()),
});

export type CoverageSnapshotInput = z.input<typeof snapshotInputSchema>;

export type CoverageSnapshot = {
  generatedAt: Date;
  windowDays: number;
  window: CoverageShareWindow;
  attributionRule: string;
  summary: CoverageShareSummary;
};

const attributionRule =
  "Publisher attribution prefers the first provider provenance observation for the item and otherwise falls back to the collection endpoint owner. API provider channel names are never treated as publishers; items with no other attribution are reported as unclassified.";

/**
 * Reads the observed article sample for the window and calculates Coverage
 * Share. This is descriptive of the stored sample only: it is not audience
 * reach, total national coverage, or evidence of suppression or intent.
 */
export async function getCoverageSnapshot(
  input: CoverageSnapshotInput = {},
): Promise<CoverageSnapshot> {
  const { windowDays, now } = snapshotInputSchema.parse(input);
  const windowStart = new Date(
    now.getTime() - windowDays * 24 * 60 * 60 * 1000,
  );
  const observedAt = sql<Date>`coalesce(${contentItems.publishedAt}, ${contentItems.collectedAt})`;
  const rows = await db
    .select({
      articleId: contentItems.id,
      publisherName: resolvedPublisherName,
      providerKey: resolvedProviderKey,
      endpointOwnerName: entities.canonicalName,
      endpointOwnerIsApiProvider: sql<boolean>`${entities.metadata}->>'apiProvider' = 'true'`,
      storyId: storyClusterItems.storyClusterId,
      storyTitle: storyClusters.title,
      publishedAt: observedAt,
    })
    .from(contentItems)
    .innerJoin(sourceEndpoints, eq(contentItems.endpointId, sourceEndpoints.id))
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .leftJoin(
      storyClusterItems,
      eq(storyClusterItems.contentItemId, contentItems.id),
    )
    .leftJoin(
      storyClusters,
      eq(storyClusterItems.storyClusterId, storyClusters.id),
    )
    .where(
      and(
        sql`${observedAt} >= ${windowStart.toISOString()}::timestamptz`,
        sql`${observedAt} <= ${now.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(asc(observedAt), asc(contentItems.id));

  const summary = calculateCoverageShare({
    window: { start: windowStart, end: now },
    observations: rows.map((row) => {
      const candidate = row.providerKey
        ? row.publisherName
        : row.endpointOwnerIsApiProvider
          ? null
          : row.endpointOwnerName;
      const publisherName = candidate ? presentPublisherName(candidate) : "";
      return {
        articleId: row.articleId,
        publisherName: publisherName || null,
        storyId: row.storyId,
        storyTitle: row.storyTitle ? cleanDisplayText(row.storyTitle) : null,
        publishedAt: row.publishedAt,
      };
    }),
  });

  return {
    generatedAt: now,
    windowDays,
    window: { start: windowStart, end: now },
    attributionRule,
    summary,
  };
}
