import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import {
  auditEvents,
  ingestionJobs,
  ingestionRuns,
  sourceCollectionPolicyReviews,
  sourceEndpoints,
} from "@/server/db/schema";
import { recordAuditEvent } from "@/server/api";
import {
  safeFetchFeed,
  SafeFetchPolicyError,
  type SafeFetchResult,
} from "@/modules/ingestion/safe-fetch";
import {
  parseRssOrAtomWithDiagnostics,
  type FeedParseResult,
} from "@/modules/ingestion/rss";
import {
  crawlDelayRemainingMs,
  evaluateRobotsTxt,
  parseRobotsTxt,
} from "@/modules/ingestion/robots";
import { finishIngestionJob } from "@/modules/ingestion/jobs";
import { getIngestionWindow } from "@/modules/ingestion/rate-limit";
import { reserveIngestionRequest } from "@/modules/ingestion/persistent-rate-limit";
import { persistFeedItems } from "@/modules/articles/persistence";
import {
  authorizationBlockReason,
  validateApprovedScope,
} from "@/modules/onboarding/scope";

export const ingestionExtractionVersion = "rss-atom-v2";

export type IngestionActor = {
  userId: string | null;
  label: string;
};

export type IngestionExecutionResult = {
  ok: boolean;
  runId: string;
  jobId: string;
  status: "succeeded" | "partial" | "failed" | "lease_lost";
  itemsSeen: number;
  itemsCreated: number;
  itemsUpdated: number;
  itemsRejected: number;
  duplicatesFound: number;
  nearDuplicates: number;
  assignedAutomatically: number;
  storiesCreated: number;
  needsReview: number;
  errorCode?: string;
  errorMessage?: string;
  retryAt?: Date | null;
};

export type IngestionEndpoint = typeof sourceEndpoints.$inferSelect;
export type IngestionJob = typeof ingestionJobs.$inferSelect;

function isRetryableFetchError(
  result: Extract<SafeFetchResult, { ok: false }>,
): boolean {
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

export function createRequestAuthorizer(endpoint: {
  id: string;
  pollIntervalSeconds: number;
}) {
  const robotsByOrigin = new Map<string, string>();
  const lastRequestByOrigin = new Map<string, number>();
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

  const waitForCrawlDelay = async (origin: string, delay?: number) => {
    const remaining = crawlDelayRemainingMs(
      lastRequestByOrigin.get(origin),
      Date.now(),
      delay,
    );
    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining));
    }
    lastRequestByOrigin.set(origin, Date.now());
  };

  return async (target: URL) => {
    await reserveRequest();
    let robotsText = robotsByOrigin.get(target.origin);
    if (robotsText === undefined) {
      const robotsUrl = new URL("/robots.txt", target.origin);
      await waitForCrawlDelay(target.origin);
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
    await waitForCrawlDelay(target.origin, decision.crawlDelaySeconds);
  };
}

async function writeAudit(
  endpointId: string,
  actor: IngestionActor,
  request: Request | undefined,
  metadata: Record<string, unknown>,
) {
  if (request) {
    await recordAuditEvent(
      request,
      actor.userId,
      "ingestion.run",
      "source_endpoint",
      endpointId,
      metadata,
    );
    return;
  }
  await db.insert(auditEvents).values({
    actorUserId: actor.userId,
    action: "ingestion.run",
    targetType: "source_endpoint",
    targetId: endpointId,
    metadata: { invocationSource: actor.label, ...metadata },
  });
}

