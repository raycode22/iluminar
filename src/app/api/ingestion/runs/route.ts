import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { entities, ingestionRuns, sourceEndpoints } from "@/server/db/schema";
import { handleApiError, requirePermission } from "@/server/api";

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  endpointId: z.string().uuid().optional(),
  status: z.enum(["running", "succeeded", "partial", "failed"]).optional(),
});

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "content.read");
  if (!authorization.ok) return authorization.response;
  try {
    const url = new URL(request.url);
    const query = querySchema.parse({
      limit: url.searchParams.get("limit") ?? 25,
      endpointId: url.searchParams.get("endpointId") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    });
    const rows = await db
      .select({
        id: ingestionRuns.id,
        jobId: ingestionRuns.jobId,
        endpointId: ingestionRuns.endpointId,
        status: ingestionRuns.status,
        startedAt: ingestionRuns.startedAt,
        completedAt: ingestionRuns.completedAt,
        httpStatus: ingestionRuns.httpStatus,
        itemsSeen: ingestionRuns.itemsSeen,
        itemsCreated: ingestionRuns.itemsCreated,
        itemsUpdated: ingestionRuns.itemsUpdated,
        itemsRejected: ingestionRuns.itemsRejected,
        duplicatesFound: ingestionRuns.duplicatesFound,
        errorCode: ingestionRuns.errorCode,
        errorMessage: ingestionRuns.errorMessage,
        retryCount: ingestionRuns.retryCount,
        publisherName: entities.canonicalName,
        feedUrl: sourceEndpoints.url,
      })
      .from(ingestionRuns)
      .innerJoin(
        sourceEndpoints,
        eq(ingestionRuns.endpointId, sourceEndpoints.id),
      )
      .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
      .where(
        query.endpointId
          ? eq(ingestionRuns.endpointId, query.endpointId)
          : query.status
            ? eq(ingestionRuns.status, query.status)
            : undefined,
      )
      .orderBy(desc(ingestionRuns.startedAt))
      .limit(query.limit);
    return Response.json({ data: rows });
  } catch (error) {
    return handleApiError(error);
  }
}
