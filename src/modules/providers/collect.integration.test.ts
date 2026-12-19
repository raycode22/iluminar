import postgres from "postgres";
import { desc, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  contentItems,
  entities,
  ingestionProviders,
  ingestionRuns,
  providerArticleProvenance,
  providerCollectionRuns,
  providerCollectionState,
  providerQuotaSnapshots,
  sourceEndpoints,
  storyClusterItems,
  storyClusters,
} from "@/server/db/schema";
import { collectFromProvider } from "@/modules/providers/collect";
import type { ProviderFetch } from "@/modules/providers/provider-fetch";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;
const now = new Date("2026-12-19T08:00:00.000Z");
const apiKey = "provider-integration-test-credential";

function providerFetch(): ProviderFetch {
  return async () => ({
    status: 200,
    headers: new Headers({
      "x-ratelimit-limit": "200",
      "x-ratelimit-remaining": "198",
      "x-credits-remaining": "198",
    }),
    body: JSON.stringify({
      status: "success",
      totalResults: 2,
      nextPage: "cursor-2",
      results: [
        {
          article_id: "ph-1",
          title:
            "Philippines Senate hearing in Manila on Department of Health budget",
          link: "https://test-publisher.example/philippine-budget",
          source_name: "Test Publisher",
          source_url: "https://test-publisher.example",
          pubDate: "2026-12-19T06:00:00Z",
          description: "A short permitted excerpt about the hearing.",
          language: "en",
        },
        {
          article_id: "foreign-1",
          title: "France election results announced in Paris",
          link: "https://foreign.example/france-election",
          source_name: "Foreign Publisher",
          source_url: "https://foreign.example",
          pubDate: "2026-12-19T06:30:00Z",
          description: "Coalition talks continue.",
          language: "fr",
        },
      ],
    }),
  });
}

integrationDescribe("provider collection", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("persists Philippine articles, quarantines foreign ones, and deduplicates repeats", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    await testDb
      .insert(ingestionProviders)
      .values({
        providerKey: "newsdata_io",
        displayName: "NewsData.io",
        enabled: true,
        eligibility: "development_only",
        docsUrl: "https://newsdata.io/documentation",
      })
      .onConflictDoUpdate({
        target: ingestionProviders.providerKey,
        set: { enabled: true },
      });
    await testDb
      .delete(providerCollectionState)
      .where(eq(providerCollectionState.providerKey, "newsdata_io"));

    try {
      const first = await collectFromProvider("newsdata_io", {
        now,
        fetchImpl: providerFetch(),
        pageSize: 10,
        credential: apiKey,
      });
      expect(first.status).toBe("partial");
      expect(first.discovered).toBe(2);
      expect(first.accepted).toBe(1);
      expect(first.rejected).toBe(1);
      expect(first.ingestedArticles).toBe(1);
      expect(first.relevanceCounts).toEqual({
        confirmed: 1,
        probable: 0,
        uncertain: 0,
        not_relevant: 1,
      });
      expect(first.nextPage).toBe("cursor-2");

      const [stored] = await testDb
        .select()
        .from(contentItems)
        .where(
          eq(
            contentItems.canonicalUrl,
            "https://test-publisher.example/philippine-budget",
          ),
        );
      expect(stored).toMatchObject({
        relevanceClassification: "confirmed",
        relevanceClassifierVersion: "ph-relevance-v1",
      });
      expect(
        await testDb
          .select()
          .from(contentItems)
          .where(
            eq(
              contentItems.canonicalUrl,
              "https://foreign.example/france-election",
            ),
          ),
      ).toHaveLength(0);

      const provenance = await testDb
        .select()
        .from(providerArticleProvenance)
        .where(eq(providerArticleProvenance.providerKey, "newsdata_io"));
      expect(provenance.map((row) => row.disposition).sort()).toEqual([
        "accepted",
        "rejected_not_philippine",
      ]);

      const [quota] = await testDb
        .select()
        .from(providerQuotaSnapshots)
        .where(eq(providerQuotaSnapshots.providerKey, "newsdata_io"))
        .orderBy(desc(providerQuotaSnapshots.capturedAt))
        .limit(1);
      expect(quota).toMatchObject({ quotaLimit: 200, remaining: 198 });

      const second = await collectFromProvider("newsdata_io", {
        now: new Date(now.getTime() + 60_000),
        fetchImpl: providerFetch(),
        pageSize: 10,
        credential: apiKey,
      });
      expect(second.ingestedArticles).toBe(0);
      expect(second.duplicates).toBeGreaterThanOrEqual(1);
    } finally {
      const endpoints = await testDb
        .select({
          id: sourceEndpoints.id,
          owner: sourceEndpoints.ownerEntityId,
        })
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.endpointType, "news_api"));
      const endpointIds = endpoints.map((row) => row.id);
      const items = endpointIds.length
        ? await testDb
            .select({ id: contentItems.id })
            .from(contentItems)
            .where(inArray(contentItems.endpointId, endpointIds))
        : [];
      const itemIds = items.map((row) => row.id);
      const storyIds = itemIds.length
        ? [
            ...new Set(
              (
                await testDb
                  .select({ id: storyClusterItems.storyClusterId })
                  .from(storyClusterItems)
                  .where(inArray(storyClusterItems.contentItemId, itemIds))
              ).map((row) => row.id),
            ),
          ]
        : [];
      if (itemIds.length) {
        await testDb
          .delete(storyClusterItems)
          .where(inArray(storyClusterItems.contentItemId, itemIds));
      }
      for (const storyId of storyIds) {
        await testDb.delete(storyClusters).where(eq(storyClusters.id, storyId));
      }
      if (itemIds.length) {
        await testDb
          .delete(contentItems)
          .where(inArray(contentItems.id, itemIds));
      }
      await testDb
        .delete(providerArticleProvenance)
        .where(eq(providerArticleProvenance.providerKey, "newsdata_io"));
      await testDb
        .delete(providerQuotaSnapshots)
        .where(eq(providerQuotaSnapshots.providerKey, "newsdata_io"));
      await testDb
        .delete(providerCollectionRuns)
        .where(eq(providerCollectionRuns.providerKey, "newsdata_io"));
      await testDb
        .delete(providerCollectionState)
        .where(eq(providerCollectionState.providerKey, "newsdata_io"));
      if (endpointIds.length) {
        await testDb
          .delete(ingestionRuns)
          .where(inArray(ingestionRuns.endpointId, endpointIds));
        await testDb
          .delete(sourceEndpoints)
          .where(inArray(sourceEndpoints.id, endpointIds));
      }
      const owners = [...new Set(endpoints.map((row) => row.owner))];
      if (owners.length) {
        await testDb.delete(entities).where(inArray(entities.id, owners));
      }
      await testDb
        .delete(ingestionProviders)
        .where(eq(ingestionProviders.providerKey, "newsdata_io"));
    }
  });
});
