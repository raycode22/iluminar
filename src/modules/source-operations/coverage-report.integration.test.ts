import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  contentItems,
  entities,
  sourceCollectionPolicyReviews,
  sourceEndpoints,
} from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

integrationDescribe("getSourceCoverageReport", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("counts authorized verified sources whether or not they persisted records", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const { getSourceCoverageReport } =
      await import("@/modules/source-operations/coverage-report");
    const suffix = randomUUID();
    const entityIds: string[] = [];
    const endpointIds: string[] = [];
    try {
      for (const [index, records] of [1, 0].entries()) {
        const [entity] = await testDb
          .insert(entities)
          .values({
            entityType: "publisher",
            canonicalName: `Coverage Source ${suffix} ${index}`,
          })
          .returning();
        entityIds.push(entity.id);
        const [endpoint] = await testDb
          .insert(sourceEndpoints)
          .values({
            ownerEntityId: entity.id,
            platform: "rss",
            endpointType: "rss_atom",
            url: `https://source-coverage-${suffix}-${index}.example/feed.xml`,
            status: "active",
            feedVerificationStatus: "live_verified",
          })
          .returning();
        endpointIds.push(endpoint.id);
        await testDb.insert(sourceCollectionPolicyReviews).values({
          sourceEndpointId: endpoint.id,
          termsUrl: `https://source-coverage-${suffix}-${index}.example/terms`,
          reviewedAt: new Date(),
          reviewedByLabel: "Integration test policy review",
          collectionMethod: "rss_metadata_only",
          approvalStatus: "approved",
          authorizationStatus: "authorized_metadata",
        });
        for (let record = 0; record < records; record += 1) {
          await testDb.insert(contentItems).values({
            endpointId: endpoint.id,
            canonicalUrl: `https://source-coverage-${suffix}-${index}.example/story-${record}`,
            title: `Coverage source story ${suffix} ${index} ${record}`,
            fingerprint: `source-coverage-${suffix}-${index}-${record}`,
            extractionVersion: "integration-test-v1",
            acquisitionMethod: "rss_atom",
            collectedAt: new Date(),
          });
        }
      }

      const report = await getSourceCoverageReport({ windowDays: 1 });
      const withRecords = report.sources.find(
        (source) => source.endpointId === endpointIds[0],
      );
      const withoutRecords = report.sources.find(
        (source) => source.endpointId === endpointIds[1],
      );
      expect(withRecords).toMatchObject({
        eligible: true,
        operational: true,
        recordsInWindow: 1,
        lifecycleStage: "monitored",
      });
      expect(withoutRecords).toMatchObject({
        eligible: true,
        operational: false,
        recordsInWindow: 0,
        lifecycleStage: "active",
      });
      expect(report.totals.eligibleSources).toBeGreaterThanOrEqual(2);
      expect(report.totals.operationalSources).toBeGreaterThanOrEqual(1);
      expect(report.window.days).toBe(1);
      expect(report.denominatorPolicy).toContain("remain in the denominator");
      expect(report.providerChannels.keptSeparate).toBe(true);
    } finally {
      if (endpointIds.length) {
        await testDb
          .delete(sourceCollectionPolicyReviews)
          .where(
            inArray(
              sourceCollectionPolicyReviews.sourceEndpointId,
              endpointIds,
            ),
          );
        await testDb
          .delete(contentItems)
          .where(inArray(contentItems.endpointId, endpointIds));
        await testDb
          .delete(sourceEndpoints)
          .where(inArray(sourceEndpoints.id, endpointIds));
      }
      if (entityIds.length) {
        await testDb.delete(entities).where(inArray(entities.id, entityIds));
      }
    }
  });
});
