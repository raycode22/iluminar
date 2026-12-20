import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  claimEvidence,
  claims,
  contentItems,
  entities,
  evidenceItems,
  sourceEndpoints,
} from "@/server/db/schema";
import {
  linkClaimEvidence,
  listClaimsForContentItem,
  recordClaim,
} from "@/modules/claims/record";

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
      canonicalName: `Claim Test Publisher ${suffix}`,
    })
    .returning();
  const [endpoint] = await testDb
    .insert(sourceEndpoints)
    .values({
      ownerEntityId: entity.id,
      platform: "rss",
      endpointType: "rss_atom",
      url: `https://claim-test-${suffix}.example/feed.xml`,
    })
    .returning();
  const [article] = await testDb
    .insert(contentItems)
    .values({
      endpointId: endpoint.id,
      canonicalUrl: `https://claim-test-${suffix}.example/story`,
      title: `Claim test article ${suffix}`,
      fingerprint: `claim-test-${suffix}`,
      extractionVersion: "test-v1",
    })
    .returning();
  return { entity, endpoint, article };
}

async function createEvidence(contentItemId: string) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [evidence] = await testDb
    .insert(evidenceItems)
    .values({
      sourceUrl: `https://claim-test-${suffix}.example/evidence`,
      contentItemId,
      evidenceType: "official_record",
      provenance: {
        method: "test",
        collector: "test-suite",
        collectedAt: new Date().toISOString(),
      },
    })
    .returning();
  return evidence;
}

