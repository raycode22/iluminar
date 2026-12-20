import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  claimAssessmentEvidence,
  claimAssessments,
  claimEvidence,
  claims,
  contentItems,
  entities,
  evidenceItems,
  methodologyVersions,
  sourceEndpoints,
} from "@/server/db/schema";
import {
  listAssessmentsForClaim,
  listClaimsWithAssessmentState,
  recordClaimAssessment,
} from "@/modules/claims/assess";
import { recordClaim } from "@/modules/claims/record";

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
      canonicalName: `Assessment Test Publisher ${suffix}`,
    })
    .returning();
  const [endpoint] = await testDb
    .insert(sourceEndpoints)
    .values({
      ownerEntityId: entity.id,
      platform: "rss",
      endpointType: "rss_atom",
      url: `https://assessment-test-${suffix}.example/feed.xml`,
    })
    .returning();
  const [article] = await testDb
    .insert(contentItems)
    .values({
      endpointId: endpoint.id,
      canonicalUrl: `https://assessment-test-${suffix}.example/story`,
      title: `Assessment test article ${suffix}`,
      fingerprint: `assessment-test-${suffix}`,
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
      sourceUrl: `https://assessment-test-${suffix}.example/evidence`,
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

async function createMethodology() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [methodology] = await testDb
    .insert(methodologyVersions)
    .values({
      name: `claim-assessment-test-${suffix}`,
      version: "v1",
      effectiveAt: new Date(),
      changeRationale: "Test-only methodology version",
    })
    .returning();
  return methodology;
}

async function cleanup(input: {
  entityId: string;
  endpointId: string;
  contentItemId: string;
  claimIds: string[];
  evidenceIds: string[];
  methodologyIds: string[];
}) {
  if (!testDb) return;
  for (const claimId of input.claimIds) {
    await testDb.delete(auditEvents).where(eq(auditEvents.targetId, claimId));
    await testDb.delete(claims).where(eq(claims.id, claimId));
  }
  for (const evidenceId of input.evidenceIds) {
    await testDb.delete(evidenceItems).where(eq(evidenceItems.id, evidenceId));
  }
  for (const methodologyId of input.methodologyIds) {
    await testDb
      .delete(methodologyVersions)
      .where(eq(methodologyVersions.id, methodologyId));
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
const assessmentRationale =
  "The official inspection record directly supports the reported closure.";

async function setup() {
  const graph = await createContentItem();
  const evidence = await createEvidence(graph.article.id);
  const methodology = await createMethodology();
  const { claim } = await recordClaim({
    normalizedClaim: claimText,
    sourceContentItemId: graph.article.id,
    methodVersion: "claim-method-v1",
  });
  return {
    graph,
    evidence,
    methodology,
    claim,
    ids: {
      entityId: graph.entity.id,
      endpointId: graph.endpoint.id,
      contentItemId: graph.article.id,
      claimIds: [claim.id],
      evidenceIds: [evidence.id],
      methodologyIds: [methodology.id],
    },
  };
}

integrationDescribe("claim assessment recording", () => {
  it("records an assessment, reuses claim evidence, and writes an audit trail", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await setup();
    try {
      const assessment = await recordClaimAssessment({
        claimId: fixture.claim.id,
        outcome: "supported",
        rationale: assessmentRationale,
        methodologyVersionId: fixture.methodology.id,
        reviewerLabel: "Test reviewer",
        evidenceLinks: [
          {
            evidenceItemId: fixture.evidence.id,
            relation: "supports",
            rationale: "The inspection record confirms the closure.",
          },
        ],
      });
      expect(assessment).toMatchObject({
        claimId: fixture.claim.id,
        outcome: "supported",
        reviewStatus: "under_review",
        reviewerLabel: "Test reviewer",
        supersedesAssessmentId: null,
      });
      expect(assessment.evidenceLinks).toEqual([
        {
          evidenceItemId: fixture.evidence.id,
          relation: "supports",
          rationale: "The inspection record confirms the closure.",
          reusedClaimEvidence: false,
        },
      ]);
      expect(
        await testDb
          .select()
          .from(claimEvidence)
          .where(eq(claimEvidence.claimId, fixture.claim.id)),
      ).toHaveLength(1);
      expect(
        await testDb
          .select()
          .from(claimAssessmentEvidence)
          .where(eq(claimAssessmentEvidence.assessmentId, assessment.id)),
      ).toHaveLength(1);
      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, fixture.claim.id));
      expect(
        audits.find((audit) => audit.action === "claim.assessment.recorded")
          ?.metadata,
      ).toMatchObject({
        assessmentId: assessment.id,
        outcome: "supported",
        reviewerLabel: "Test reviewer",
      });
    } finally {
      await cleanup(fixture.ids);
    }
  });

  it("appends a superseding assessment without mutating the prior row", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await setup();
    try {
      const first = await recordClaimAssessment({
        claimId: fixture.claim.id,
        outcome: "unresolved",
        rationale: "The first pass could not resolve the claim.",
        methodologyVersionId: fixture.methodology.id,
        evidenceLinks: [
          {
            evidenceItemId: fixture.evidence.id,
            relation: "qualifies",
            rationale: "The record is conditional.",
          },
        ],
      });
      const [before] = await testDb
        .select()
        .from(claimAssessments)
        .where(eq(claimAssessments.id, first.id));
      const second = await recordClaimAssessment({
        claimId: fixture.claim.id,
        outcome: "supported",
        rationale: assessmentRationale,
        methodologyVersionId: fixture.methodology.id,
        evidenceLinks: [
          {
            evidenceItemId: fixture.evidence.id,
            relation: "supports",
            rationale: "The inspection record confirms the closure.",
          },
        ],
      });
      expect(second.supersedesAssessmentId).toBe(first.id);
      expect(second.evidenceLinks[0]?.reusedClaimEvidence).toBe(true);
      const [after] = await testDb
        .select()
        .from(claimAssessments)
        .where(eq(claimAssessments.id, first.id));
      expect(after).toEqual(before);
      expect(
        await testDb
          .select()
          .from(claimEvidence)
          .where(eq(claimEvidence.claimId, fixture.claim.id)),
      ).toHaveLength(1);
      expect(
        await testDb
          .select()
          .from(claimAssessments)
          .where(eq(claimAssessments.claimId, fixture.claim.id)),
      ).toHaveLength(2);
    } finally {
      await cleanup(fixture.ids);
    }
  });

  it("validates the claim, methodology, evidence, rationale, and links", async () => {
    const fixture = await setup();
    try {
      const valid = {
        claimId: fixture.claim.id,
        outcome: "supported" as const,
        rationale: assessmentRationale,
        methodologyVersionId: fixture.methodology.id,
        evidenceLinks: [
          {
            evidenceItemId: fixture.evidence.id,
            relation: "supports" as const,
            rationale: "The inspection record confirms the closure.",
          },
        ],
      };
      await expect(
        recordClaimAssessment({ ...valid, claimId: randomUUID() }),
      ).rejects.toThrow(/Claim was not found/i);
      await expect(
        recordClaimAssessment({ ...valid, methodologyVersionId: randomUUID() }),
      ).rejects.toThrow(/Methodology version was not found/i);
      await expect(
        recordClaimAssessment({
          ...valid,
          evidenceLinks: [
            {
              ...valid.evidenceLinks[0]!,
              evidenceItemId: randomUUID(),
            },
          ],
        }),
      ).rejects.toThrow(/evidence records do not exist/i);
      await expect(
        recordClaimAssessment({ ...valid, rationale: "short" }),
      ).rejects.toThrow();
      await expect(
        recordClaimAssessment({ ...valid, evidenceLinks: [] }),
      ).rejects.toThrow();
      await expect(
        recordClaimAssessment({
          ...valid,
          evidenceLinks: [valid.evidenceLinks[0]!, valid.evidenceLinks[0]!],
        }),
      ).rejects.toThrow();
    } finally {
      await cleanup(fixture.ids);
    }
  });

  it("lists assessment history and claims with assessment state", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await setup();
    try {
      const assessment = await recordClaimAssessment({
        claimId: fixture.claim.id,
        outcome: "mixed",
        rationale:
          "The record supports parts of the claim and qualifies others.",
        methodologyVersionId: fixture.methodology.id,
        evidenceLinks: [
          {
            evidenceItemId: fixture.evidence.id,
            relation: "qualifies",
            rationale: "The record is conditional.",
          },
        ],
      });
      const history = await listAssessmentsForClaim(fixture.claim.id, 10);
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        id: assessment.id,
        outcome: "mixed",
        evidenceCount: 1,
        reviewStatus: "under_review",
      });
      const states = await listClaimsWithAssessmentState(200);
      const state = states.find((row) => row.id === fixture.claim.id);
      expect(state).toMatchObject({
        assessmentCount: 1,
        latestAssessment: {
          id: assessment.id,
          outcome: "mixed",
          reviewStatus: "under_review",
        },
      });
      expect(state).not.toHaveProperty("normalizedClaimHash");
    } finally {
      await cleanup(fixture.ids);
    }
  });
});

afterAll(async () => {
  await client?.end();
});
