import { z } from "zod";
import { db } from "@/server/db";
import { apiError, handleApiError } from "@/server/api";
import { enforcePublicReadLimit } from "@/modules/auth/request-rate-limit";
import { getRealStory } from "@/modules/articles/queries";

export async function GET(
  request: Request,
  context: { params: Promise<{ storyId: string }> },
) {
  try {
    const limited = await enforcePublicReadLimit(
      db,
      request,
      "public-reader-story",
    );
    if (limited) return limited;
    const { storyId } = z
      .object({ storyId: z.string().uuid() })
      .parse(await context.params);
    const result = await getRealStory(storyId);
    if (!result) return apiError(404, "NOT_FOUND", "Story was not found");
    return Response.json({
      data: {
        id: result.story.id,
        title: result.story.title,
        summary: result.story.summary,
        status: result.story.status,
        topicTags: result.story.topicTags,
        locationTags: result.story.locationTags,
        startedAt: result.story.startedAt,
        endedAt: result.story.endedAt,
        reviewStatus: result.story.reviewStatus,
        methodVersion: result.story.methodVersion,
        // Reader-safe item projection: no internal publisher UUIDs, language
        // derivation provenance, or delivery-provider keys.
        items: result.items.map((item) => ({
          contentItemId: item.contentItemId,
          title: item.title,
          canonicalUrl: item.canonicalUrl,
          publishedAt: item.publishedAt,
          collectedAt: item.collectedAt,
          language: item.language,
          contentMode: item.contentMode,
          author: item.author,
          permittedExcerpt: item.permittedExcerpt,
          imageUrl: item.imageUrl,
          category: item.category,
          publisherName: item.publisherName,
          publisherDomain: item.publisherDomain,
          geographicCoverage: item.geographicCoverage,
          matchConfidence: item.matchConfidence,
          methodVersion: item.methodVersion,
          inclusionStatus: item.inclusionStatus,
          reviewStatus: item.reviewStatus,
          rationale: item.rationale,
        })),
        itemCount: result.items.length,
        publisherCount: new Set(result.items.map((item) => item.publisherName))
          .size,
      },
      disclosure: {
        dataKind: "real_ingested_records",
        note: "Story membership is an explainable candidate grouping, not a verified event identity. Uncertain matches require human review.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
