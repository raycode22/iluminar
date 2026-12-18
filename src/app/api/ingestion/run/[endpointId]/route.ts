import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItems,
  ingestionRuns,
  sourceEndpoints,
} from "@/server/db/schema";
import { handleApiError, requireEditor } from "@/server/api";
import { safeFetchFeed } from "@/modules/ingestion/safe-fetch";
import { parseRssOrAtom } from "@/modules/ingestion/rss";
import { createContentFingerprint } from "@/modules/ingestion/fingerprint";
import { retryWithBackoff } from "@/modules/ingestion/retry";

export async function POST(
  request: Request,
  context: { params: Promise<{ endpointId: string }> },
) {
  const unauthorized = requireEditor(request);
  if (unauthorized) return unauthorized;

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
