import { and, desc, eq, inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/server/db/schema";
import {
  contentItemRevisions,
  contentItems,
  ingestionDuplicateDecisions,
} from "@/server/db/schema";
import type { RssItem } from "@/modules/ingestion/rss";
import { createContentFingerprint } from "@/modules/ingestion/fingerprint";
import {
  assessDuplicate,
  duplicateMethodVersion,
  type ExistingArticleSnapshot,
} from "@/modules/articles/duplicates";
import { assignContentItemToStory } from "@/modules/stories/formation";
import {
  cleanDisplayText,
  cleanPermittedExcerpt,
} from "@/modules/articles/text";

type Database = PostgresJsDatabase<typeof schema>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type FeedPersistenceResult = {
  created: number;
  updated: number;
  duplicates: number;
  nearDuplicates: number;
  assignedAutomatically: number;
  storiesCreated: number;
  needsReview: number;
  rejected: number;
};

export async function persistFeedItems(
  transaction: Transaction,
  input: {
    endpointId: string;
    ingestionRunId: string;
    feedUrl: string;
    items: RssItem[];
    rejectedEntries: number;
    collectedAt: Date;
    extractionVersion: string;
    policyReviewId: string | null;
    approvedMetadataFields: string[];
    actorLabel: string;
    actorUserId: string | null;
  },
): Promise<FeedPersistenceResult> {
  const permitted = new Set(input.approvedMetadataFields);
  const permission = (field: string) => permitted.has(field);
  const result: FeedPersistenceResult = {
    created: 0,
    updated: 0,
    duplicates: 0,
    nearDuplicates: 0,
    assignedAutomatically: 0,
    storiesCreated: 0,
    needsReview: 0,
    rejected: input.rejectedEntries,
  };

  const incomingUrls = [...new Set(input.items.map((item) => item.link))];
  const incomingGuids = [
    ...new Set(
      input.items
        .map((item) => item.guid)
        .filter((guid): guid is string => Boolean(guid)),
    ),
  ];

  const existingByUrlRows = incomingUrls.length
    ? await transaction
        .select()
        .from(contentItems)
        .where(inArray(contentItems.canonicalUrl, incomingUrls))
    : [];
  const existingByGuidRows = incomingGuids.length
    ? await transaction
        .select()
        .from(contentItems)
        .where(
          and(
            eq(contentItems.endpointId, input.endpointId),
            inArray(contentItems.externalGuid, incomingGuids),
          ),
        )
    : [];
  const recentRows = await transaction
    .select({
      id: contentItems.id,
      endpointId: contentItems.endpointId,
      canonicalUrl: contentItems.canonicalUrl,
      fingerprint: contentItems.fingerprint,
      title: contentItems.title,
      permittedExcerpt: contentItems.permittedExcerpt,
      author: contentItems.author,
      publishedAt: contentItems.publishedAt,
    })
    .from(contentItems)
    .orderBy(desc(contentItems.collectedAt))
    .limit(300);

  const byUrl = new Map<string, ExistingArticleSnapshot>(
    existingByUrlRows.map((row) => [row.canonicalUrl, row]),
  );
  const byGuid = new Map<string, ExistingArticleSnapshot>(
    existingByGuidRows.flatMap((row) =>
      row.externalGuid
        ? [[row.externalGuid, row] as [string, ExistingArticleSnapshot]]
        : [],
    ),
  );
  // Near-duplicate titles are only meaningful within one publisher feed;
  // identical headlines from different publishers are story candidates.
  const recent: ExistingArticleSnapshot[] = recentRows.filter(
    (row) => row.endpointId === input.endpointId,
  );

  for (const rawItem of input.items) {
    const item: RssItem = {
      title: cleanDisplayText(rawItem.title) || "Untitled",
      link: rawItem.link,
      guid: permission("guid") ? rawItem.guid : undefined,
      author: permission("author")
        ? rawItem.author && cleanDisplayText(rawItem.author)
        : undefined,
      publishedAt: permission("publishedAt") ? rawItem.publishedAt : undefined,
      updatedAt: permission("updatedAt") ? rawItem.updatedAt : undefined,
      permittedExcerpt: permission("permittedExcerpt")
        ? (cleanPermittedExcerpt(rawItem.permittedExcerpt) ?? undefined)
        : undefined,
      language: permission("language") ? rawItem.language : undefined,
      category: permission("category")
        ? rawItem.category && cleanDisplayText(rawItem.category)
        : undefined,
      imageUrl: permission("imageUrl") ? rawItem.imageUrl : undefined,
    };
    const withheldFields = Object.entries({
      guid: rawItem.guid,
      author: rawItem.author,
      publishedAt: rawItem.publishedAt,
      updatedAt: rawItem.updatedAt,
      permittedExcerpt: rawItem.permittedExcerpt,
      language: rawItem.language,
      category: rawItem.category,
      imageUrl: rawItem.imageUrl,
    })
      .filter(([field, value]) => value !== undefined && !permission(field))
      .map(([field]) => field);

    const fingerprint = createContentFingerprint(
      item.link,
      item.title,
      item.publishedAt,
    );
    const assessment = assessDuplicate({
      incoming: {
        canonicalUrl: item.link,
        fingerprint,
        title: item.title,
        permittedExcerpt: item.permittedExcerpt,
        author: item.author,
        publishedAt: item.publishedAt,
      },
      incomingEndpointId: input.endpointId,
      byCanonicalUrl: byUrl.get(item.link) ?? null,
      byExternalGuid: item.guid ? (byGuid.get(item.guid) ?? null) : null,
      recent,
    });

    await transaction.insert(ingestionDuplicateDecisions).values({
      endpointId: input.endpointId,
      ingestionRunId: input.ingestionRunId,
      contentItemId: assessment.existingId,
      incomingCanonicalUrl: item.link,
      incomingTitle: item.title,
      decision: assessment.decision,
      similarity: assessment.similarity,
      methodVersion: duplicateMethodVersion,
      rationale: assessment.rationale,
      createdAt: input.collectedAt,
    });

    const existing = assessment.existingId
      ? (byUrl.get(item.link) ??
        (item.guid ? byGuid.get(item.guid) : undefined) ??
        null)
      : null;

    if (existing) {
      if (assessment.decision === "updated_article") {
        const nextFingerprint = createContentFingerprint(
          existing.canonicalUrl,
          item.title,
          item.publishedAt,
        );
        await transaction.insert(contentItemRevisions).values({
          contentItemId: existing.id,
          observedAt: input.collectedAt,
          title: existing.title,
          permittedExcerpt: existing.permittedExcerpt,
          metadata: {
            changedFields: assessment.changedFields,
            previousFingerprint: existing.fingerprint,
            nextFingerprint,
            previousAuthor: existing.author,
            previousPublishedAt: existing.publishedAt?.toISOString() ?? null,
            incomingGuid: item.guid ?? null,
            observedCanonicalUrl: item.link,
            source: "rss_atom",
          },
          canonicalUrl: existing.canonicalUrl,
          fingerprint: existing.fingerprint,
          author: existing.author,
          language: existing.language,
          publishedAt: existing.publishedAt,
          changeType: "feed_metadata_update",
        });
        await transaction
          .update(contentItems)
          .set({
            title: item.title,
            permittedExcerpt: item.permittedExcerpt ?? null,
            author: item.author ?? null,
            language: item.language ?? existing.language,
            category: item.category ?? existing.category,
            imageUrl: item.imageUrl ?? existing.imageUrl,
            publishedAt: item.publishedAt
              ? new Date(item.publishedAt)
              : existing.publishedAt,
            updatedAt: item.updatedAt ? new Date(item.updatedAt) : undefined,
            fingerprint: nextFingerprint,
            lastSeenAt: input.collectedAt,
          })
          .where(eq(contentItems.id, existing.id));
        result.updated += 1;
      } else {
        await transaction
          .update(contentItems)
          .set({ lastSeenAt: input.collectedAt })
          .where(eq(contentItems.id, existing.id));
        result.duplicates += 1;
      }
      continue;
    }

    const [inserted] = await transaction
      .insert(contentItems)
      .values({
        endpointId: input.endpointId,
        canonicalUrl: item.link,
        title: item.title,
        author: item.author ?? null,
        contentMode: "article",
        language: item.language ?? null,
        publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
        updatedAt: item.updatedAt ? new Date(item.updatedAt) : null,
        collectedAt: input.collectedAt,
        permittedExcerpt: item.permittedExcerpt ?? null,
        fingerprint,
        extractionVersion: input.extractionVersion,
        rightsMetadata: {
          permittedUse: "metadata_link_or_short_excerpt",
          fullTextStored: false,
          collectionPolicyReviewId: input.policyReviewId,
        },
        ingestionRunId: input.ingestionRunId,
        externalGuid: item.guid ?? null,
        imageUrl: item.imageUrl ?? null,
        category: item.category ?? null,
        acquisitionMethod: "rss_atom",
        provenance: {
          feedUrl: input.feedUrl,
          externalGuid: item.guid ?? null,
          observedCanonicalUrl: item.link,
          observedAt: input.collectedAt.toISOString(),
          extractionVersion: input.extractionVersion,
          collectionPolicyReviewId: input.policyReviewId,
          withheldFields,
          nearDuplicateOf:
            assessment.decision === "near_duplicate"
              ? assessment.existingId
              : null,
        },
        lastSeenAt: input.collectedAt,
      })
      .onConflictDoNothing()
      .returning({ id: contentItems.id });

    if (!inserted) {
      result.duplicates += 1;
      continue;
    }

    result.created += 1;

    const insertedSnapshot: ExistingArticleSnapshot = {
      id: inserted.id,
      canonicalUrl: item.link,
      fingerprint,
      title: item.title,
      permittedExcerpt: item.permittedExcerpt ?? null,
      author: item.author ?? null,
      publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
    };
    byUrl.set(item.link, insertedSnapshot);
    if (item.guid) byGuid.set(item.guid, insertedSnapshot);
    recent.unshift(insertedSnapshot);

    if (assessment.decision === "near_duplicate") {
      result.nearDuplicates += 1;
      result.needsReview += 1;
      continue;
    }

    const assignment = await assignContentItemToStory(transaction, {
      contentItemId: inserted.id,
      title: item.title,
      summary: item.permittedExcerpt ?? null,
      publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
      collectedAt: input.collectedAt,
      actorLabel: input.actorLabel,
      actorUserId: input.actorUserId,
    });
    if (
      assignment.decision === "auto_assigned" ||
      assignment.decision === "created_new_story"
    ) {
      result.assignedAutomatically += 1;
    }
    if (assignment.decision === "created_new_story") {
      result.storiesCreated += 1;
    }
    if (assignment.decision === "needs_review") {
      result.needsReview += 1;
    }
  }

  return result;
}
