import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { normalizeSourceName } from "@/modules/source-directory/csv";
import { importSourceDirectory } from "@/modules/source-directory/importer";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  entities,
  entitySourceRoles,
  sourceDirectoryEntries,
  sourceDirectoryImportRuns,
  sourceEndpoints,
} from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

function csvFor(input: { firstNotes: string }) {
  return [
    "Name,Type,Coverage / focus,Website,RSS / feed URL,Feed status,Social presence / notes,Verification note,Notes",
    `Integration Source ${testId},Regional / investigative,Local,,https://integration-${testId}.example/feed.xml,Feedspot-listed (not tested),,Candidate only,${input.firstNotes}`,
    `Integration Agency ${testId},Official data agency,,,,,,,`,
  ].join("\n");
}

const testId = randomUUID();

integrationDescribe("source directory database import", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("is idempotent, retains feedless entries, and preserves reviewed records", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const firstCsv = csvFor({ firstNotes: "Initial import note" });
    const changedCsv = csvFor({ firstNotes: "Updated import note" });
    const firstSourceName = `Integration Source ${testId}`;
    const normalizedName = normalizeSourceName(firstSourceName);
    const runIds: string[] = [];
    let entityId: string | null = null;
    let endpointId: string | null = null;

    try {
      const first = await importSourceDirectory(
        firstCsv,
        { userId: null, ipHash: null },
        testDb,
      );
      runIds.push(first.runId);
      expect(first.insertedRecords).toBe(2);
      expect(first.rejectedRecords).toBe(0);

      const second = await importSourceDirectory(
        firstCsv,
        { userId: null, ipHash: null },
        testDb,
      );
      runIds.push(second.runId);
      expect(second.insertedRecords).toBe(0);
      expect(second.updatedRecords).toBe(0);
      expect(second.skippedRecords).toBe(2);

      const [entry] = await testDb
        .select()
        .from(sourceDirectoryEntries)
        .where(eq(sourceDirectoryEntries.stableKey, normalizedName));
      if (!entry) throw new Error("Imported integration source is missing");
      entityId = entry.entityId;
      endpointId = entry.endpointId;
      if (!endpointId)
        throw new Error("Candidate feed endpoint was not linked");
      const [initialEndpoint] = await testDb
        .select()
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.id, endpointId));
      expect(initialEndpoint).toMatchObject({
        status: "inactive",
        validationStatus: "unvalidated",
        termsReviewed: false,
        feedVerificationStatus: "third_party_listed_not_tested",
      });

      const [feedlessEntry] = await testDb
        .select()
        .from(sourceDirectoryEntries)
        .where(
          eq(
            sourceDirectoryEntries.stableKey,
            normalizeSourceName(`Integration Agency ${testId}`),
          ),
        );
      expect(feedlessEntry).toMatchObject({
        displayName: `Integration Agency ${testId}`,
        endpointId: null,
      });

      await testDb
        .update(entities)
        .set({
          canonicalName: `Human-reviewed source ${testId}`,
          metadata: { reviewed: true },
        })
        .where(eq(entities.id, entityId));
      await testDb
        .update(sourceEndpoints)
        .set({
          status: "active",
          validationStatus: "validated",
          termsReviewed: true,
        })
        .where(eq(sourceEndpoints.id, endpointId));
      await testDb
        .update(entitySourceRoles)
        .set({
          reviewStatus: "reviewed",
          rationale: "Human review retained across import.",
          evidenceReferences: [
            {
              sourceUrl: "https://example.test/reviewed-source",
              note: "Integration-test reference.",
            },
          ],
        })
        .where(eq(entitySourceRoles.entityId, entityId));

      const changed = await importSourceDirectory(
        changedCsv,
        { userId: null, ipHash: null },
        testDb,
      );
      runIds.push(changed.runId);
      expect(changed.insertedRecords).toBe(0);
      expect(changed.updatedRecords).toBe(1);
      expect(changed.skippedRecords).toBe(1);

      const [updatedEntity] = await testDb
        .select()
        .from(entities)
        .where(eq(entities.id, entityId));
      expect(updatedEntity).toMatchObject({
        canonicalName: `Human-reviewed source ${testId}`,
        metadata: { reviewed: true },
      });

      const [updatedEndpoint] = await testDb
        .select()
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.id, endpointId));
      expect(updatedEndpoint).toMatchObject({
        status: "active",
        validationStatus: "validated",
        termsReviewed: true,
      });

      const reviewedRoles = await testDb
        .select()
        .from(entitySourceRoles)
        .where(eq(entitySourceRoles.entityId, entityId));
      expect(reviewedRoles).toHaveLength(2);
      expect(
        reviewedRoles.every((role) => role.reviewStatus === "reviewed"),
      ).toBe(true);
      expect(reviewedRoles[0].rationale).toBe(
        "Human review retained across import.",
      );
      expect(reviewedRoles[0].evidenceReferences).toEqual([
        {
          sourceUrl: "https://example.test/reviewed-source",
          note: "Integration-test reference.",
        },
      ]);

      const importAudits = await testDb
        .select()
        .from(auditEvents)
        .where(inArray(auditEvents.targetId, runIds));
      expect(importAudits).toHaveLength(3);
      expect(
        importAudits.every(
          (event) => event.metadata.invocationSource === "local_operator",
        ),
      ).toBe(true);
    } finally {
      const directoryEntries = await testDb
        .select({ entityId: sourceDirectoryEntries.entityId })
        .from(sourceDirectoryEntries)
        .where(
          inArray(sourceDirectoryEntries.stableKey, [
            normalizedName,
            normalizeSourceName(`Integration Agency ${testId}`),
          ]),
        );
      const entityIds = new Set<string>();
      if (entityId) entityIds.add(entityId);
      for (const entry of directoryEntries) entityIds.add(entry.entityId);
      if (entityIds.size) {
        await testDb
          .delete(entitySourceRoles)
          .where(inArray(entitySourceRoles.entityId, [...entityIds]));
      }
      await testDb
        .delete(sourceDirectoryEntries)
        .where(
          inArray(sourceDirectoryEntries.stableKey, [
            normalizedName,
            normalizeSourceName(`Integration Agency ${testId}`),
          ]),
        );
      if (entityIds.size) {
        await testDb
          .delete(sourceEndpoints)
          .where(inArray(sourceEndpoints.ownerEntityId, [...entityIds]));
        await testDb
          .delete(entities)
          .where(inArray(entities.id, [...entityIds]));
      }
      if (runIds.length) {
        await testDb
          .delete(auditEvents)
          .where(inArray(auditEvents.targetId, runIds));
        await testDb
          .delete(sourceDirectoryImportRuns)
          .where(inArray(sourceDirectoryImportRuns.id, runIds));
      }
    }
  });
});
