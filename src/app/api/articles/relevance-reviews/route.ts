import { z } from "zod";
import { and, count, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "@/server/db";
import {
  articleRelevanceReviews,
  contentItems,
  entities,
  sourceEndpoints,
} from "@/server/db/schema";
import { handleApiError, requirePermission } from "@/server/api";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  classification: z.enum(["probable", "uncertain", "all"]).default("all"),
  providerEndpointId: z.string().uuid().optional(),
  collectedFrom: z.string().datetime().optional(),
  collectedTo: z.string().datetime().optional(),
});

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "content.read");
  if (!authorization.ok) return authorization.response;
  try {
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
      classification: url.searchParams.get("classification") ?? "all",
      providerEndpointId:
        url.searchParams.get("providerEndpointId") ?? undefined,
      collectedFrom: url.searchParams.get("collectedFrom") ?? undefined,
      collectedTo: url.searchParams.get("collectedTo") ?? undefined,
    });
    const filters = [
      query.classification === "all"
        ? inArray(contentItems.relevanceClassification, [
            "probable",
            "uncertain",
          ])
        : eq(contentItems.relevanceClassification, query.classification),
    ];
    if (query.providerEndpointId) {
      filters.push(eq(contentItems.endpointId, query.providerEndpointId));
    }
    if (query.collectedFrom) {
      filters.push(
        gte(contentItems.collectedAt, new Date(query.collectedFrom)),
      );
    }
    if (query.collectedTo) {
      filters.push(lte(contentItems.collectedAt, new Date(query.collectedTo)));
    }
    const where = and(...filters);
    const offset = (query.page - 1) * query.pageSize;
    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select({
          id: contentItems.id,
          title: contentItems.title,
          canonicalUrl: contentItems.canonicalUrl,
          collectedAt: contentItems.collectedAt,
          publishedAt: contentItems.publishedAt,
          relevanceClassification: contentItems.relevanceClassification,
          relevanceConfidence: contentItems.relevanceConfidence,
          relevanceClassifierVersion: contentItems.relevanceClassifierVersion,
          relevanceEvidence: contentItems.relevanceEvidence,
          publisherName: entities.canonicalName,
          endpointId: sourceEndpoints.id,
          feedUrl: sourceEndpoints.url,
        })
        .from(contentItems)
        .innerJoin(
          sourceEndpoints,
          eq(contentItems.endpointId, sourceEndpoints.id),
        )
        .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
        .where(where)
        .orderBy(desc(contentItems.collectedAt))
        .limit(query.pageSize)
        .offset(offset),
      db
        .select({ value: count() })
        .from(contentItems)
        .innerJoin(
          sourceEndpoints,
          eq(contentItems.endpointId, sourceEndpoints.id),
        )
        .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
        .where(where),
    ]);
    const reviews = rows.length
      ? await db
          .select()
          .from(articleRelevanceReviews)
          .where(
            inArray(
              articleRelevanceReviews.contentItemId,
              rows.map((row) => row.id),
            ),
          )
          .orderBy(desc(articleRelevanceReviews.reviewedAt))
      : [];
    const reviewsByItem = new Map<string, typeof reviews>();
    for (const review of reviews) {
      reviewsByItem.set(review.contentItemId, [
        ...(reviewsByItem.get(review.contentItemId) ?? []),
        review,
      ]);
    }
    return Response.json({
      data: rows.map((row) => ({
        ...row,
        reviews: reviewsByItem.get(row.id) ?? [],
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
      disclosure: {
        note: "These records are reviewable but excluded from definitive analytics until a human confirms Philippine relevance.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
