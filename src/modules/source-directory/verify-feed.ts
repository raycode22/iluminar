import { eq, sql } from "drizzle-orm";
import { inspectRssOrAtom } from "@/modules/ingestion/rss";
import { safeFetchFeed } from "@/modules/ingestion/safe-fetch";
import { getIngestionWindow } from "@/modules/ingestion/rate-limit";
import {
  crawlDelayRemainingMs,
  evaluateRobotsTxt,
} from "@/modules/ingestion/robots";
import { db } from "@/server/db";
import {
  auditEvents,
  feedVerificationAttempts,
  ingestionRateWindows,
  sourceEndpoints,
} from "@/server/db/schema";

type VerificationState =
  | "live_verified"
  | "not_found"
  | "invalid_feed"
  | "blocked"
  | "robots_disallowed"
  | "temporarily_unavailable";

type VerificationResult = {
  status: VerificationState;
  robotsStatus: "allowed" | "disallowed" | "unavailable";
  httpStatus: number | null;
  parserResult: Record<string, unknown> | null;
  error: string | null;
  feedFormat: "rss" | "atom" | null;
};

function classifyFeedFetchFailure(
  status: number | null,
  errorCode: string,
): VerificationState {
  if (status === 404 || status === 410) return "not_found";
  if (
    status === 401 ||
    status === 403 ||
    errorCode === "INVALID_FEED_URL" ||
    // A host denied by the outbound policy is a deliberate refusal, never a
    // transient network problem.
    errorCode === "HOST_DENIED"
  ) {
    return "blocked";
  }
  if (
    errorCode === "UNSUPPORTED_CONTENT_TYPE" ||
    errorCode === "FEED_TOO_LARGE" ||
    errorCode === "TOO_MANY_REDIRECTS"
  ) {
    return "invalid_feed";
  }
  return "temporarily_unavailable";
}

async function checkFeedPolicy(url: string): Promise<VerificationResult> {
  const robotsUrl = new URL("/robots.txt", url).toString();
  const robotsCheckedAt = Date.now();
  const robotsResponse = await safeFetchFeed(robotsUrl, {
    timeoutMs: 10_000,
    maxBytes: 500_000,
  });

  let crawlDelaySeconds: number | undefined;
  if (robotsResponse.ok) {
    const robots = evaluateRobotsTxt(robotsResponse.body, url);
    if (robots.allowed) crawlDelaySeconds = robots.crawlDelaySeconds;
    if (!robots.allowed) {
      return {
        status: "robots_disallowed",
        robotsStatus: "disallowed",
        httpStatus: null,
        parserResult: { policy: robots.reason },
        error: robots.reason,
        feedFormat: null,
      };
    }
  } else if (robotsResponse.status !== 404) {
    const status =
      robotsResponse.status === 401 || robotsResponse.status === 403
        ? "blocked"
        : "temporarily_unavailable";
    return {
      status,
      robotsStatus: "unavailable",
      httpStatus: robotsResponse.status,
      parserResult: { errorCode: robotsResponse.errorCode },
      error:
        "Could not safely evaluate robots.txt; feed verification was stopped",
      feedFormat: null,
    };
  }

  const crawlDelay = crawlDelayRemainingMs(
    robotsCheckedAt,
    Date.now(),
    crawlDelaySeconds,
  );
  if (crawlDelay > 0) {
    await new Promise((resolve) => setTimeout(resolve, crawlDelay));
  }
  const feedResponse = await safeFetchFeed(url);
  if (!feedResponse.ok) {
    const status = classifyFeedFetchFailure(
      feedResponse.status,
      feedResponse.errorCode,
    );
    return {
      status,
      robotsStatus: "allowed",
      httpStatus: feedResponse.status,
      parserResult: { errorCode: feedResponse.errorCode },
      error: feedResponse.message.slice(0, 2000),
      feedFormat: null,
    };
  }

  const inspection = inspectRssOrAtom(feedResponse.body);
  if (!inspection.valid) {
    return {
      status: "invalid_feed",
      robotsStatus: "allowed",
      httpStatus: feedResponse.status,
      parserResult: { valid: false, error: inspection.error },
      error: inspection.error,
      feedFormat: null,
    };
  }
  return {
    status: "live_verified",
    robotsStatus: "allowed",
    httpStatus: feedResponse.status,
    parserResult: {
      valid: true,
      format: inspection.format,
      itemsParsed: inspection.itemsParsed,
      contentType: feedResponse.contentType,
    },
    error: null,
    feedFormat: inspection.format,
  };
}

export async function verifySourceFeed(
  endpointId: string,
  actor: { userId: string | null; ipHash: string | null },
) {
  const [endpoint] = await db
    .select()
    .from(sourceEndpoints)
    .where(eq(sourceEndpoints.id, endpointId))
    .limit(1);
  if (!endpoint) return { kind: "not_found" as const };
  if (endpoint.endpointType !== "rss_atom") {
    return { kind: "not_a_feed" as const };
  }

  const now = new Date();
  const windowStart = getIngestionWindow(now, 3600);
  const limit = Math.max(
    6,
    Math.floor(3600 / endpoint.pollIntervalSeconds) * 2,
  );
  const [rateWindow] = await db
    .insert(ingestionRateWindows)
    .values({ endpointId, windowStart, requestCount: 1 })
    .onConflictDoUpdate({
      target: [
        ingestionRateWindows.endpointId,
        ingestionRateWindows.windowStart,
      ],
      set: {
        requestCount: sql`${ingestionRateWindows.requestCount} + 1`,
      },
    })
    .returning({ requestCount: ingestionRateWindows.requestCount });
  if (!rateWindow || rateWindow.requestCount > limit) {
    return { kind: "rate_limited" as const };
  }

  const result = await checkFeedPolicy(endpoint.url);
  const checkedAt = new Date();
  const method = "robots-gated-rss-atom-http-v1";

  await db.transaction(async (tx) => {
    await tx.insert(feedVerificationAttempts).values({
      sourceEndpointId: endpointId,
      initiatedByUserId: actor.userId,
      status: result.status,
      robotsStatus: result.robotsStatus,
      httpStatus: result.httpStatus,
      parserResult: result.parserResult,
      error: result.error,
      method,
      checkedAt,
    });
    await tx
      .update(sourceEndpoints)
      .set({
        feedVerificationStatus: result.status,
        feedLastCheckedAt: checkedAt,
        feedLastSuccessfulAt:
          result.status === "live_verified"
            ? checkedAt
            : endpoint.feedLastSuccessfulAt,
        feedLastError: result.error,
        feedHttpStatus: result.httpStatus,
        feedParserResult: result.parserResult,
        feedVerificationMethod: method,
        ...(result.feedFormat ? { feedFormat: result.feedFormat } : {}),
      })
      .where(eq(sourceEndpoints.id, endpointId));
    await tx.insert(auditEvents).values({
      actorUserId: actor.userId,
      action: "source_feed.verify",
      targetType: "source_endpoint",
      targetId: endpointId,
      metadata: {
        invocationSource: actor.userId
          ? "authenticated_user"
          : "local_operator",
        status: result.status,
        robotsStatus: result.robotsStatus,
        httpStatus: result.httpStatus,
      },
      ipHash: actor.ipHash,
    });
  });

  return { kind: "verified" as const, ...result, checkedAt };
}
