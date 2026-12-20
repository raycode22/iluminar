import { z } from "zod";
import { desc, count } from "drizzle-orm";
import { db } from "@/server/db";
import { contentItems } from "@/server/db/schema";
import { handleApiError } from "@/server/api";
import { enforcePublicReadLimit } from "@/modules/auth/request-rate-limit";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export async function GET(request: Request) {
  try {
    const limited = await enforcePublicReadLimit(
      db,
      request,
      "public-reader-content-items",
    );
    if (limited) return limited;
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
    });
    const offset = (query.page - 1) * query.pageSize;
    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select({
          id: contentItems.id,
          title: contentItems.title,
          canonicalUrl: contentItems.canonicalUrl,
          author: contentItems.author,
          contentMode: contentItems.contentMode,
          contentRole: contentItems.contentRole,
          language: contentItems.language,
          publishedAt: contentItems.publishedAt,
          collectedAt: contentItems.collectedAt,
          permittedExcerpt: contentItems.permittedExcerpt,
          category: contentItems.category,
          imageUrl: contentItems.imageUrl,
          relevanceClassification: contentItems.relevanceClassification,
        })
        .from(contentItems)
        .orderBy(desc(contentItems.collectedAt))
        .limit(query.pageSize)
        .offset(offset),
      db.select({ value: count() }).from(contentItems),
    ]);
    return Response.json({
      // Reader-safe projection: no fingerprint, extraction/run IDs, raw
      // provider provenance, rights metadata, or classifier evidence.
      data: rows.map((row) => ({
        id: row.id,
        title: row.title,
        canonicalUrl: row.canonicalUrl,
        author: row.author,
        contentMode: row.contentMode,
        contentRole: row.contentRole,
        language: row.language,
        publishedAt: row.publishedAt,
        collectedAt: row.collectedAt,
        permittedExcerpt: row.permittedExcerpt,
        category: row.category,
        imageUrl: row.imageUrl,
        relevanceClassification: row.relevanceClassification,
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
