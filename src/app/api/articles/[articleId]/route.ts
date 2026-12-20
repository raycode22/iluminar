import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItemRevisions,
  ingestionDuplicateDecisions,
} from "@/server/db/schema";
import { apiError, handleApiError } from "@/server/api";
import { enforcePublicReadLimit } from "@/modules/auth/request-rate-limit";
import { getRealArticle } from "@/modules/articles/queries";

export async function GET(
  request: Request,
  context: { params: Promise<{ articleId: string }> },
) {
  try {
    const limited = await enforcePublicReadLimit(
      db,
      request,
      "public-reader-article",
    );
    if (limited) return limited;
    const { articleId } = z
      .object({ articleId: z.string().uuid() })
      .parse(await context.params);
    const row = await getRealArticle(articleId);
    if (!row) return apiError(404, "NOT_FOUND", "Article was not found");
    const [revisions, duplicateDecisions] = await Promise.all([
      db
        .select()
        .from(contentItemRevisions)
        .where(eq(contentItemRevisions.contentItemId, articleId))
        .orderBy(desc(contentItemRevisions.observedAt))
        .limit(50),
      db
        .select()
        .from(ingestionDuplicateDecisions)
        .where(eq(ingestionDuplicateDecisions.contentItemId, articleId))
        .orderBy(desc(ingestionDuplicateDecisions.createdAt))
        .limit(50),
    ]);
    return Response.json({
      data: {
        // Reader-facing article fields only: internal fingerprints, run IDs,
        // provenance, and rights metadata are withheld.
        article: {
          id: row.article.id,
          title: row.article.title,
          canonicalUrl: row.article.canonicalUrl,
          author: row.article.author,
          publishedAt: row.article.publishedAt,
          collectedAt: row.article.collectedAt,
          permittedExcerpt: row.article.permittedExcerpt,
          language: row.article.language,
          category: row.article.category,
          imageUrl: row.article.imageUrl,
          contentMode: row.article.contentMode,
          relevanceClassification: row.article.relevanceClassification,
        },
        publisherId: row.publisherId,
        publisherName: row.publisherName,
        publisherDomain: row.publisherDomain,
        providerKey: row.providerKey,
        endpointUrl: row.endpointUrl,
        endpointStatus: row.endpointStatus,
        storyId: row.storyId,
        storyTitle: row.storyTitle,
        storyReviewStatus: row.storyReviewStatus,
        inclusionReviewStatus: row.inclusionReviewStatus,
        matchConfidence: row.matchConfidence,
        matchingMethod: row.matchingMethod,
        revisions: revisions.map((revision) => ({
          id: revision.id,
          observedAt: revision.observedAt,
          title: revision.title,
          permittedExcerpt: revision.permittedExcerpt,
          canonicalUrl: revision.canonicalUrl,
          author: revision.author,
          language: revision.language,
          publishedAt: revision.publishedAt,
          changeType: revision.changeType,
        })),
        duplicateDecisions: duplicateDecisions.map((decision) => ({
          id: decision.id,
          decision: decision.decision,
          similarity: decision.similarity,
          methodVersion: decision.methodVersion,
          createdAt: decision.createdAt,
        })),
      },
      disclosure: {
        dataKind: "real_ingested_record",
        note: "Metadata, permitted excerpt, and original publisher link only; full article text is not stored.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
