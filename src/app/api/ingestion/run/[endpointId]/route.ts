import { z } from "zod";
import { eq, and } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItems,
  ingestionRuns,
  ingestionRateWindows,
  sourceEndpoints,
} from "@/server/db/schema";
import {
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import { safeFetchFeed } from "@/modules/ingestion/safe-fetch";
import { parseRssOrAtom } from "@/modules/ingestion/rss";
import { createContentFingerprint } from "@/modules/ingestion/fingerprint";
import { retryWithBackoff } from "@/modules/ingestion/retry";
import { evaluateRobotsTxt } from "@/modules/ingestion/robots";
import {
  getIngestionWindow,
  isIngestionRateExceeded,
} from "@/modules/ingestion/rate-limit";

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
      return Response.json(
        { error: { code: "NOT_FOUND", message: "Source endpoint not found" } },
        { status: 404 },
      );
    }
    if (!endpoint.termsReviewed) {
      return Response.json(
        {
          error: {
            code: "POLICY_REVIEW_REQUIRED",
            message: "Terms and rights review is required before ingestion",
          },
        },
        { status: 403 },
      );
    }
    if (
      endpoint.status !== "active" ||
      endpoint.deactivatedAt ||
      endpoint.validationStatus !== "validated"
    ) {
      return Response.json(
        {
          error: {
            code: "SOURCE_NOT_ACTIVE",
            message:
              "Source activation and validated review status are required",
          },
        },
        { status: 409 },
      );
    }
    if (endpoint.nextPollAt && endpoint.nextPollAt.getTime() > Date.now()) {
      return Response.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: "Endpoint source-specific poll interval has not elapsed",
          },
        },
        { status: 429 },
      );
    }

    const windowStart = getIngestionWindow(new Date(), 3600);
    const [rateWindow] = await db
      .select()
      .from(ingestionRateWindows)
      .where(
        and(
          eq(ingestionRateWindows.endpointId, endpointId),
          eq(ingestionRateWindows.windowStart, windowStart),
        ),
      )
      .limit(1);
    const limit = Math.max(1, Math.floor(3600 / endpoint.pollIntervalSeconds));
    const requestCount = rateWindow?.requestCount ?? 0;
    if (isIngestionRateExceeded({ windowStart, requestCount }, limit)) {
      return Response.json(
        {
          error: {
            code: "PERSISTENT_RATE_LIMITED",
            message: "Source ingestion limit reached for the current hour",
          },
        },
        { status: 429 },
      );
    }
    if (rateWindow) {
      await db
        .update(ingestionRateWindows)
        .set({ requestCount: requestCount + 1 })
        .where(
          and(
            eq(ingestionRateWindows.endpointId, endpointId),
            eq(ingestionRateWindows.windowStart, windowStart),
          ),
        );
    } else {
      await db.insert(ingestionRateWindows).values({
        endpointId,
        windowStart,
        requestCount: 1,
      });
    }

    const robotsUrl = new URL("/robots.txt", endpoint.url).toString();
    const robotsResult = await safeFetchFeed(robotsUrl, {
      timeoutMs: 10_000,
      maxBytes: 500_000,
    });
    if (robotsResult.ok) {
      const robots = evaluateRobotsTxt(robotsResult.body, endpoint.url);
      if (!robots.allowed) {
        return Response.json(
          {
            error: {
              code: "ROBOTS_DISALLOWED",
              message: "robots.txt disallows this feed",
            },
          },
          { status: 403 },
        );
      }
    } else if (robotsResult.status !== 404) {
      return Response.json(
        {
          error: {
            code: "ROBOTS_UNAVAILABLE",
            message: "A robots.txt policy could not be evaluated safely",
          },
        },
        { status: 403 },
      );
    }

    const [run] = await db
      .insert(ingestionRuns)
      .values({
        endpointId,
        extractionVersion: "rss-atom-v1",
      })
      .returning();

    const retry = await retryWithBackoff(async () => {
      const result = await safeFetchFeed(endpoint.url);
      if (!result.ok) throw new Error(`${result.errorCode}: ${result.message}`);
      return result;
    });

    if (!retry.ok) {
      await db
        .update(ingestionRuns)
        .set({
          status: "failed",
          completedAt: new Date(),
          errorCode: "FEED_FETCH_FAILED",
          errorMessage: retry.error.message.slice(0, 2000),
          retryCount: retry.attempts,
        })
        .where(eq(ingestionRuns.id, run.id));
      await db
        .update(sourceEndpoints)
        .set({
          lastPolledAt: new Date(),
          nextPollAt: new Date(
            Date.now() + endpoint.pollIntervalSeconds * 1000,
          ),
          status: "error",
        })
        .where(eq(sourceEndpoints.id, endpointId));
      await recordAuditEvent(
        request,
        authorization.user.id,
        "ingestion.run",
        "source_endpoint",
        endpointId,
        { runId: run.id, status: "failed" },
      );
      return Response.json(
        {
          error: {
            code: "INGESTION_FAILED",
            message: "The feed could not be retrieved",
            runId: run.id,
          },
        },
        { status: 502 },
      );
    }

    const items = parseRssOrAtom(retry.value.body);
    let itemsCreated = 0;
    let duplicatesFound = 0;

    for (const item of items) {
      const fingerprint = createContentFingerprint(
        item.link,
        item.title,
        item.publishedAt,
      );
      const inserted = await db
        .insert(contentItems)
        .values({
          endpointId,
          canonicalUrl: item.link,
          title: item.title,
          author: item.author,
          contentMode: "article",
          language: item.language,
          publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
          collectedAt: new Date(),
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

    await db
      .update(ingestionRuns)
      .set({
        status: items.length === 0 ? "partial" : "succeeded",
        completedAt: new Date(),
        httpStatus: retry.value.status,
        itemsSeen: items.length,
        itemsCreated,
        duplicatesFound,
        retryCount: retry.attempts,
      })
      .where(eq(ingestionRuns.id, run.id));
    await db
      .update(sourceEndpoints)
      .set({
        lastPolledAt: new Date(),
        nextPollAt: new Date(Date.now() + endpoint.pollIntervalSeconds * 1000),
        status: "active",
      })
      .where(eq(sourceEndpoints.id, endpointId));
    await recordAuditEvent(
      request,
      authorization.user.id,
      "ingestion.run",
      "source_endpoint",
      endpointId,
      { runId: run.id, status: items.length === 0 ? "partial" : "succeeded" },
    );

    return Response.json({
      data: {
        runId: run.id,
        status: items.length === 0 ? "partial" : "succeeded",
        itemsSeen: items.length,
        itemsCreated,
        duplicatesFound,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