async function cleanup(input: {
  entityId: string;
  endpointId: string;
  contentItemId: string;
  claimIds: string[];
  evidenceIds: string[];
}) {
  if (!testDb) return;
  for (const claimId of input.claimIds) {
    await testDb.delete(auditEvents).where(eq(auditEvents.targetId, claimId));
  }
  for (const claimId of input.claimIds) {
    await testDb
      .delete(claimEvidence)
      .where(eq(claimEvidence.claimId, claimId));
    await testDb.delete(claims).where(eq(claims.id, claimId));
  }
  for (const evidenceId of input.evidenceIds) {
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

const claimText =
  "The ferry terminal was closed after inspectors found structural damage.";

integrationDescribe("claim recording", () => {
  it("records a claim with an audit event and typed summary", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createContentItem();
    const claimIds: string[] = [];
    try {
      const result = await recordClaim({
        normalizedClaim: claimText,
        sourceContentItemId: graph.article.id,
        claimSpan: "terminal was closed",
        scope: "local transport",
        methodVersion: "claim-method-v1",
        reviewStatus: "under_review",
        actorLabel: "Test operator",
      });
      claimIds.push(result.claim.id);
      expect(result.created).toBe(true);
      expect(result.claim).toMatchObject({
        normalizedClaim: claimText,
        sourceContentItemId: graph.article.id,
        claimSpan: "terminal was closed",
        scope: "local transport",
        methodVersion: "claim-method-v1",
        reviewStatus: "under_review",
        actorLabel: "Test operator",
      });
      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, result.claim.id));
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: "claim.recorded",
        targetType: "claim",
      });
      expect(audits[0]?.metadata).toMatchObject({
        actorLabel: "Test operator",
        methodVersion: "claim-method-v1",
      });
    } finally {
      await cleanup({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
        contentItemId: graph.article.id,
        claimIds,
        evidenceIds: [],
      });
    }
  });

  it("replays the same claim idempotently and keeps other claims distinct", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const first = await createContentItem();
    const second = await createContentItem();
    const claimIds: string[] = [];
    try {
      const input = {
        normalizedClaim: claimText,
        sourceContentItemId: first.article.id,
        methodVersion: "claim-method-v1",
      };
      const created = await recordClaim(input);
      claimIds.push(created.claim.id);
      const replay = await recordClaim(input);
      expect(replay.created).toBe(false);
      expect(replay.claim.id).toBe(created.claim.id);
      const otherItem = await recordClaim({
        ...input,
        sourceContentItemId: second.article.id,
      });
      claimIds.push(otherItem.claim.id);
      expect(otherItem.created).toBe(true);
      expect(otherItem.claim.id).not.toBe(created.claim.id);
      const differentClaim = await recordClaim({
        ...input,
        normalizedClaim:
          "A different claim about the same content item for testing.",
      });
      claimIds.push(differentClaim.claim.id);
      expect(differentClaim.created).toBe(true);
      const rows = await testDb
        .select()
        .from(claims)
        .where(eq(claims.sourceContentItemId, first.article.id));
      expect(rows).toHaveLength(2);
    } finally {
      await cleanup({
        entityId: first.entity.id,
        endpointId: first.endpoint.id,
        contentItemId: first.article.id,
        claimIds,
        evidenceIds: [],
      });
      await cleanup({
        entityId: second.entity.id,
        endpointId: second.endpoint.id,
        contentItemId: second.article.id,
        claimIds: [],
        evidenceIds: [],
      });
    }
  });

  it("validates claim text, method version, and the source article", async () => {
    const graph = await createContentItem();
    try {
      await expect(
        recordClaim({
          normalizedClaim: "too short",
          methodVersion: "claim-method-v1",
        }),
      ).rejects.toThrow();
      await expect(
        recordClaim({
          normalizedClaim: claimText,
          methodVersion: " ",
        }),
      ).rejects.toThrow();
      await expect(
        recordClaim({
          normalizedClaim: claimText,
          sourceContentItemId: randomUUID(),
          methodVersion: "claim-method-v1",
        }),
      ).rejects.toThrow(/Source content item was not found/i);
    } finally {
      await cleanup({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
        contentItemId: graph.article.id,
        claimIds: [],
        evidenceIds: [],
      });
    }
  });

  it("links evidence once and never replaces a prior link", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createContentItem();
    const evidence = await createEvidence(graph.article.id);
    const claimIds: string[] = [];
    try {
      const { claim } = await recordClaim({
        normalizedClaim: claimText,
        sourceContentItemId: graph.article.id,
        methodVersion: "claim-method-v1",
      });
      claimIds.push(claim.id);
      const link = await linkClaimEvidence({
        claimId: claim.id,
        evidenceItemId: evidence.id,
        relation: "supports",
        rationale: "The official record confirms the terminal closure.",
        confidence: 80,
        actorLabel: "Test operator",
      });
      expect(link).toMatchObject({
        claimId: claim.id,
        evidenceItemId: evidence.id,
        relation: "supports",
        confidence: 80,
      });
      await expect(
        linkClaimEvidence({
          claimId: claim.id,
          evidenceItemId: evidence.id,
          relation: "contradicts",
          rationale: "Attempting to replace the existing relation.",
        }),
      ).rejects.toThrow(/already linked/i);
      const links = await testDb
        .select()
        .from(claimEvidence)
        .where(
          and(
            eq(claimEvidence.claimId, claim.id),
            eq(claimEvidence.evidenceItemId, evidence.id),
          ),
        );
      expect(links).toHaveLength(1);
      expect(links[0]?.relation).toBe("supports");
      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, claim.id));
      expect(audits.map((audit) => audit.action)).toEqual(
        expect.arrayContaining(["claim.recorded", "claim.evidence_linked"]),
      );
    } finally {
      await cleanup({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
        contentItemId: graph.article.id,
        claimIds,
        evidenceIds: [evidence.id],
      });
    }
  });

  it("rejects invalid relations and unknown claim or evidence references", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createContentItem();
    const evidence = await createEvidence(graph.article.id);
    const claimIds: string[] = [];
    try {
      const { claim } = await recordClaim({
        normalizedClaim: claimText,
        sourceContentItemId: graph.article.id,
        methodVersion: "claim-method-v1",
      });
      claimIds.push(claim.id);
      await expect(
        linkClaimEvidence({
          claimId: claim.id,
          evidenceItemId: evidence.id,
          relation: "bogus" as never,
          rationale: "An invalid relation must be rejected.",
        }),
      ).rejects.toThrow();
      await expect(
        linkClaimEvidence({
          claimId: randomUUID(),
          evidenceItemId: evidence.id,
          relation: "supports",
          rationale: "An unknown claim must be rejected.",
        }),
      ).rejects.toThrow(/Claim was not found/i);
      await expect(
        linkClaimEvidence({
          claimId: claim.id,
          evidenceItemId: randomUUID(),
          relation: "supports",
          rationale: "Unknown evidence must be rejected.",
        }),
      ).rejects.toThrow(/Evidence item was not found/i);
    } finally {
      await cleanup({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
        contentItemId: graph.article.id,
        claimIds,
        evidenceIds: [evidence.id],
      });
    }
  });

  it("lists claims for a content item newest first", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createContentItem();
    const claimIds: string[] = [];
    try {
      const first = await recordClaim({
        normalizedClaim: claimText,
        sourceContentItemId: graph.article.id,
        methodVersion: "claim-method-v1",
      });
      claimIds.push(first.claim.id);
      const second = await recordClaim({
        normalizedClaim:
          "A second claim about the same article for the list projection.",
        sourceContentItemId: graph.article.id,
        methodVersion: "claim-method-v1",
        reviewStatus: "reviewed",
      });
      claimIds.push(second.claim.id);
      const rows = await listClaimsForContentItem(graph.article.id, 10);
      expect(rows).toHaveLength(2);
      expect(rows[0]?.id).toBe(second.claim.id);
      expect(rows[1]?.id).toBe(first.claim.id);
      expect(rows[0]?.reviewStatus).toBe("reviewed");
      expect(rows[0]).toHaveProperty("methodVersion", "claim-method-v1");
      expect(rows[0]).not.toHaveProperty("normalizedClaimHash");
    } finally {
      await cleanup({
        entityId: graph.entity.id,
        endpointId: graph.endpoint.id,
        contentItemId: graph.article.id,
        claimIds,
        evidenceIds: [],
      });
    }
  });
});

afterAll(async () => {
  await client?.end();
});
