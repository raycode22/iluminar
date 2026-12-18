import { z } from "zod";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItems,
  ingestionJobs,
  ingestionRuns,
  sourceEndpoints,
} from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import {
  safeFetchFeed,
  SafeFetchPolicyError,
  type SafeFetchResult,
} from "@/modules/ingestion/safe-fetch";
import { parseRssOrAtom } from "@/modules/ingestion/rss";
import { createContentFingerprint } from "@/modules/ingestion/fingerprint";
import { evaluateRobotsTxt, parseRobotsTxt } from "@/modules/ingestion/robots";
import {
  claimIngestionJob,
  enqueueIngestionJob,
  finishIngestionJob,
  startIngestionJob,
} from "@/modules/ingestion/jobs";
import { getIngestionWindow } from "@/modules/ingestion/rate-limit";
import { reserveIngestionRequest } from "@/modules/ingestion/persistent-rate-limit";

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

function isRetryableFetchError(
  result: Extract<SafeFetchResult, { ok: false }>,
) {
  if (
    result.errorCode === "FEED_FETCH_FAILED" ||
    result.errorCode === "FEED_TIMEOUT"
  ) {
    return true;
  }
  return (
    result.status === 408 ||
    result.status === 425 ||
    result.status === 429 ||
    (result.status !== null && result.status >= 500)
  );
}

function nextGlobalRateWindow(now: Date): Date {
  return new Date(getIngestionWindow(now, 3600).getTime() + 3_600_000);
}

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

