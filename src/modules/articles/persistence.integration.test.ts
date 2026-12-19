import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { persistFeedItems } from "@/modules/articles/persistence";
import {
  approveSourceForIngestion,
  setSourceActivationState,
} from "@/modules/source-operations/approval";
import type { RssItem } from "@/modules/ingestion/rss";
import * as schema from "@/server/db/schema";
import {
  contentItemRevisions,
  contentItems,
  entities,
  ingestionDuplicateDecisions,
  ingestionRuns,
  sourceActivationHistory,
  sourceCollectionPolicyReviews,
  sourceEndpoints,
  storyClusterItems,
  storyClusters,
} from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

const approvedMetadataFields = [
  "title",
  "link",
  "guid",
  "author",
  "publishedAt",
  "updatedAt",
  "permittedExcerpt",
  "language",
  "category",
  "imageUrl",
];

function item(overrides: Partial<RssItem> = {}): RssItem {
  return {
    title: "Fictional ferry terminal closes after inspection",
    link: "https://news.example/ferry-terminal",
    guid: "ferry-1",
    publishedAt: "2026-04-03T08:00:00.000Z",
    permittedExcerpt: "A short permitted excerpt.",
    ...overrides,
  };
}

integrationDescribe("real article persistence and story formation", () => {
  it("persists, deduplicates, versions updates, defers near duplicates, and groups stories", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const testId = randomUUID();
    const createdEntityIds: string[] = [];
    const createdEndpointIds: string[] = [];

    const createEndpoint = async (name: string, suffix: string) => {
      const [entity] = await testDb
        .insert(entities)
        .values({
          entityType: "publisher",
          canonicalName: `${name} ${testId}`,
        })
        .returning({ id: entities.id });
      createdEntityIds.push(entity.id);
      const [endpoint] = await testDb
        .insert(sourceEndpoints)
        .values({
          ownerEntityId: entity.id,
          platform: "web",
          endpointType: "rss_atom",
          url: `https://${suffix}-${testId}.example/feed.xml`,
          feedVerificationStatus: "live_verified",
        })
        .returning({ id: sourceEndpoints.id });
      createdEndpointIds.push(endpoint.id);
      return endpoint.id;
    };

    const createRun = async (endpointId: string) => {
      const [run] = await testDb
        .insert(ingestionRuns)
        .values({ endpointId, extractionVersion: "rss-atom-v2" })
        .returning({ id: ingestionRuns.id });
      return run.id;
    };

    try {
      const firstEndpoint = await createEndpoint("Fictional Source A", "a");
      const secondEndpoint = await createEndpoint("Fictional Source B", "b");
      const firstRun = await createRun(firstEndpoint);

      const first = await testDb.transaction((transaction) =>
        persistFeedItems(transaction, {
          endpointId: firstEndpoint,
          ingestionRunId: firstRun,
          feedUrl: "https://a.example/feed.xml",
          items: [item()],
          rejectedEntries: 0,
          collectedAt: new Date("2026-04-03T09:00:00.000Z"),
          extractionVersion: "rss-atom-v2",
          policyReviewId: null,
          approvedMetadataFields,
          actorLabel: "integration-test",
          actorUserId: null,
        }),
      );
      expect(first).toMatchObject({ created: 1, storiesCreated: 1 });

      const [stored] = await testDb
        .select()
        .from(contentItems)
        .where(eq(contentItems.canonicalUrl, item().link));
      expect(stored).toMatchObject({
        endpointId: firstEndpoint,
        externalGuid: "ferry-1",
        acquisitionMethod: "rss_atom",
        ingestionRunId: firstRun,
      });
      expect(stored?.provenance).toMatchObject({
        feedUrl: "https://a.example/feed.xml",
        externalGuid: "ferry-1",
      });

      const repeatedRun = await createRun(firstEndpoint);
      const repeated = await testDb.transaction((transaction) =>
        persistFeedItems(transaction, {
          endpointId: firstEndpoint,
          ingestionRunId: repeatedRun,
          feedUrl: "https://a.example/feed.xml",
          items: [item()],
          rejectedEntries: 0,
          collectedAt: new Date("2026-04-03T10:00:00.000Z"),
          extractionVersion: "rss-atom-v2",
          policyReviewId: null,
          approvedMetadataFields,
          actorLabel: "integration-test",
          actorUserId: null,
        }),
      );
      expect(repeated).toMatchObject({ created: 0, duplicates: 1 });

      const updatedRun = await createRun(firstEndpoint);
      const updated = await testDb.transaction((transaction) =>
        persistFeedItems(transaction, {
          endpointId: firstEndpoint,
          ingestionRunId: updatedRun,
          feedUrl: "https://a.example/feed.xml",
          items: [
            item({
              title: "Fictional ferry terminal reopens after inspection",
              permittedExcerpt: "Updated permitted excerpt.",
            }),
          ],
          rejectedEntries: 0,
          collectedAt: new Date("2026-04-03T11:00:00.000Z"),
          extractionVersion: "rss-atom-v2",
          policyReviewId: null,
          approvedMetadataFields,
          actorLabel: "integration-test",
          actorUserId: null,
        }),
      );
      expect(updated).toMatchObject({ created: 0, updated: 1 });
      const revisions = await testDb
        .select()
        .from(contentItemRevisions)
        .where(
          and(
            eq(contentItemRevisions.contentItemId, stored.id),
            eq(contentItemRevisions.changeType, "feed_metadata_update"),
          ),
        );
      expect(revisions).toHaveLength(1);
      expect(revisions[0]?.metadata).toMatchObject({
        changedFields: ["title", "permittedExcerpt"],
      });

      const nearRun = await createRun(firstEndpoint);
      const near = await testDb.transaction((transaction) =>
        persistFeedItems(transaction, {
          endpointId: firstEndpoint,
          ingestionRunId: nearRun,
          feedUrl: "https://a.example/feed.xml",
          items: [
            item({
              title: "Fictional ferry terminal reopens after inspection",
              link: "https://news.example/ferry-terminal-copy",
              guid: "ferry-copy",
            }),
          ],
          rejectedEntries: 0,
          collectedAt: new Date("2026-04-03T12:00:00.000Z"),
          extractionVersion: "rss-atom-v2",
          policyReviewId: null,
          approvedMetadataFields,
          actorLabel: "integration-test",
          actorUserId: null,
        }),
      );
      expect(near).toMatchObject({
        created: 1,
        nearDuplicates: 1,
        needsReview: 1,
      });

      const secondRun = await createRun(secondEndpoint);
      const grouped = await testDb.transaction((transaction) =>
        persistFeedItems(transaction, {
          endpointId: secondEndpoint,
          ingestionRunId: secondRun,
          feedUrl: "https://b.example/feed.xml",
          items: [
            {
              title: "Fictional ferry terminal reopens after inspection",
              link: "https://b.example/ferry-terminal",
              guid: "b-ferry-1",
              publishedAt: "2026-04-03T11:30:00.000Z",
            },
          ],
          rejectedEntries: 0,
          collectedAt: new Date("2026-04-03T12:30:00.000Z"),
          extractionVersion: "rss-atom-v2",
          policyReviewId: null,
          approvedMetadataFields,
          actorLabel: "integration-test",
          actorUserId: null,
        }),
      );
      expect(grouped).toMatchObject({ created: 1, assignedAutomatically: 1 });
      const createdContentIds = (
        await testDb
          .select({ id: contentItems.id })
          .from(contentItems)
          .where(inArray(contentItems.endpointId, createdEndpointIds))
      ).map((row) => row.id);
      const memberships = await testDb
        .select()
        .from(storyClusterItems)
        .innerJoin(
          storyClusters,
          eq(storyClusterItems.storyClusterId, storyClusters.id),
        )
        .where(inArray(storyClusterItems.contentItemId, createdContentIds));
      expect(memberships.length).toBeGreaterThanOrEqual(2);
      expect(
        new Set(memberships.map((membership) => membership.story_clusters.id))
          .size,
      ).toBe(1);

      const decisions = await testDb
        .select()
        .from(ingestionDuplicateDecisions)
        .where(
          inArray(ingestionDuplicateDecisions.endpointId, createdEndpointIds),
        );
      expect(decisions.map((decision) => decision.decision)).toEqual(
        expect.arrayContaining([
          "separate_reporting",
          "exact_duplicate",
          "updated_article",
          "near_duplicate",
        ]),
      );

      await expect(
        testDb.transaction((transaction) =>
          persistFeedItems(transaction, {
            endpointId: firstEndpoint,
            ingestionRunId: randomUUID(),
            feedUrl: "https://a.example/feed.xml",
            items: [
              item({
                link: "https://news.example/rollback",
                guid: "rollback",
              }),
            ],
            rejectedEntries: 0,
            collectedAt: new Date("2026-04-03T13:00:00.000Z"),
            extractionVersion: "rss-atom-v2",
            policyReviewId: null,
            approvedMetadataFields,
            actorLabel: "integration-test",
            actorUserId: null,
          }),
        ),
      ).rejects.toThrow();
      expect(
        await testDb
          .select()
          .from(contentItems)
          .where(
            eq(contentItems.canonicalUrl, "https://news.example/rollback"),
          ),
      ).toHaveLength(0);
    } finally {
      const endpointContentIds = await testDb
        .select({ id: contentItems.id })
        .from(contentItems)
        .where(inArray(contentItems.endpointId, createdEndpointIds));
      const ids = endpointContentIds.map((row) => row.id);
      const storyIds = ids.length
        ? [
            ...new Set(
              (
                await testDb
                  .select({ id: storyClusterItems.storyClusterId })
                  .from(storyClusterItems)
                  .where(inArray(storyClusterItems.contentItemId, ids))
              ).map((row) => row.id),
            ),
          ]
        : [];
      if (ids.length) {
        await testDb
          .delete(storyClusterItems)
          .where(inArray(storyClusterItems.contentItemId, ids));
        await testDb
          .delete(contentItemRevisions)
          .where(inArray(contentItemRevisions.contentItemId, ids));
      }
      if (createdEndpointIds.length) {
        await testDb
          .delete(ingestionDuplicateDecisions)
          .where(
            inArray(ingestionDuplicateDecisions.endpointId, createdEndpointIds),
          );
        await testDb
          .delete(contentItems)
          .where(inArray(contentItems.endpointId, createdEndpointIds));
        for (const endpointId of createdEndpointIds) {
          await testDb
            .delete(ingestionRuns)
            .where(eq(ingestionRuns.endpointId, endpointId));
          await testDb
            .delete(sourceActivationHistory)
            .where(eq(sourceActivationHistory.sourceEndpointId, endpointId));
          await testDb
            .delete(sourceCollectionPolicyReviews)
            .where(
              eq(sourceCollectionPolicyReviews.sourceEndpointId, endpointId),
            );
          await testDb
            .delete(sourceEndpoints)
            .where(eq(sourceEndpoints.id, endpointId));
        }
      }
      for (const storyId of storyIds) {
        const remaining = await testDb
          .select({ id: storyClusterItems.contentItemId })
          .from(storyClusterItems)
          .where(eq(storyClusterItems.storyClusterId, storyId))
          .limit(1);
        if (remaining.length === 0) {
          await testDb
            .delete(storyClusters)
            .where(eq(storyClusters.id, storyId));
        }
      }
      for (const entityId of createdEntityIds) {
        await testDb.delete(entities).where(eq(entities.id, entityId));
      }
    }
  });

  it("requires a live-verified feed and an explicit metadata-only approval", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const testId = randomUUID();
    const [entity] = await testDb
      .insert(entities)
      .values({
        entityType: "publisher",
        canonicalName: `Policy Source ${testId}`,
      })
      .returning({ id: entities.id });
    const [unverified] = await testDb
      .insert(sourceEndpoints)
      .values({
        ownerEntityId: entity.id,
        platform: "web",
        endpointType: "rss_atom",
        url: `https://unverified-${testId}.example/feed.xml`,
        feedVerificationStatus: "blocked",
      })
      .returning({ id: sourceEndpoints.id });
    const [verified] = await testDb
      .insert(sourceEndpoints)
      .values({
        ownerEntityId: entity.id,
        platform: "web",
        endpointType: "rss_atom",
        url: `https://verified-${testId}.example/feed.xml`,
        feedVerificationStatus: "live_verified",
      })
      .returning({ id: sourceEndpoints.id });

    try {
      expect(
        await approveSourceForIngestion(testDb, {
          endpointId: unverified.id,
          termsUrl: "https://verified.example/terms",
          reviewedAt: new Date(),
          reviewedByLabel: "integration-test",
          collectionMethod: "rss_metadata_only",
          restrictions: [],
          activationReason: "Integration approval attempt",
        }),
      ).toMatchObject({ kind: "ineligible" });

      expect(
        await approveSourceForIngestion(testDb, {
          endpointId: verified.id,
          termsUrl: "https://verified.example/terms",
          reviewedAt: new Date(),
          reviewedByLabel: "integration-test",
          collectionMethod: "unclear",
          restrictions: [],
          activationReason: "Integration approval attempt",
        }),
      ).toMatchObject({ kind: "ineligible" });

      const approved = await approveSourceForIngestion(testDb, {
        endpointId: verified.id,
        termsUrl: "https://verified.example/terms",
        reviewedAt: new Date(),
        reviewedByLabel: "integration-test",
        collectionMethod: "rss_metadata_only",
        restrictions: ["Link and short excerpt only"],
        activationReason: "Integration test approval",
      });
      expect(approved).toMatchObject({
        kind: "approved",
        alreadyActive: false,
      });
      const [activeEndpoint] = await testDb
        .select()
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.id, verified.id));
      expect(activeEndpoint).toMatchObject({
        status: "active",
        validationStatus: "validated",
        termsReviewed: true,
      });

      expect(
        await setSourceActivationState(testDb, {
          endpointId: verified.id,
          nextState: "suspended",
          reason: "Integration test suspension",
          reviewerLabel: "integration-test",
        }),
      ).toMatchObject({ kind: "updated", nextState: "suspended" });
      expect(
        await setSourceActivationState(testDb, {
          endpointId: verified.id,
          nextState: "active",
          reason: "Integration test reactivation",
          reviewerLabel: "integration-test",
        }),
      ).toMatchObject({ kind: "updated", nextState: "active" });
      expect(
        await setSourceActivationState(testDb, {
          endpointId: unverified.id,
          nextState: "active",
          reason: "Integration test reactivation",
          reviewerLabel: "integration-test",
        }),
      ).toMatchObject({ kind: "not_found" });
    } finally {
      for (const endpointId of [unverified.id, verified.id]) {
        await testDb
          .delete(sourceActivationHistory)
          .where(eq(sourceActivationHistory.sourceEndpointId, endpointId));
        await testDb
          .delete(sourceCollectionPolicyReviews)
          .where(
            eq(sourceCollectionPolicyReviews.sourceEndpointId, endpointId),
          );
        await testDb
          .delete(sourceEndpoints)
          .where(eq(sourceEndpoints.id, endpointId));
      }
      await testDb.delete(entities).where(eq(entities.id, entity.id));
    }
  });
});

