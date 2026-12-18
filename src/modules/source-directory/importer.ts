import { createHash } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import type { SourceDirectoryCsvRecord } from "@/modules/source-directory/csv";
import {
  normalizeCandidateEndpointUrl,
  normalizeSourceName,
  parseSourceDirectoryCsv,
} from "@/modules/source-directory/csv";
import { suggestSourceRoles } from "@/modules/sources/taxonomy";
import { db } from "@/server/db";
import {
  auditEvents,
  entities,
  entitySourceRoles,
  sourceDirectoryEntries,
  sourceDirectoryImportRuns,
  sourceEndpoints,
} from "@/server/db/schema";

export const sourceDirectoryFilename =
  "Philippine News Sources Directory - Directory.csv";

function sameSnapshot(
  existing: typeof sourceDirectoryEntries.$inferSelect,
  record: SourceDirectoryCsvRecord,
  normalizedName: string,
): boolean {
  return (
    existing.normalizedName === normalizedName &&
    existing.displayName === record.name &&
    existing.sourceType === (record.sourceType || null) &&
    existing.coverageFocus === (record.coverageFocus || null) &&
    existing.websiteUrl === (record.websiteUrl || null) &&
    existing.candidateFeedUrl === (record.feedUrl || null) &&
    existing.feedStatusClaim === (record.feedStatus || null) &&
    existing.socialPresenceNotes === (record.socialNotes || null) &&
    existing.verificationNotes === (record.verificationNote || null) &&
    existing.notes === (record.notes || null) &&
    JSON.stringify(existing.rawHeaders) === JSON.stringify(record.rawHeaders) &&
    JSON.stringify(existing.rawCells) === JSON.stringify(record.rawCells)
  );
}

function candidateFeedState(claim: string) {
  return /feedspot[\s-]*listed/i.test(claim)
    ? ("third_party_listed_not_tested" as const)
    : ("not_checked" as const);
}

