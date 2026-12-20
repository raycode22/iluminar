import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  entities,
  ingestionJobs,
  ingestionRuns,
  sourceEndpoints,
} from "@/server/db/schema";
import { handleApiError, requireAdministratorApi } from "@/server/api";

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const url = new URL(request.url);
    const query = querySchema.parse({
      limit: url.searchParams.get("limit") ?? 20,
    });

    const [jobs, runs] = await Promise.all([
      db
        .select({
          id: ingestionJobs.id,
          endpointId: ingestionJobs.endpointId,
          endpointName: entities.canonicalName,
          feedUrl: sourceEndpoints.url,
          status: ingestionJobs.status,
          attemptCount: ingestionJobs.attemptCount,
          maxAttempts: ingestionJobs.maxAttempts,
          errorCode: ingestionJobs.lastErrorCode,
          errorMessage: ingestionJobs.lastErrorMessage,
          updatedAt: ingestionJobs.updatedAt,
        })
        .from(ingestionJobs)
        .innerJoin(
          sourceEndpoints,
          eq(ingestionJobs.endpointId, sourceEndpoints.id),
        )
        .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
        .where(eq(ingestionJobs.status, "failed"))
        .orderBy(desc(ingestionJobs.updatedAt))
        .limit(query.limit),
      db
        .select({
          id: ingestionRuns.id,
          jobId: ingestionRuns.jobId,
          endpointId: ingestionRuns.endpointId,
          endpointName: entities.canonicalName,
          feedUrl: sourceEndpoints.url,
          status: ingestionRuns.status,
          startedAt: ingestionRuns.startedAt,
          completedAt: ingestionRuns.completedAt,
          httpStatus: ingestionRuns.httpStatus,
          errorCode: ingestionRuns.errorCode,
          errorMessage: ingestionRuns.errorMessage,
          retryCount: ingestionRuns.retryCount,
        })
        .from(ingestionRuns)
        .innerJoin(
          sourceEndpoints,
          eq(ingestionRuns.endpointId, sourceEndpoints.id),
        )
        .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
        .where(eq(ingestionRuns.status, "failed"))
        .orderBy(desc(ingestionRuns.startedAt))
        .limit(query.limit),
    ]);

    return Response.json({
      data: {
        jobs: jobs.map((job) => ({
          ...job,
          errorMessage: job.errorMessage?.slice(0, 300) ?? null,
        })),
        runs: runs.map((run) => ({
          ...run,
          errorMessage: run.errorMessage?.slice(0, 300) ?? null,
        })),
      },
      limit: query.limit,
      relatedApis: {
        runs: "/api/ingestion/runs",
        rejected: "/api/ingestion/rejected",
      },
      note: "Bounded to the most recent failed records; lease and claim data are never returned.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