integrationDescribe("cross-channel article identity", () => {
  it("keeps one canonical record when two channels return the same article", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const testId = randomUUID();
    const entityIds: string[] = [];
    const endpointIds: string[] = [];
    const createEndpoint = async (suffix: string) => {
      const [entity] = await testDb
        .insert(entities)
        .values({
          entityType: "publisher",
          canonicalName: `Cross Channel ${suffix} ${testId}`,
        })
        .returning({ id: entities.id });
      entityIds.push(entity.id);
      const [endpoint] = await testDb
        .insert(sourceEndpoints)
        .values({
          ownerEntityId: entity.id,
          platform: "web",
          endpointType: "rss_atom",
          url: `https://cross-${suffix}-${testId}.example/feed.xml`,
        })
        .returning({ id: sourceEndpoints.id });
      endpointIds.push(endpoint.id);
      return endpoint.id;
    };
    const firstEndpoint = await createEndpoint("a");
    const secondEndpoint = await createEndpoint("b");
    const sharedUrl = `https://shared-${testId}.example/article`;
    const ingest = async (endpointId: string, title: string) => {
      const [run] = await testDb
        .insert(ingestionRuns)
        .values({ endpointId, extractionVersion: "rss-atom-v2" })
        .returning({ id: ingestionRuns.id });
      return testDb.transaction((transaction) =>
        persistFeedItems(transaction, {
          endpointId,
          ingestionRunId: run.id,
          feedUrl: "https://cross.example/feed.xml",
          items: [
            {
              title,
              link: sharedUrl,
              guid: `shared-${testId}`,
              publishedAt: "2026-04-03T08:00:00.000Z",
            },
          ],
          rejectedEntries: 0,
          collectedAt: new Date("2026-04-03T09:00:00.000Z"),
          extractionVersion: "rss-atom-v2",
          policyReviewId: null,
          approvedMetadataFields,
          actorLabel: "integration-test",
          actorUserId: null,
        }),
      );
    };

    try {
      expect(
        await ingest(firstEndpoint, "Original ferry report"),
      ).toMatchObject({
        created: 1,
      });
      expect(
        await ingest(secondEndpoint, "Syndicated ferry report headline"),
      ).toMatchObject({ created: 0 });

      const records = await testDb
        .select()
        .from(contentItems)
        .where(eq(contentItems.canonicalUrl, sharedUrl));
      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({
        endpointId: firstEndpoint,
        title: "Original ferry report",
      });

      const decisions = await testDb
        .select()
        .from(ingestionDuplicateDecisions)
        .where(eq(ingestionDuplicateDecisions.endpointId, secondEndpoint));
      expect(decisions).toHaveLength(1);
      expect(decisions[0]).toMatchObject({
        decision: "same_canonical_article",
        contentItemId: records[0].id,
      });
      expect(decisions[0].rationale).toContain("another ingestion channel");
    } finally {
      for (const endpointId of endpointIds) {
        await testDb
          .delete(ingestionDuplicateDecisions)
          .where(eq(ingestionDuplicateDecisions.endpointId, endpointId));
        await testDb
          .delete(ingestionRuns)
          .where(eq(ingestionRuns.endpointId, endpointId));
      }
      const itemIds = (
        await testDb
          .select({ id: contentItems.id })
          .from(contentItems)
          .where(inArray(contentItems.endpointId, endpointIds))
      ).map((row) => row.id);
      if (itemIds.length) {
        const storyIds = [
          ...new Set(
            (
              await testDb
                .select({ id: storyClusterItems.storyClusterId })
                .from(storyClusterItems)
                .where(inArray(storyClusterItems.contentItemId, itemIds))
            ).map((row) => row.id),
          ),
        ];
        await testDb
          .delete(storyClusterItems)
          .where(inArray(storyClusterItems.contentItemId, itemIds));
        for (const storyId of storyIds) {
          await testDb
            .delete(storyClusters)
            .where(eq(storyClusters.id, storyId));
        }
        await testDb
          .delete(contentItems)
          .where(inArray(contentItems.id, itemIds));
      }
      for (const endpointId of endpointIds) {
        await testDb
          .delete(sourceEndpoints)
          .where(eq(sourceEndpoints.id, endpointId));
      }
      for (const entityId of entityIds) {
        await testDb.delete(entities).where(eq(entities.id, entityId));
      }
    }
  });
});

afterAll(async () => {
  await client?.end();
});
