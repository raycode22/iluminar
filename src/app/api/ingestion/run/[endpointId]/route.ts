import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  ingestionJobs,
  ingestionRuns,
  sourceEndpoints,
} from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import {
  claimIngestionJob,
  enqueueIngestionJob,
  startIngestionJob,
} from "@/modules/ingestion/jobs";
import { getIngestionWindow } from "@/modules/ingestion/rate-limit";
import { executeFeedIngestion } from "@/modules/ingestion/ingest-source";

const jobIdSchema = z.string().uuid();
const idempotencyKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9._:-]+$/);
const leaseTokenSchema = z
  .string()
  .length(43)
  .regex(/^[A-Za-z0-9_-]+$/);

async function responseForExistingJob(job: typeof ingestionJobs.$inferSelect) {
  const [run] = await db
    .select({ id: ingestionRuns.id })
    .from(ingestionRuns)
    .where(eq(ingestionRuns.jobId, job.id))
    .orderBy(desc(ingestionRuns.startedAt))
    .limit(1);

  if (job.status === "failed") {
    return Response.json(
      {
        error: {
          code: "INGESTION_JOB_FAILED",
          message: "This idempotency key already completed unsuccessfully",
          jobId: job.id,
        },
      },
      { status: 409 },
    );
  }
  return Response.json(
    {
      data: {
        jobId: job.id,
        runId: run?.id ?? null,
        status: job.status,
        idempotent: true,
        retryAt: job.status === "pending" ? job.availableAt : null,
      },
    },
    { status: job.status === "succeeded" ? 200 : 202 },
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ endpointId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "ingestion.run");
  if (!authorization.ok) return authorization.response;

  try {
    const { endpointId } = z
      .object({ endpointId: z.string().uuid() })
      .parse(await context.params);
    const [endpoint] = await db
      .select()
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.id, endpointId))
      .limit(1);
    if (!endpoint) {
      return apiError(404, "NOT_FOUND", "Source endpoint not found");
    }
    if (!endpoint.termsReviewed) {
      return apiError(
        403,
        "POLICY_REVIEW_REQUIRED",
        "Terms and rights review is required before ingestion",
      );
    }
    if (
      endpoint.status !== "active" ||
      endpoint.deactivatedAt ||
      endpoint.validationStatus !== "validated"
    ) {
      return apiError(
        409,
        "SOURCE_NOT_ACTIVE",
        "Source activation and validated review status are required",
      );
    }

    const requestUrl = new URL(request.url);
    const suppliedJobId = requestUrl.searchParams.get("jobId");
    let job: typeof ingestionJobs.$inferSelect | null = null;

    if (suppliedJobId) {
      const jobId = jobIdSchema.parse(suppliedJobId);
      const idempotencyKey = idempotencyKeySchema.parse(
        request.headers.get("idempotency-key"),
      );
      const leaseToken = leaseTokenSchema.parse(
        request.headers.get("x-ingestion-lease-token"),
      );
      const [claimedJob] = await db
        .select()
        .from(ingestionJobs)
        .where(
          and(
            eq(ingestionJobs.id, jobId),
            eq(ingestionJobs.endpointId, endpointId),
            eq(ingestionJobs.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);
      if (!claimedJob) {
        return apiError(
          404,
          "JOB_NOT_FOUND",
          "Claimed ingestion job not found",
        );
      }
      job = await startIngestionJob(db, jobId, leaseToken);
      if (!job) {
        return apiError(
          409,
          "JOB_CLAIM_INVALID",
          "The job claim is expired or has already been used",
        );
      }
    } else {
      const now = new Date();
      const suppliedKey = request.headers.get("idempotency-key");
      const manualSuffix = suppliedKey
        ? idempotencyKeySchema.parse(suppliedKey)
        : getIngestionWindow(
            now,
            Math.max(300, endpoint.pollIntervalSeconds),
          ).toISOString();
      const idempotencyKey = `manual:${endpointId}:${manualSuffix}`;
      const [existingJob] = await db
        .select()
        .from(ingestionJobs)
        .where(eq(ingestionJobs.idempotencyKey, idempotencyKey))
        .limit(1);
      if (existingJob) {
        if (existingJob.status !== "pending") {
          return responseForExistingJob(existingJob);
        }
        if (existingJob.availableAt.getTime() > now.getTime()) {
          return responseForExistingJob(existingJob);
        }
      } else if (endpoint.nextPollAt && endpoint.nextPollAt > now) {
        return apiError(
          429,
          "RATE_LIMITED",
          "The source-specific poll interval has not elapsed",
        );
      }

      const queuedJob =
        existingJob ??
        (await enqueueIngestionJob(db, {
          endpointId,
          idempotencyKey,
          scheduledAt: now,
          availableAt: now,
        }));
      if (queuedJob.status !== "pending") {
        return responseForExistingJob(queuedJob);
      }
      const claim = await claimIngestionJob(db, queuedJob.id, now);
      if (!claim) {
        const [latestJob] = await db
          .select()
          .from(ingestionJobs)
          .where(eq(ingestionJobs.id, queuedJob.id))
          .limit(1);
        if (!latestJob) {
          throw new Error("Claimed ingestion job could not be retrieved");
        }
        return responseForExistingJob(latestJob);
      }
      job = await startIngestionJob(db, claim.job.id, claim.leaseToken, now);
      if (!job) {
        return apiError(
          409,
          "JOB_CLAIM_INVALID",
          "The job claim is expired or has already been used",
        );
      }
    }

    const execution = await executeFeedIngestion({
      endpoint,
      job,
      actor: {
        userId: authorization.user.id,
        label: `user:${authorization.user.id}`,
      },
      request,
    });

    if (execution.status === "lease_lost") {
      return apiError(
        409,
        "INGESTION_LEASE_LOST",
        execution.errorMessage ??
          "The ingestion job lease expired before completion",
      );
    }
    if (!execution.ok) {
      if (execution.errorCode === "PERSISTENT_RATE_LIMITED") {
        return apiError(
          429,
          execution.errorCode,
          "The global or source request limit has been reached",
        );
      }
      if (execution.errorCode === "SOURCE_POLICY_REVIEW_REQUIRED") {
        return apiError(
          403,
          execution.errorCode,
          execution.errorMessage ?? "Collection policy review is required",
        );
      }
      return Response.json(
        {
          error: {
            code: "INGESTION_FAILED",
            message: execution.errorMessage ?? "The feed could not be ingested",
            detailCode: execution.errorCode,
            jobId: execution.jobId,
            runId: execution.runId,
            retryAt: execution.retryAt?.toISOString() ?? null,
          },
        },
        { status: 502 },
      );
    }

    return Response.json({
      data: {
        jobId: execution.jobId,
        runId: execution.runId,
        status: execution.status,
        itemsSeen: execution.itemsSeen,
        itemsCreated: execution.itemsCreated,
        itemsUpdated: execution.itemsUpdated,
        itemsRejected: execution.itemsRejected,
        duplicatesFound: execution.duplicatesFound,
        nearDuplicates: execution.nearDuplicates,
        assignedAutomatically: execution.assignedAutomatically,
        storiesCreated: execution.storiesCreated,
        needsReview: execution.needsReview,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
