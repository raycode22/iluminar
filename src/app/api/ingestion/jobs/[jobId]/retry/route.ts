import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { ingestionJobs } from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "ingestion.run");
  if (!authorization.ok) return authorization.response;
  try {
    const { jobId } = z
      .object({ jobId: z.string().uuid() })
      .parse(await context.params);
    const [job] = await db
      .select()
      .from(ingestionJobs)
      .where(eq(ingestionJobs.id, jobId))
      .limit(1);
    if (!job) return apiError(404, "NOT_FOUND", "Ingestion job was not found");
    if (job.status !== "failed" || job.attemptCount >= job.maxAttempts) {
      return apiError(
        409,
        "RETRY_NOT_ELIGIBLE",
        "Only failed jobs with remaining attempts can be retried",
      );
    }
    const now = new Date();
    const [updated] = await db
      .update(ingestionJobs)
      .set({
        status: "pending",
        availableAt: now,
        leaseExpiresAt: null,
        claimedAt: null,
        claimTokenHash: null,
        completedAt: null,
        updatedAt: now,
      })
      .where(
        and(eq(ingestionJobs.id, jobId), eq(ingestionJobs.status, "failed")),
      )
      .returning({
        id: ingestionJobs.id,
        endpointId: ingestionJobs.endpointId,
      });
    if (!updated) {
      return apiError(
        409,
        "RETRY_CONFLICT",
        "The ingestion job changed before it could be retried",
      );
    }
    await recordAuditEvent(
      request,
      authorization.user.id,
      "ingestion.job.retry",
      "ingestion_job",
      jobId,
      { endpointId: updated.endpointId, attemptCount: job.attemptCount },
    );
    return Response.json({ data: { id: updated.id, status: "pending" } });
  } catch (error) {
    return handleApiError(error);
  }
}
