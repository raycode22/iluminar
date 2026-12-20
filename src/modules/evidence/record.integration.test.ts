import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  contentItems,
  entities,
  evidenceItems,
  sourceEndpoints,
} from "@/server/db/schema";
import {
  listEvidenceForContentItem,
  recordEvidence,
  type EvidenceRecordInput,
} from "@/modules/evidence/record";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

async function createContentItem() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [entity] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: `Evidence Test Publisher ${suffix}`,
    })
    .returning();
  const [endpoint] = await testDb
    .insert(sourceEndpoints)
    .values({
      ownerEntityId: entity.id,
      platform: "rss",
      endpointType: "rss_atom",
      url: `https://evidence-test-${suffix}.example/feed.xml`,
    })
    .returning();
  const [article] = await testDb
    .insert(contentItems)
    .values({
      endpointId: endpoint.id,
      canonicalUrl: `https://evidence-test-${suffix}.example/story`,
      title: `Evidence test article ${suffix}`,
      fingerprint: `evidence-test-${suffix}`,
      extractionVersion: "test-v1",
    })
    .returning();
  return { entity, endpoint, article };
}

async function cleanup(input: {
  entityId: string;
  endpointId: string;
  contentItemId: string;
  evidenceIds: string[];
}) {
  if (!testDb) return;
  for (const evidenceId of input.evidenceIds) {
    await testDb
      .delete(auditEvents)
      .where(eq(auditEvents.targetId, evidenceId));
    await testDb.delete(evidenceItems).where(eq(evidenceItems.id, evidenceId));
  }
  await testDb
    .delete(contentItems)
    .where(eq(contentItems.id, input.contentItemId));
  await testDb
    .delete(sourceEndpoints)
    .where(eq(sourceEndpoints.id, input.endpointId));
  await testDb.delete(entities).where(eq(entities.id, input.entityId));
}

