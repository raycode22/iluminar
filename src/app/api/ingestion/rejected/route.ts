import { z } from "zod";
import { and, count, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/server/db";
import {
  providerArticleProvenance,
  providerCollectionRuns,
} from "@/server/db/schema";
import { handleApiError, requirePermission } from "@/server/api";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  providerKey: z.string().max(80).optional(),
  disposition: z.string().max(60).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "content.read");
  if (!authorization.ok) return authorization.response;
  try {
    const url = new URL(request.url);
    const query = querySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
      providerKey: url.searchParams.get("providerKey") ?? undefined,
      disposition: url.searchParams.get("disposition") ?? undefined,
      from: url.searchParams.get("from") ?? undefined,
      to: url.searchParams.get("to") ?? undefined,
    });
    const filters = [
      query.providerKey
        ? eq(providerArticleProvenance.providerKey, query.providerKey)
        : undefined,
      query.disposition
        ? eq(providerArticleProvenance.disposition, query.disposition)
        : undefined,
      query.from
        ? gte(providerArticleProvenance.fetchedAt, new Date(query.from))
        : undefined,
      query.to
        ? lte(providerArticleProvenance.fetchedAt, new Date(query.to))
        : undefined,
    ].filter((value) => value !== undefined);
    const where = filters.length ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;
    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select({
          provenance: providerArticleProvenance,
          runStatus: providerCollectionRuns.status,
          runStartedAt: providerCollectionRuns.startedAt,
          runError: providerCollectionRuns.errorCode,
        })
        .from(providerArticleProvenance)
        .leftJoin(
          providerCollectionRuns,
          eq(
            providerArticleProvenance.collectionRunId,
            providerCollectionRuns.id,
          ),
        )
        .where(where)
        .orderBy(desc(providerArticleProvenance.fetchedAt))
        .limit(query.pageSize)
        .offset(offset),
      db
        .select({ value: count() })
        .from(providerArticleProvenance)
        .where(where),
    ]);
    return Response.json({
      data: rows.map((row) => ({
        ...row.provenance,
        rawPayload: undefined,
        runStatus: row.runStatus,
        runStartedAt: row.runStartedAt,
        runError: row.runError,
        hasUrl: !row.provenance.articleUrl.startsWith("provider:"),
        hasPublishedAt: Boolean(
          row.provenance.rawPayload.published_at ??
          row.provenance.rawPayload.pubDate,
        ),
        provenanceReference: row.provenance.rawPayload.uuid
          ? `provider uuid ${String(row.provenance.rawPayload.uuid)}`
          : null,
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
      disclosure: {
        readOnly: true,
        note: "Provider rejections and request failures are distinct. Rejected records never enter article analytics.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
