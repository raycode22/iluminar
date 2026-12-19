import postgres from "postgres";
import { desc, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  contentItems,
  entities,
  ingestionDuplicateDecisions,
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

integrationDescribe("cross-provider article identity", () => {
  it("keeps one canonical record with independent provenance from two providers", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const now = new Date("2026-12-19T10:00:00.000Z");
    const canonicalUrl = "https://shared-publisher.example/story";
    const headline =
      "Philippines Senate hearing in Manila on Department of Health budget";
    const credential = "cross-provider-test-credential";

    for (const providerKey of ["newsdata_io", "freenewsapi_io"] as const) {
      await testDb
        .insert(ingestionProviders)
        .values({
          providerKey,
          displayName: providerKey,
          enabled: true,
          eligibility: "development_only",
          docsUrl: `https://${providerKey.replaceAll("_", "-")}.example/docs`,
        })
        .onConflictDoUpdate({
          target: ingestionProviders.providerKey,
          set: { enabled: true },
        });
      await testDb
        .delete(providerCollectionState)
        .where(eq(providerCollectionState.providerKey, providerKey));
    }

    const jsonResponse = (body: unknown) => ({
      status: 200,
      headers: new Headers({
        "x-ratelimit-limit": "200",
        "x-ratelimit-remaining": "100",
      }),
      body: JSON.stringify(body),
    });
    const fetchImpl: ProviderFetch = async (url) => {
      const value = url.toString();
      if (value.includes("newsdata.io")) {
        return jsonResponse({
          status: "success",
          totalResults: 1,
          results: [
            {
              article_id: "newsdata-shared-id",
              title: headline,
              link: `${canonicalUrl}?utm_source=newsdata&utm_medium=api`,
              source_name: "Shared Publisher",
              source_url: "https://shared-publisher.example",
              pubDate: "2026-12-19T08:00:00Z",
              description: "NewsData description",
              language: "en",
            },
          ],
        });
      }
      if (value.includes("/v1/details")) {
        return jsonResponse({
          data: {
            uuid: "freenews-shared-id",
            title: headline,
            original_url: `${canonicalUrl}?fbclid=tracking-value`,
            publisher: "Shared Publisher PH",
            authors: ["Shared Author"],
            languages: ["en"],
            topics: ["news"],
            published_at: "2026-12-19T08:05:00Z",
            body: "FULL ARTICLE BODY MUST NOT BE STORED",
          },
        });
      }
      if (value.includes("/v1/news")) {
        return jsonResponse({
          data: [
            {
              uuid: "freenews-shared-id",
              title: headline,
              publisher: "Shared Publisher PH",
              published_at: "2026-12-19T08:05:00Z",
            },
          ],
          meta: { next_cursor: "cursor-next", has_more: true },
        });
      }
      throw new Error(`Unexpected provider URL ${value}`);
    };

    try {
      const first = await collectFromProvider("newsdata_io", {
        now,
        fetchImpl,
        credential,
      });
      expect(first).toMatchObject({
        status: "succeeded",
        discovered: 1,
        ingestedArticles: 1,
      });
      const second = await collectFromProvider("freenewsapi_io", {
        now: new Date(now.getTime() + 60_000),
        fetchImpl,
        credential,
      });
      expect(second).toMatchObject({
        status: "succeeded",
        discovered: 1,
        ingestedArticles: 0,
      });

      const records = await testDb
        .select()
        .from(contentItems)
        .where(eq(contentItems.canonicalUrl, canonicalUrl));
      expect(records).toHaveLength(1);
      expect(records[0].permittedExcerpt).toBe("NewsData description");
      expect(records[0].relevanceClassification).toBe("confirmed");
      expect(records[0].relevanceEvidence[0]).toMatchObject({
        signal: expect.any(String),
      });

      const provenance = await testDb
        .select()
        .from(providerArticleProvenance)
        .where(
          inArray(providerArticleProvenance.providerKey, [
            "newsdata_io",
            "freenewsapi_io",
          ]),
        )
        .orderBy(providerArticleProvenance.providerKey);
      expect(provenance).toHaveLength(2);
      expect(provenance.map((row) => row.providerKey)).toEqual([
        "freenewsapi_io",
        "newsdata_io",
      ]);
      expect(provenance.map((row) => row.providerArticleId)).toEqual([
        "freenews-shared-id",
        "newsdata-shared-id",
      ]);
      expect(
        provenance.find((row) => row.providerKey === "freenewsapi_io")
          ?.publisherName,
      ).toBe("Shared Publisher PH");
      expect(
        provenance.find((row) => row.providerKey === "newsdata_io")
          ?.publisherName,
      ).toBe("Shared Publisher");
      expect(
        JSON.stringify(provenance.map((row) => row.rawPayload)),
      ).not.toContain("FULL ARTICLE BODY");

      const memberships = await testDb
        .select()
        .from(storyClusterItems)
        .where(eq(storyClusterItems.contentItemId, records[0].id));
      expect(memberships).toHaveLength(1);

      const duplicate = await testDb
        .select()
        .from(ingestionDuplicateDecisions)
        .where(eq(ingestionDuplicateDecisions.contentItemId, records[0].id));
      expect(duplicate.map((decision) => decision.decision)).toEqual(
        expect.arrayContaining(["same_canonical_article"]),
      );

      const repeatFirst = await collectFromProvider("newsdata_io", {
        now: new Date(now.getTime() + 120_000),
        fetchImpl,
        credential,
      });
      expect(repeatFirst.ingestedArticles).toBe(0);
      const repeatSecond = await collectFromProvider("freenewsapi_io", {
        now: new Date(now.getTime() + 180_000),
        fetchImpl,
        credential,
      });
      expect(repeatSecond.ingestedArticles).toBe(0);
      expect(
        await testDb
          .select()
          .from(contentItems)
          .where(eq(contentItems.canonicalUrl, canonicalUrl)),
      ).toHaveLength(1);
      expect(
        await testDb
          .select()
          .from(providerArticleProvenance)
          .where(
            inArray(providerArticleProvenance.providerKey, [
              "newsdata_io",
              "freenewsapi_io",
            ]),
          ),
      ).toHaveLength(2);
    } finally {
      const providerEndpoints = await testDb
        .select({
          id: sourceEndpoints.id,
          owner: sourceEndpoints.ownerEntityId,
        })
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.endpointType, "news_api"));
      const endpointIds = providerEndpoints.map((row) => row.id);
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
        .where(
          inArray(providerArticleProvenance.providerKey, [
            "newsdata_io",
            "freenewsapi_io",
          ]),
        );
      await testDb
        .delete(providerQuotaSnapshots)
        .where(
          inArray(providerQuotaSnapshots.providerKey, [
            "newsdata_io",
            "freenewsapi_io",
          ]),
        );
      await testDb
        .delete(providerCollectionRuns)
        .where(
          inArray(providerCollectionRuns.providerKey, [
            "newsdata_io",
            "freenewsapi_io",
          ]),
        );
      await testDb
        .delete(providerCollectionState)
        .where(
          inArray(providerCollectionState.providerKey, [
            "newsdata_io",
            "freenewsapi_io",
          ]),
        );
      if (endpointIds.length) {
        await testDb
          .delete(ingestionRuns)
          .where(inArray(ingestionRuns.endpointId, endpointIds));
        await testDb
          .delete(sourceEndpoints)
          .where(inArray(sourceEndpoints.id, endpointIds));
      }
      const owners = [...new Set(providerEndpoints.map((row) => row.owner))];
      if (owners.length) {
        await testDb.delete(entities).where(inArray(entities.id, owners));
      }
      await testDb
        .delete(ingestionProviders)
        .where(
          inArray(ingestionProviders.providerKey, [
            "newsdata_io",
            "freenewsapi_io",
          ]),
        );
    }
  });
});

afterAll(async () => {
  await client?.end();
});