async function createRequestAuthorizer(endpoint: {
  id: string;
  pollIntervalSeconds: number;
}) {
  const robotsByOrigin = new Map<string, string>();
  const sourceLimit = Math.max(
    6,
    Math.floor(3600 / endpoint.pollIntervalSeconds) * 2,
  );

  const reserveRequest = async () => {
    const reserved = await reserveIngestionRequest(
      db,
      endpoint.id,
      sourceLimit,
    );
    if (!reserved) {
      throw new SafeFetchPolicyError(
        "PERSISTENT_RATE_LIMITED",
        "The global or source request limit has been reached",
      );
    }
  };

  return async (target: URL) => {
    await reserveRequest();
    let robotsText = robotsByOrigin.get(target.origin);
    if (robotsText === undefined) {
      const robotsUrl = new URL("/robots.txt", target.origin);
      const robotsResponse = await safeFetchFeed(robotsUrl.toString(), {
        timeoutMs: 10_000,
        maxBytes: 500_000,
        onRequest: reserveRequest,
      });
      if (
        !robotsResponse.ok &&
        robotsResponse.errorCode === "PERSISTENT_RATE_LIMITED"
      ) {
        throw new SafeFetchPolicyError(
          "PERSISTENT_RATE_LIMITED",
          "The global or source request limit has been reached",
        );
      }
      if (!robotsResponse.ok && robotsResponse.status !== 404) {
        throw new SafeFetchPolicyError(
          "ROBOTS_UNAVAILABLE",
          "A robots.txt policy could not be evaluated safely",
        );
      }
      robotsText = robotsResponse.ok ? robotsResponse.body : "";
      const parsedPolicy = parseRobotsTxt(robotsText);
      if (!parsedPolicy.ok) {
        throw new SafeFetchPolicyError(
          "ROBOTS_MALFORMED",
          "The robots.txt policy is malformed or unsupported",
        );
      }
      robotsByOrigin.set(target.origin, robotsText);
    }

    const decision = evaluateRobotsTxt(robotsText, target.toString());
    if (!decision.allowed) {
      throw new SafeFetchPolicyError(
        decision.malformed ? "ROBOTS_MALFORMED" : "ROBOTS_DISALLOWED",
        decision.reason,
      );
    }
  };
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

    const [run] = await db
      .insert(ingestionRuns)
      .values({
        jobId: job.id,
        endpointId,
        extractionVersion: "rss-atom-v1",
      })
      .returning();

    const failRun = async (input: {
      errorCode: string;
      errorMessage: string;
      retryable: boolean;
      status?: number | null;
      retryAt?: Date;
      countAttempt?: boolean;
    }) => {
      const completedAt = new Date();
      const result = await db.transaction(async (transaction) => {
        await transaction
          .update(ingestionRuns)
          .set({
            status: "failed",
            completedAt,
            httpStatus: input.status ?? null,
            errorCode: input.errorCode,
            errorMessage: input.errorMessage.slice(0, 2000),
            retryCount: job.attemptCount,
          })
          .where(eq(ingestionRuns.id, run.id));
        return finishIngestionJob(transaction, {
          job,
          succeeded: false,
          retryable: input.retryable,
          errorCode: input.errorCode,
          errorMessage: input.errorMessage,
          retryAt: input.retryAt,
          countAttempt: input.countAttempt,
          now: completedAt,
        });
      });
      if (
        result.status === "failed" &&
        input.errorCode !== "PERSISTENT_RATE_LIMITED"
      ) {
        await db
          .update(sourceEndpoints)
          .set({ status: "error" })
          .where(
            and(
              eq(sourceEndpoints.id, endpointId),
              eq(sourceEndpoints.status, "active"),
              isNull(sourceEndpoints.deactivatedAt),
            ),
          );
      }
      await recordAuditEvent(
        request,
        authorization.user.id,
        "ingestion.run",
        "source_endpoint",
        endpointId,
        {
          jobId: job.id,
          runId: run.id,
          status: result.status,
          errorCode: input.errorCode,
        },
      );
      if (input.errorCode === "PERSISTENT_RATE_LIMITED") {
        return apiError(
          429,
          input.errorCode,
          "The global or source request limit has been reached",
        );
      }
      return Response.json(
        {
          error: {
            code: "INGESTION_FAILED",
            message: "The feed could not be retrieved",
            jobId: job.id,
            runId: run.id,
            retryAt: result.nextAttemptAt?.toISOString() ?? null,
          },
        },
        { status: 502 },
      );
    };

    let authorizeRequest: Awaited<ReturnType<typeof createRequestAuthorizer>>;
    try {
      authorizeRequest = await createRequestAuthorizer(endpoint);
    } catch (error) {
      return await failRun({
        errorCode: "REQUEST_POLICY_REJECTED",
        errorMessage:
          error instanceof Error ? error.message : "Request policy failed",
        retryable: false,
      });
    }

    const feedResult = await safeFetchFeed(endpoint.url, {
      onRequest: authorizeRequest,
    });
    if (!feedResult.ok) {
      const rateLimited = feedResult.errorCode === "PERSISTENT_RATE_LIMITED";
      return await failRun({
        errorCode: feedResult.errorCode,
        errorMessage: feedResult.message,
        retryable: rateLimited || isRetryableFetchError(feedResult),
        status: feedResult.status,
        retryAt: rateLimited ? nextGlobalRateWindow(new Date()) : undefined,
        countAttempt: rateLimited ? false : true,
      });
    }

    let items: ReturnType<typeof parseRssOrAtom>;
    try {
      items = parseRssOrAtom(feedResult.body);
    } catch (error) {
      return await failRun({
        errorCode: "INVALID_FEED",
        errorMessage:
          error instanceof Error ? error.message : "Feed parsing failed",
        retryable: false,
        status: feedResult.status,
      });
    }

    const completedAt = new Date();
    const status = items.length === 0 ? "partial" : "succeeded";
    let itemsCreated = 0;
    let duplicatesFound = 0;
    try {
      const claimTokenHash = job.claimTokenHash;
      if (!claimTokenHash) {
        throw new Error("Ingestion job execution lease is missing");
      }
      await db.transaction(async (transaction) => {
        const [currentEndpoint] = await transaction
          .select({ id: sourceEndpoints.id })
          .from(sourceEndpoints)
          .where(eq(sourceEndpoints.id, endpointId))
          .for("update")
          .limit(1);
        if (!currentEndpoint) {
          throw new Error("Source endpoint no longer exists");
        }

        const [currentJob] = await transaction
          .select({ id: ingestionJobs.id })
          .from(ingestionJobs)
          .where(
            and(
              eq(ingestionJobs.id, job.id),
              eq(ingestionJobs.status, "running"),
              eq(ingestionJobs.attemptCount, job.attemptCount),
              eq(ingestionJobs.claimTokenHash, claimTokenHash),
              gt(ingestionJobs.leaseExpiresAt, completedAt),
            ),
          )
          .for("update")
          .limit(1);
        if (!currentJob) {
          throw new Error("Ingestion job execution lease is no longer current");
        }

        for (const item of items) {
          const fingerprint = createContentFingerprint(
            item.link,
            item.title,
            item.publishedAt,
          );
          const inserted = await transaction
            .insert(contentItems)
            .values({
              endpointId,
              canonicalUrl: item.link,
              title: item.title,
              author: item.author,
              contentMode: "article",
              language: item.language,
              publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
              collectedAt: completedAt,
              permittedExcerpt: item.permittedExcerpt,
              fingerprint,
              extractionVersion: "rss-atom-v1",
              rightsMetadata: {
                permittedUse: "metadata_link_or_short_excerpt",
                fullTextStored: false,
              },
            })
            .onConflictDoNothing()
            .returning({ id: contentItems.id });
          if (inserted.length > 0) itemsCreated += 1;
          else duplicatesFound += 1;
        }

        await transaction
          .update(ingestionRuns)
          .set({
            status,
            completedAt,
            httpStatus: feedResult.status,
            itemsSeen: items.length,
            itemsCreated,
            duplicatesFound,
            retryCount: job.attemptCount,
          })
          .where(eq(ingestionRuns.id, run.id));
        await finishIngestionJob(transaction, {
          job,
          succeeded: true,
          now: completedAt,
        });
        await transaction
          .update(sourceEndpoints)
          .set({
            lastPolledAt: completedAt,
            nextPollAt: new Date(
              completedAt.getTime() + endpoint.pollIntervalSeconds * 1000,
            ),
          })
          .where(
            and(
              eq(sourceEndpoints.id, endpointId),
              eq(sourceEndpoints.status, "active"),
              isNull(sourceEndpoints.deactivatedAt),
            ),
          );
      });
    } catch (error) {
      return await failRun({
        errorCode: "INGESTION_STORAGE_FAILED",
        errorMessage:
          error instanceof Error ? error.message : "Content storage failed",
        retryable: true,
        status: feedResult.status,
      });
    }

    await recordAuditEvent(
      request,
      authorization.user.id,
      "ingestion.run",
      "source_endpoint",
      endpointId,
      { jobId: job.id, runId: run.id, status },
    );

    return Response.json({
      data: {
        jobId: job.id,
        runId: run.id,
        status,
        itemsSeen: items.length,
        itemsCreated,
        duplicatesFound,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
