import { z } from "zod";
import { handleApiError } from "@/server/api";
import {
  listArticleSourceFacets,
  listRealArticles,
} from "@/modules/articles/queries";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).default(""),
  category: z.string().trim().max(200).optional(),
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
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
      search: url.searchParams.get("search") ?? "",
      category: url.searchParams.get("category") ?? undefined,
      source: url.searchParams.get("source") ?? undefined,
      publishedFrom: url.searchParams.get("publishedFrom") ?? undefined,
      publishedTo: url.searchParams.get("publishedTo") ?? undefined,
      includeUndated: url.searchParams.get("includeUndated") ?? "false",
      relevance: url.searchParams.get("relevance") ?? undefined,
    });
    const [result, sources] = await Promise.all([
      listRealArticles({
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        category: query.category,
        endpointId: query.source,
        publishedFrom: query.publishedFrom,
        publishedTo: query.publishedTo,
        includeUndated: query.includeUndated === "true",
      }),
      listArticleSourceFacets(),
    ]);
    return Response.json({
      data: result.rows,
      sources,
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