integrationDescribe("evidence ledger recording", () => {
  it("records evidence with normalized provenance, audit trail, and review state", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createContentItem();
    const suffix = randomUUID();
    const evidenceIds: string[] = [];
    try {
      const result = await recordEvidence({
        sourceUrl: `https://evidence-test-${suffix}.example/document`,
        contentItemId: graph.article.id,
        sourceEntityId: graph.entity.id,
        evidenceType: "official_record",
        publicationDate: new Date("2026-12-01T00:00:00Z"),
        permittedExcerpt: "Short permitted excerpt.",
        provenance: {
          method: "manual-review",
          collector: "test-suite",
          collectedAt: new Date("2026-12-20T00:00:00Z"),
          note: "extra provenance is preserved",
        },
        independence: "primary_source",
        directness: "direct",
        reviewStatus: "under_review",
        actorLabel: "Test operator",
      });
      evidenceIds.push(result.evidence.id);
      expect(result.created).toBe(true);
      expect(result.evidence).toMatchObject({
        contentItemId: graph.article.id,
        sourceEntityId: graph.entity.id,
        evidenceType: "official_record",
        reviewStatus: "under_review",
        independence: "primary_source",
        directness: "direct",
        actorLabel: "Test operator",
      });
      expect(result.evidence.provenance).toEqual({
        method: "manual-review",
        collector: "test-suite",
        collectedAt: "2026-12-20T00:00:00.000Z",
        note: "extra provenance is preserved",
      });
      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, result.evidence.id));
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: "evidence.recorded",
        targetType: "evidence_item",
      });
      expect(audits[0]?.metadata).toMatchObject({
        actorLabel: "Test operator",
        method: "manual-review",
        collector: "test-suite",
      });
    } finally {
      await cleanup({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
        contentItemId: graph.article.id,
        evidenceIds,
      });
    }
  });

  it("deduplicates the same content item, source URL, and evidence type", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createContentItem();
    const suffix = randomUUID();
    const input: EvidenceRecordInput = {
      sourceUrl: `https://evidence-test-${suffix}.example/repeat`,
      contentItemId: graph.article.id,
      evidenceType: "independent_reporting",
      provenance: {
        method: "manual-review",
        collector: "test-suite",
        collectedAt: new Date(),
      },
    };
    const evidenceIds: string[] = [];
    try {
      const first = await recordEvidence(input);
      evidenceIds.push(first.evidence.id);
      const second = await recordEvidence(input);
      expect(second.created).toBe(false);
      expect(second.evidence.id).toBe(first.evidence.id);
      const rows = await testDb
        .select()
        .from(evidenceItems)
        .where(
          and(
            eq(evidenceItems.contentItemId, graph.article.id),
            eq(evidenceItems.sourceUrl, input.sourceUrl),
          ),
        );
      expect(rows).toHaveLength(1);
    } finally {
      await cleanup({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
        contentItemId: graph.article.id,
        evidenceIds,
      });
    }
  });

  it("keeps history append-only when the evidence type differs", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createContentItem();
    const suffix = randomUUID();
    const base: EvidenceRecordInput = {
      sourceUrl: `https://evidence-test-${suffix}.example/history`,
      contentItemId: graph.article.id,
      evidenceType: "independent_reporting",
      provenance: {
        method: "manual-review",
        collector: "test-suite",
        collectedAt: new Date(),
      },
    };
    const evidenceIds: string[] = [];
    try {
      const first = await recordEvidence(base);
      evidenceIds.push(first.evidence.id);
      const [before] = await testDb
        .select()
        .from(evidenceItems)
        .where(eq(evidenceItems.id, first.evidence.id));
      const second = await recordEvidence({
        ...base,
        evidenceType: "expert_commentary",
      });
      evidenceIds.push(second.evidence.id);
      expect(second.created).toBe(true);
      expect(second.evidence.id).not.toBe(first.evidence.id);
      const [after] = await testDb
        .select()
        .from(evidenceItems)
        .where(eq(evidenceItems.id, first.evidence.id));
      expect(after).toEqual(before);
      const replay = await recordEvidence(base);
      expect(replay.created).toBe(false);
      expect(replay.evidence.id).toBe(first.evidence.id);
    } finally {
      await cleanup({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
        contentItemId: graph.article.id,
        evidenceIds,
      });
    }
  });

  it("rejects credentialed URLs, unsupported schemes, missing provenance, and unknown references", async () => {
    const graph = await createContentItem();
    const suffix = randomUUID();
    const base: EvidenceRecordInput = {
      sourceUrl: `https://evidence-test-${suffix}.example/valid`,
      contentItemId: graph.article.id,
      evidenceType: "official_record",
      provenance: {
        method: "manual-review",
        collector: "test-suite",
        collectedAt: new Date(),
      },
    };
    try {
      await expect(
        recordEvidence({
          ...base,
          sourceUrl: `https://user:secret@evidence-test-${suffix}.example/x`,
        }),
      ).rejects.toThrow(/credentials/i);
      await expect(
        recordEvidence({
          ...base,
          sourceUrl: `ftp://evidence-test-${suffix}.example/x`,
        }),
      ).rejects.toThrow(/HTTP or HTTPS/i);
      await expect(
        recordEvidence({
          ...base,
          provenance: {
            method: "manual-review",
            collectedAt: new Date(),
          } as never,
        }),
      ).rejects.toThrow();
      await expect(
        recordEvidence({ ...base, contentItemId: randomUUID() }),
      ).rejects.toThrow(/Content item was not found/i);
      await expect(
        recordEvidence({ ...base, sourceEntityId: randomUUID() }),
      ).rejects.toThrow(/Source entity was not found/i);
      await expect(
        recordEvidence({ ...base, evidenceType: "   " }),
      ).rejects.toThrow();
    } finally {
      await cleanup({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
        contentItemId: graph.article.id,
        evidenceIds: [],
      });
    }
  });

  it("lists an explicit projection ordered by recency", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createContentItem();
    const suffix = randomUUID();
    const evidenceIds: string[] = [];
    try {
      const first = await recordEvidence({
        sourceUrl: `https://evidence-test-${suffix}.example/one`,
        contentItemId: graph.article.id,
        evidenceType: "official_record",
        provenance: {
          method: "manual-review",
          collector: "test-suite",
          collectedAt: new Date(),
        },
        reviewStatus: "reviewed",
      });
      evidenceIds.push(first.evidence.id);
      const second = await recordEvidence({
        sourceUrl: `https://evidence-test-${suffix}.example/two`,
        contentItemId: graph.article.id,
        evidenceType: "research_publication",
        provenance: {
          method: "manual-review",
          collector: "test-suite",
          collectedAt: new Date(),
        },
      });
      evidenceIds.push(second.evidence.id);
      const rows = await listEvidenceForContentItem(graph.article.id, 10);
      expect(rows).toHaveLength(2);
      expect(rows.map((row) => row.id)).toEqual([
        second.evidence.id,
        first.evidence.id,
      ]);
      expect(rows[1]).toMatchObject({
        id: first.evidence.id,
        evidenceType: "official_record",
        reviewStatus: "reviewed",
        contentItemId: graph.article.id,
      });
      expect(rows[1]?.provenance.collector).toBe("test-suite");
    } finally {
      await cleanup({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
        contentItemId: graph.article.id,
        evidenceIds,
      });
    }
  });
});

afterAll(async () => {
  await client?.end();
});