export async function importSourceDirectory(
  csv: string,
  actor: { userId: string | null; ipHash: string | null },
  database: typeof db = db,
) {
  const parsed = parseSourceDirectoryCsv(csv);
  const sourceSha256 = createHash("sha256").update(csv).digest("hex");

  return database.transaction(async (tx) => {
    const [run] = await tx
      .insert(sourceDirectoryImportRuns)
      .values({
        sourceFilename: sourceDirectoryFilename,
        sourceSha256,
        requestedByUserId: actor.userId,
        status: "running",
        parsedRows: parsed.parsedRows,
        blankRows: parsed.blankRows,
        namedRecords: parsed.records.length,
        rejectedRecords: parsed.rejectedRows.length,
      })
      .returning();

    const stableKeys = parsed.records.map((record) =>
      normalizeSourceName(record.name),
    );
    const [existingEntries, existingEntities] = await Promise.all([
      stableKeys.length
        ? tx
            .select()
            .from(sourceDirectoryEntries)
            .where(inArray(sourceDirectoryEntries.stableKey, stableKeys))
        : Promise.resolve([]),
      stableKeys.length
        ? tx
            .select({
              id: entities.id,
              canonicalName: entities.canonicalName,
            })
            .from(entities)
            .where(
              sql`lower(regexp_replace(btrim(${entities.canonicalName}), '\\s+', ' ', 'g')) IN (${sql.join(
                stableKeys.map((key) => sql`${key}`),
                sql`, `,
              )})`,
            )
        : Promise.resolve([]),
    ]);

    const entriesByKey = new Map(
      existingEntries.map((entry) => [entry.stableKey, entry]),
    );
    const entitiesByKey = new Map(
      existingEntities.map((entity) => [
        normalizeSourceName(entity.canonicalName),
        entity.id,
      ]),
    );
    const candidateUrls = parsed.records.flatMap((record) => {
      if (!record.feedUrl.trim()) return [];
      try {
        return [normalizeCandidateEndpointUrl(record.feedUrl)];
      } catch {
        return [];
      }
    });
    const existingEndpoints = candidateUrls.length
      ? await tx
          .select()
          .from(sourceEndpoints)
          .where(inArray(sourceEndpoints.url, [...new Set(candidateUrls)]))
      : [];
    const endpointsByUrl = new Map(
      existingEndpoints.map((endpoint) => [
        endpoint.url,
        { id: endpoint.id, ownerEntityId: endpoint.ownerEntityId },
      ]),
    );

    let insertedRecords = 0;
    let updatedRecords = 0;
    let skippedRecords = 0;
    let rejectedFeedEndpoints = 0;
    const suggestedRoleCounts: Record<string, number> = {};
    const endpointConflicts: string[] = [];

    for (const [index, record] of parsed.records.entries()) {
      const stableKey = stableKeys[index];
      const existingEntry = entriesByKey.get(stableKey);
      let candidateUrl: string | null = null;
      if (record.feedUrl.trim()) {
        try {
          candidateUrl = normalizeCandidateEndpointUrl(record.feedUrl);
        } catch {
          rejectedFeedEndpoints += 1;
        }
      }

      let entityId = existingEntry?.entityId ?? entitiesByKey.get(stableKey);
      if (!entityId) {
        const [entity] = await tx
          .insert(entities)
          .values({
            entityType: "organization",
            canonicalName: record.name,
            metadata: { sourceDirectoryImported: true },
          })
          .onConflictDoNothing({ target: entities.canonicalName })
          .returning({ id: entities.id });
        if (entity) {
          entityId = entity.id;
        } else {
          const [existingEntity] = await tx
            .select({ id: entities.id })
            .from(entities)
            .where(eq(entities.canonicalName, record.name))
            .limit(1);
          entityId = existingEntity?.id;
        }
      }
      if (!entityId) {
        throw new Error(`Could not resolve source entity for ${record.name}`);
      }

      let endpointId: string | null = null;
      if (candidateUrl) {
        const existingEndpoint = endpointsByUrl.get(candidateUrl);
        if (existingEndpoint) {
          if (existingEndpoint.ownerEntityId === entityId) {
            endpointId = existingEndpoint.id;
          } else {
            rejectedFeedEndpoints += 1;
            endpointConflicts.push(record.name);
          }
        } else {
          const [endpoint] = await tx
            .insert(sourceEndpoints)
            .values({
              ownerEntityId: entityId,
              platform: "web",
              endpointType: "rss_atom",
              url: candidateUrl,
              feedFormat: "rss_atom",
              feedVerificationStatus: candidateFeedState(record.feedStatus),
              status: "inactive",
              deactivatedAt: new Date(),
              termsReviewed: false,
              validationStatus: "unvalidated",
              metadata: { sourceDirectoryCandidate: true },
            })
            .onConflictDoNothing({ target: sourceEndpoints.url })
            .returning({ id: sourceEndpoints.id });
          if (endpoint) {
            endpointId = endpoint.id;
            endpointsByUrl.set(candidateUrl, {
              id: endpoint.id,
              ownerEntityId: entityId,
            });
          } else {
            const [conflictingEndpoint] = await tx
              .select()
              .from(sourceEndpoints)
              .where(eq(sourceEndpoints.url, candidateUrl))
              .limit(1);
            if (conflictingEndpoint?.ownerEntityId === entityId) {
              endpointId = conflictingEndpoint.id;
              endpointsByUrl.set(candidateUrl, {
                id: conflictingEndpoint.id,
                ownerEntityId: conflictingEndpoint.ownerEntityId,
              });
            } else {
              rejectedFeedEndpoints += 1;
              endpointConflicts.push(record.name);
            }
          }
        }
      }

      const values = {
        stableKey,
        entityId,
        endpointId,
        lastImportRunId: run.id,
        rowNumber: record.rowNumber,
        displayName: record.name,
        sourceType: record.sourceType || null,
        coverageFocus: record.coverageFocus || null,
        websiteUrl: record.websiteUrl || null,
        candidateFeedUrl: record.feedUrl || null,
        feedStatusClaim: record.feedStatus || null,
        socialPresenceNotes: record.socialNotes || null,
        verificationNotes: record.verificationNote || null,
        notes: record.notes || null,
        rawHeaders: record.rawHeaders,
        rawCells: record.rawCells,
        normalizedName: stableKey,
        updatedAt: new Date(),
      };

      let entryId = existingEntry?.id;
      if (existingEntry) {
        if (sameSnapshot(existingEntry, record, stableKey)) {
          skippedRecords += 1;
          await tx
            .update(sourceDirectoryEntries)
            .set({
              lastImportRunId: run.id,
              rowNumber: record.rowNumber,
              endpointId,
              updatedAt: new Date(),
            })
            .where(eq(sourceDirectoryEntries.id, existingEntry.id));
        } else {
          updatedRecords += 1;
          const [updatedEntry] = await tx
            .update(sourceDirectoryEntries)
            .set(values)
            .where(eq(sourceDirectoryEntries.id, existingEntry.id))
            .returning({ id: sourceDirectoryEntries.id });
          entryId = updatedEntry.id;
        }
      } else {
        insertedRecords += 1;
        const [entry] = await tx
          .insert(sourceDirectoryEntries)
          .values(values)
          .returning({ id: sourceDirectoryEntries.id });
        entryId = entry.id;
      }
      if (!entryId) throw new Error("Source directory entry was not persisted");

      for (const role of suggestSourceRoles(record.sourceType)) {
        suggestedRoleCounts[role] = (suggestedRoleCounts[role] ?? 0) + 1;
        await tx
          .insert(entitySourceRoles)
          .values({
            entityId,
            role,
            reviewStatus: "suggested",
            rationale:
              "Suggested from the source directory Type field; not independently verified.",
            sourceDirectoryEntryId: entryId,
          })
          .onConflictDoNothing({
            target: [entitySourceRoles.entityId, entitySourceRoles.role],
          });
      }
    }

    const report = {
      missingFields: parsed.missingFields,
      typeCounts: parsed.typeCounts,
      feedStatusCounts: parsed.feedStatusCounts,
      suggestedRoleCounts,
      websiteCount: parsed.records.filter((record) => record.websiteUrl.trim())
        .length,
      candidateFeedCount: parsed.records.filter((record) =>
        record.feedUrl.trim(),
      ).length,
      rejectedFeedEndpoints,
      endpointConflicts,
      parserRejections: parsed.rejectedRows,
      verificationStatusCounts: {
        notChecked: parsed.records.filter(
          (record) =>
            record.feedUrl.trim() &&
            candidateFeedState(record.feedStatus) === "not_checked",
        ).length,
        thirdPartyListedNotTested: parsed.records.filter(
          (record) =>
            record.feedUrl.trim() &&
            candidateFeedState(record.feedStatus) ===
              "third_party_listed_not_tested",
        ).length,
      },
    };

    await tx
      .update(sourceDirectoryImportRuns)
      .set({
        status: "completed",
        insertedRecords,
        updatedRecords,
        skippedRecords,
        rejectedRecords: parsed.rejectedRows.length,
        report,
      })
      .where(eq(sourceDirectoryImportRuns.id, run.id));
    await tx.insert(auditEvents).values({
      actorUserId: actor.userId,
      action: "source_directory.import",
      targetType: "source_directory_import_run",
      targetId: run.id,
      metadata: {
        invocationSource: actor.userId
          ? "authenticated_user"
          : "local_operator",
        insertedRecords,
        updatedRecords,
        skippedRecords,
        rejectedRecords: parsed.rejectedRows.length,
        rejectedFeedEndpoints,
      },
      ipHash: actor.ipHash,
    });

    return {
      runId: run.id,
      sourceFilename: sourceDirectoryFilename,
      sourceSha256,
      parsedRows: parsed.parsedRows,
      blankRows: parsed.blankRows,
      namedRecords: parsed.records.length,
      insertedRecords,
      updatedRecords,
      skippedRecords,
      rejectedRecords: parsed.rejectedRows.length,
      rejectedFeedEndpoints,
      report,
    };
  });
}
