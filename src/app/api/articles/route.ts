import { z } from "zod";
import { db } from "@/server/db";
import { handleApiError } from "@/server/api";
import { enforcePublicReadLimit } from "@/modules/auth/request-rate-limit";
import {
  listArticleLanguageFacets,
  listArticleSourceFacets,
  listRealArticles,
} from "@/modules/articles/queries";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).default(""),
  category: z.string().trim().max(200).optional(),
  language: z.string().trim().max(40).optional(),
  source: z.string().uuid().optional(),
  publishedFrom: z.string().datetime().optional(),
  publishedTo: z.string().datetime().optional(),
  includeUndated: z.enum(["true", "false"]).default("false"),
  relevance: z
    .enum(["confirmed", "probable", "uncertain", "not_relevant"])
    .optional(),
});

export async function GET(request: Request) {
  try {
    const limited = await enforcePublicReadLimit(
      db,
      request,
      "public-reader-articles",
    );
    if (limited) return limited;
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
      search: url.searchParams.get("search") ?? "",
      category: url.searchParams.get("category") ?? undefined,
      language: url.searchParams.get("language") ?? undefined,
      source: url.searchParams.get("source") ?? undefined,
      publishedFrom: url.searchParams.get("publishedFrom") ?? undefined,
      publishedTo: url.searchParams.get("publishedTo") ?? undefined,
      includeUndated: url.searchParams.get("includeUndated") ?? "false",
      relevance: url.searchParams.get("relevance") ?? undefined,
    });
    const [result, sources, languages] = await Promise.all([
      listRealArticles({
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        category: query.category,
        language: query.language,
        endpointId: query.source,
        publishedFrom: query.publishedFrom,
        publishedTo: query.publishedTo,
        includeUndated: query.includeUndated === "true",
      }),
      listArticleSourceFacets(),
      listArticleLanguageFacets(),
    ]);
    return Response.json({
      // Explicit reader projection: no fingerprints, extraction/run IDs,
      // provider provenance, or external platform identifiers.
      data: result.rows.map((row) => ({
        id: row.id,
        title: row.title,
        canonicalUrl: row.canonicalUrl,
        author: row.author,
        publishedAt: row.publishedAt,
        collectedAt: row.collectedAt,
        permittedExcerpt: row.permittedExcerpt,
        language: row.language,
        category: row.category,
        imageUrl: row.imageUrl,
        relevanceClassification: row.relevanceClassification,
        publisherName: row.publisherName,
        endpointUrl: row.endpointUrl,
        storyId: row.storyId,
        storyTitle: row.storyTitle,
        inclusionReviewStatus: row.inclusionReviewStatus,
      })),
      sources,
      languages,
      pagination: result.pagination,
      disclosure: {
        dataKind: "real_ingested_records",
        countsArticles: true,
        countsUniquePublishers: false,
        note: "Each row is one persisted article record retrieved from a publisher feed. Synthetic demonstration fixtures are excluded.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
