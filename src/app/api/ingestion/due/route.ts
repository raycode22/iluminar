import { and, eq, isNull, lte, or } from "drizzle-orm";
import { db } from "@/server/db";
import { sourceEndpoints } from "@/server/db/schema";
import {
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import { createIngestionScheduleContract } from "@/modules/ingestion/schedule";
import {
  claimDueIngestionJobs,
  enqueueIngestionJob,
} from "@/modules/ingestion/jobs";
import { getIngestionWindow } from "@/modules/ingestion/rate-limit";

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "ingestion.run");
  if (!authorization.ok) return authorization.response;

  try {
    const now = new Date();
    const dueEndpoints = await db
      .select({
        id: sourceEndpoints.id,
        pollIntervalSeconds: sourceEndpoints.pollIntervalSeconds,
        nextPollAt: sourceEndpoints.nextPollAt,
      })
      .from(sourceEndpoints)
      .where(
        and(
          eq(sourceEndpoints.status, "active"),
          eq(sourceEndpoints.validationStatus, "validated"),
          eq(sourceEndpoints.termsReviewed, true),
          isNull(sourceEndpoints.deactivatedAt),
          or(
            isNull(sourceEndpoints.nextPollAt),
            lte(sourceEndpoints.nextPollAt, now),
          ),
        ),
      )
      .limit(100);

    for (const endpoint of dueEndpoints) {
      const scheduledAt = getIngestionWindow(now, endpoint.pollIntervalSeconds);
      await enqueueIngestionJob(db, {
        endpointId: endpoint.id,
        idempotencyKey: `source:${endpoint.id}:${scheduledAt.toISOString()}`,
        scheduledAt,
      });
    }

    const claims = await claimDueIngestionJobs(db, now, 100);
    const data = claims.map(({ job, leaseToken }) => {
      if (!job.leaseExpiresAt) {
        throw new Error("Claimed ingestion job is missing its lease expiry");
      }
      return createIngestionScheduleContract(
        job.id,
        job.endpointId,
        job.scheduledAt,
        job.idempotencyKey,
        leaseToken,
        job.leaseExpiresAt,
        job.maxAttempts,
      );
    });
    if (data.length > 0) {
      await recordAuditEvent(
        request,
        authorization.user.id,
        "ingestion.jobs.claim",
        "ingestion_job",
        null,
        { count: data.length },
      );
    }

    return Response.json({ data });
  } catch (error) {
    return handleApiError(error);
  }
}