export async function executeFeedIngestion(input: {
  endpoint: IngestionEndpoint;
  job: IngestionJob;
  actor: IngestionActor;
  request?: Request;
}): Promise<IngestionExecutionResult> {
  const { endpoint, job, actor, request } = input;
  const [run] = await db
    .insert(ingestionRuns)
    .values({
      jobId: job.id,
      endpointId: endpoint.id,
      extractionVersion: ingestionExtractionVersion,
    })
    .returning();

  const baseResult = {
    runId: run.id,
    jobId: job.id,
    itemsSeen: 0,
    itemsCreated: 0,
    itemsUpdated: 0,
    itemsRejected: 0,
    duplicatesFound: 0,
    nearDuplicates: 0,
    assignedAutomatically: 0,
    storiesCreated: 0,
    needsReview: 0,
  };

  const failRun = async (inputFailure: {
    errorCode: string;
    errorMessage: string;
    retryable: boolean;
    httpStatus?: number | null;
    retryAt?: Date;
    countAttempt?: boolean;
  }): Promise<IngestionExecutionResult> => {
    const completedAt = new Date();
    let retryAt: Date | null = null;
    let leaseLost = false;
    try {
      await db.transaction(async (transaction) => {
        await transaction
          .update(ingestionRuns)
          .set({
            status: "failed",
            completedAt,
            httpStatus: inputFailure.httpStatus ?? null,
            errorCode: inputFailure.errorCode,
            errorMessage: inputFailure.errorMessage.slice(0, 2000),
            retryCount: job.attemptCount,
          })
          .where(eq(ingestionRuns.id, run.id));
        const result = await finishIngestionJob(transaction, {
          job,
          succeeded: false,
          retryable: inputFailure.retryable,
          errorCode: inputFailure.errorCode,
          errorMessage: inputFailure.errorMessage,
          retryAt: inputFailure.retryAt,
          countAttempt: inputFailure.countAttempt,
          now: completedAt,
        });
        retryAt = result.nextAttemptAt;
      });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes("execution lease is no longer current")
      ) {
        leaseLost = true;
        await db
          .update(ingestionRuns)
          .set({
            status: "failed",
            completedAt,
            httpStatus: inputFailure.httpStatus ?? null,
            errorCode: "INGESTION_LEASE_LOST",
            errorMessage:
              "The ingestion job lease expired before the run completed",
          })
          .where(eq(ingestionRuns.id, run.id));
      } else {
        throw error;
      }
    }

    const policyOutcome = new Set([
      "PERSISTENT_RATE_LIMITED",
      "SOURCE_POLICY_REVIEW_REQUIRED",
      "SOURCE_POLICY_SCOPE_REJECTED",
      "SOURCE_AUTHORIZATION_EXPIRED",
      "ROBOTS_DISALLOWED",
      "ROBOTS_MALFORMED",
      "ROBOTS_UNAVAILABLE",
    ]).has(inputFailure.errorCode);
    if (!leaseLost && !policyOutcome) {
      await db
        .update(sourceEndpoints)
        .set({ status: "error" })
        .where(
          and(
            eq(sourceEndpoints.id, endpoint.id),
            eq(sourceEndpoints.status, "active"),
            isNull(sourceEndpoints.deactivatedAt),
          ),
        );
    }
    await writeAudit(endpoint.id, actor, request, {
      jobId: job.id,
      runId: run.id,
      status: leaseLost ? "lease_lost" : "failed",
      errorCode: leaseLost ? "INGESTION_LEASE_LOST" : inputFailure.errorCode,
    });

    if (leaseLost) {
      return {
        ...baseResult,
        ok: false,
        status: "lease_lost",
        errorCode: "INGESTION_LEASE_LOST",
        errorMessage:
          "The ingestion job lease expired before the run completed",
      };
    }
    return {
      ...baseResult,
      ok: false,
      status: "failed",
      errorCode: inputFailure.errorCode,
      errorMessage: inputFailure.errorMessage.slice(0, 2000),
      retryAt,
    };
  };

  const [approvedPolicy] = await db
    .select({
      id: sourceCollectionPolicyReviews.id,
      authorizationStatus: sourceCollectionPolicyReviews.authorizationStatus,
      approvedMetadataFields:
        sourceCollectionPolicyReviews.approvedMetadataFields,
      expiresAt: sourceCollectionPolicyReviews.expiresAt,
    })
    .from(sourceCollectionPolicyReviews)
    .where(
      and(
        eq(sourceCollectionPolicyReviews.sourceEndpointId, endpoint.id),
        eq(sourceCollectionPolicyReviews.approvalStatus, "approved"),
        eq(sourceCollectionPolicyReviews.collectionMethod, "rss_metadata_only"),
      ),
    )
    .orderBy(
      desc(sourceCollectionPolicyReviews.reviewedAt),
      desc(sourceCollectionPolicyReviews.createdAt),
    )
    .limit(1);
  const authorizationBlock = authorizationBlockReason(
    approvedPolicy
      ? {
          authorizationStatus: approvedPolicy.authorizationStatus,
          expiresAt: approvedPolicy.expiresAt,
        }
      : null,
  );
  if (authorizationBlock === "SOURCE_AUTHORIZATION_EXPIRED") {
    return failRun({
      errorCode: authorizationBlock,
      errorMessage:
        "The collection authorization has expired; human review is required",
      retryable: false,
    });
  }
  if (authorizationBlock || !approvedPolicy) {
    return failRun({
      errorCode: "SOURCE_POLICY_REVIEW_REQUIRED",
      errorMessage:
        "An approved metadata-only collection authorization is required before ingestion",
      retryable: false,
    });
  }
  const scope = validateApprovedScope(approvedPolicy.approvedMetadataFields);
  if (!scope.ok) {
    return failRun({
      errorCode: "SOURCE_POLICY_SCOPE_REJECTED",
      errorMessage: scope.reason,
      retryable: false,
    });
  }
  const approvedFields = approvedPolicy.approvedMetadataFields;

  let authorizeRequest: ReturnType<typeof createRequestAuthorizer>;
  try {
    authorizeRequest = createRequestAuthorizer(endpoint);
  } catch (error) {
    return failRun({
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
    return failRun({
      errorCode: feedResult.errorCode,
      errorMessage: feedResult.message,
      retryable: rateLimited || isRetryableFetchError(feedResult),
      httpStatus: feedResult.status,
      retryAt: rateLimited ? nextGlobalRateWindow(new Date()) : undefined,
      countAttempt: rateLimited ? false : true,
    });
  }

  let parsed: FeedParseResult;
  try {
    parsed = parseRssOrAtomWithDiagnostics(feedResult.body);
  } catch (error) {
    return failRun({
      errorCode: "INVALID_FEED",
      errorMessage:
        error instanceof Error ? error.message : "Feed parsing failed",
      retryable: false,
      httpStatus: feedResult.status,
    });
  }

  const completedAt = new Date();
  const runStatus =
    parsed.items.length === 0 || parsed.rejected.length > 0
      ? "partial"
      : "succeeded";

  let persistence: Awaited<ReturnType<typeof persistFeedItems>>;
  try {
    const claimTokenHash = job.claimTokenHash;
    if (!claimTokenHash) {
      throw new Error("Ingestion job execution lease is missing");
    }
    persistence = await db.transaction(async (transaction) => {
      const [currentEndpoint] = await transaction
        .select({ id: sourceEndpoints.id })
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.id, endpoint.id))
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

      const counts = await persistFeedItems(transaction, {
        endpointId: endpoint.id,
        ingestionRunId: run.id,
        feedUrl: endpoint.url,
        items: parsed.items,
        rejectedEntries: parsed.rejected.length,
        collectedAt: completedAt,
        extractionVersion: ingestionExtractionVersion,
        policyReviewId: approvedPolicy.id,
        approvedMetadataFields: approvedFields,
        actorLabel: actor.label,
        actorUserId: actor.userId,
      });

      await transaction
        .update(ingestionRuns)
        .set({
          status: runStatus,
          completedAt,
          httpStatus: feedResult.status,
          itemsSeen: parsed.items.length + parsed.rejected.length,
          itemsCreated: counts.created,
          itemsUpdated: counts.updated,
          itemsRejected: counts.rejected,
          duplicatesFound: counts.duplicates + counts.nearDuplicates,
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
            eq(sourceEndpoints.id, endpoint.id),
            eq(sourceEndpoints.status, "active"),
            isNull(sourceEndpoints.deactivatedAt),
          ),
        );
      return counts;
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("execution lease is no longer current")
    ) {
      await db
        .update(ingestionRuns)
        .set({
          status: "failed",
          completedAt,
          httpStatus: feedResult.status,
          errorCode: "INGESTION_LEASE_LOST",
          errorMessage:
            "The ingestion job lease expired before articles were stored",
        })
        .where(eq(ingestionRuns.id, run.id));
      return {
        ...baseResult,
        ok: false,
        status: "lease_lost",
        errorCode: "INGESTION_LEASE_LOST",
        errorMessage:
          "The ingestion job lease expired before articles were stored",
      };
    }
    return failRun({
      errorCode: "INGESTION_STORAGE_FAILED",
      errorMessage:
        error instanceof Error ? error.message : "Content storage failed",
      retryable: true,
      httpStatus: feedResult.status,
    });
  }

  await writeAudit(endpoint.id, actor, request, {
    jobId: job.id,
    runId: run.id,
    status: runStatus,
    itemsSeen: parsed.items.length + parsed.rejected.length,
    itemsCreated: persistence.created,
    itemsUpdated: persistence.updated,
    duplicatesFound: persistence.duplicates + persistence.nearDuplicates,
  });

  return {
    ok: true,
    runId: run.id,
    jobId: job.id,
    status: runStatus,
    itemsSeen: parsed.items.length + parsed.rejected.length,
    itemsCreated: persistence.created,
    itemsUpdated: persistence.updated,
    itemsRejected: persistence.rejected,
    duplicatesFound: persistence.duplicates + persistence.nearDuplicates,
    nearDuplicates: persistence.nearDuplicates,
    assignedAutomatically: persistence.assignedAutomatically,
    storiesCreated: persistence.storiesCreated,
    needsReview: persistence.needsReview,
  };
}
