import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  claimAssessments,
  claims,
  entities,
  evidenceItems,
  methodologyVersions,
  users,
} from "@/server/db/schema";
import { recordClaimAssessment } from "@/modules/claims/assess";
import { linkClaimEvidence, recordClaim } from "@/modules/claims/record";
import {
  listClaimCorrections,
  proposeClaimReassessment,
  summarizeClaimUncertainty,
} from "@/modules/claims/independence";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

afterAll(async () => {
  await client?.end();
});

const claimText =
  "The provincial port reopened after the coast guard cleared the channel.";

async function setup() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [entityA] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: `Independence Test Publisher A ${suffix}`,
    })
    .returning();
  const [entityB] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: `Independence Test Publisher B ${suffix}`,
    })
    .returning();
  const [user] = await testDb
    .insert(users)
    .values({
      email: `independence-actor-${suffix}@example.test`,
      displayName: `Independence Actor ${suffix}`,
      passwordHash: `hash-${suffix}`,
      passwordSalt: `salt-${suffix}`,
      role: "administrator",
    })
    .returning();
  const [methodology] = await testDb
    .insert(methodologyVersions)
    .values({
      name: `independence-methodology-${suffix}`,
      version: "v1",
      effectiveAt: new Date(),
      changeRationale: "Test-only methodology version",
    })
    .returning();
  const { claim } = await recordClaim({
    normalizedClaim: `${claimText} ${suffix}`,
    methodVersion: "claim-method-v1",
    actorLabel: "Test operator",
    initiatedByUserId: user.id,
  });
  return {
    entityA,
    entityB,
    user,
    methodology,
    claim,
    claimIds: [claim.id],
    evidenceIds: [] as string[],
  };
}

async function createEvidence(input: {
  sourceEntityId: string;
  sourceUrl: string;
  provenance?: Record<string, unknown>;
}) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const [evidence] = await testDb
    .insert(evidenceItems)
    .values({
      sourceUrl: input.sourceUrl,
      sourceEntityId: input.sourceEntityId,
      evidenceType: "official_record",
      provenance: input.provenance ?? {
        method: "test",
        collector: "test-suite",
        collectedAt: new Date().toISOString(),
      },
    })
    .returning();
  return evidence;
}

async function cleanup(input: {
  entityIds: string[];
  userId: string;
  methodologyId: string;
  claimIds: string[];
  evidenceIds: string[];
}) {
  if (!testDb) return;
  await testDb
    .delete(auditEvents)
    .where(inArray(auditEvents.actorUserId, [input.userId]));
  if (input.claimIds.length > 0) {
    await testDb
      .delete(auditEvents)
      .where(inArray(auditEvents.targetId, input.claimIds));
    await testDb.delete(claims).where(inArray(claims.id, input.claimIds));
  }
  if (input.evidenceIds.length > 0) {
    await testDb
      .delete(evidenceItems)
      .where(inArray(evidenceItems.id, input.evidenceIds));
  }
  await testDb
    .delete(methodologyVersions)
    .where(eq(methodologyVersions.id, input.methodologyId));
  await testDb.delete(entities).where(inArray(entities.id, input.entityIds));
  await testDb.delete(users).where(eq(users.id, input.userId));
}

async function assessmentCount(claimId: string) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const rows = await testDb
    .select({ id: claimAssessments.id })
    .from(claimAssessments)
    .where(eq(claimAssessments.claimId, claimId));
  return rows.length;
}

integrationDescribe("claim evidence independence and corrections", () => {
  it("summarizes linked evidence origins, relations, and latest assessment state", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await setup();
    try {
      const first = await createEvidence({
        sourceEntityId: fixture.entityA.id,
        sourceUrl: `https://independence-a-${randomUUID()}.example/record`,
      });
      const second = await createEvidence({
        sourceEntityId: fixture.entityA.id,
        sourceUrl: `https://independence-a-${randomUUID()}.example/report`,
      });
      const third = await createEvidence({
        sourceEntityId: fixture.entityB.id,
        sourceUrl: `https://independence-b-${randomUUID()}.example/report`,
      });
      fixture.evidenceIds.push(first.id, second.id, third.id);
      await linkClaimEvidence({
        claimId: fixture.claim.id,
        evidenceItemId: first.id,
        relation: "supports",
        rationale: "The first record confirms the channel was cleared.",
      });
      await linkClaimEvidence({
        claimId: fixture.claim.id,
        evidenceItemId: second.id,
        relation: "qualifies",
        rationale: "The second record adds a conditional restriction.",
      });
      await linkClaimEvidence({
        claimId: fixture.claim.id,
        evidenceItemId: third.id,
        relation: "contradicts",
        rationale: "The third record disputes the reopening time.",
      });

      const before = await summarizeClaimUncertainty({
        claimId: fixture.claim.id,
      });
      expect(before).toMatchObject({
        claimId: fixture.claim.id,
        evidenceCount: 3,
        independentOriginCount: 2,
        unknownOriginCount: 0,
        supportingCount: 1,
        qualifyingCount: 1,
        contradictingCount: 1,
        inconclusiveCount: 0,
        latestAssessment: null,
        lifecycleState: "unassessed",
      });
      expect(before.originCounts.same_publisher).toBe(2);
      expect(before.originCounts.independent).toBe(1);
      // Contradiction is always high regardless of origin count.
      expect(before.uncertaintyLevel).toBe("high");

      const assessment = await recordClaimAssessment({
        claimId: fixture.claim.id,
        outcome: "mixed",
        rationale: "Records disagree on the reopening time.",
        methodologyVersionId: fixture.methodology.id,
        evidenceLinks: [
          {
            evidenceItemId: first.id,
            relation: "supports",
            rationale: "Confirms the clearance.",
          },
        ],
      });
      const after = await summarizeClaimUncertainty({
        claimId: fixture.claim.id,
      });
      expect(after.latestAssessment).toMatchObject({
        id: assessment.id,
        outcome: "mixed",
        reviewStatus: "under_review",
      });
      expect(after.lifecycleState).toBe("under_review");
      expect(after.uncertaintyLevel).toBe("high");
      expect(after.uncertaintyReasons.join(" ")).toContain("mixed");
      expect(after.limitations.join(" ")).toContain("not a truth value");
    } finally {
      await cleanup({
        entityIds: [fixture.entityA.id, fixture.entityB.id],
        userId: fixture.user.id,
        methodologyId: fixture.methodology.id,
        claimIds: fixture.claimIds,
        evidenceIds: fixture.evidenceIds,
      });
    }
  });

  it("proposes a reassessment in the audit trail without writing an assessment", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await setup();
    try {
      const evidence = await createEvidence({
        sourceEntityId: fixture.entityA.id,
        sourceUrl: `https://proposal-${randomUUID()}.example/record`,
      });
      fixture.evidenceIds.push(evidence.id);
      const assessment = await recordClaimAssessment({
        claimId: fixture.claim.id,
        outcome: "unresolved",
        rationale: "Only one origin is available so far.",
        methodologyVersionId: fixture.methodology.id,
        evidenceLinks: [
          {
            evidenceItemId: evidence.id,
            relation: "qualifies",
            rationale: "The record is conditional.",
          },
        ],
      });
      const countBefore = await assessmentCount(fixture.claim.id);
      const proposal = await proposeClaimReassessment({
        claimId: fixture.claim.id,
        reason:
          "A second publisher may have covered the same port reopening independently.",
        actorLabel: "Test reviewer",
        actorUserId: fixture.user.id,
      });
      expect(await assessmentCount(fixture.claim.id)).toBe(countBefore);
      expect(proposal).toMatchObject({
        claimId: fixture.claim.id,
        actorLabel: "Test reviewer",
        latestAssessment: {
          id: assessment.id,
          outcome: "unresolved",
          reviewStatus: "under_review",
        },
        lifecycleState: "under_review",
        uncertaintyLevel: "medium",
      });
      expect(proposal.evidenceNeeded).toEqual(
        expect.arrayContaining([
          expect.stringContaining("independent of the existing references"),
          expect.stringContaining("Review of the latest assessment"),
          expect.stringContaining("unresolved"),
        ]),
      );
      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, fixture.claim.id));
      const proposalAudit = audits.find(
        (audit) => audit.action === "claim.reassessment.proposed",
      );
      expect(proposalAudit?.metadata).toMatchObject({
        reason:
          "A second publisher may have covered the same port reopening independently.",
        actorLabel: "Test reviewer",
        latestAssessmentId: assessment.id,
      });
    } finally {
      await cleanup({
        entityIds: [fixture.entityA.id, fixture.entityB.id],
        userId: fixture.user.id,
        methodologyId: fixture.methodology.id,
        claimIds: fixture.claimIds,
        evidenceIds: fixture.evidenceIds,
      });
    }
  });

  it("lists assessment supersession and proposal history newest first with a bound", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await setup();
    try {
      const evidence = await createEvidence({
        sourceEntityId: fixture.entityA.id,
        sourceUrl: `https://corrections-${randomUUID()}.example/record`,
      });
      fixture.evidenceIds.push(evidence.id);
      const first = await recordClaimAssessment({
        claimId: fixture.claim.id,
        outcome: "unresolved",
        rationale: "The first pass could not resolve the claim.",
        methodologyVersionId: fixture.methodology.id,
        evidenceLinks: [
          {
            evidenceItemId: evidence.id,
            relation: "qualifies",
            rationale: "The record is conditional.",
          },
        ],
      });
      await new Promise((resolve) => setTimeout(resolve, 25));
      const second = await recordClaimAssessment({
        claimId: fixture.claim.id,
        outcome: "insufficient_evidence",
        rationale: "No additional origin was recorded.",
        methodologyVersionId: fixture.methodology.id,
        evidenceLinks: [
          {
            evidenceItemId: evidence.id,
            relation: "qualifies",
            rationale: "The record remains conditional.",
          },
        ],
      });
      await new Promise((resolve) => setTimeout(resolve, 25));
      const proposal = await proposeClaimReassessment({
        claimId: fixture.claim.id,
        reason: "Seek a second independent origin before assessing again.",
        actorLabel: "Test reviewer",
        actorUserId: fixture.user.id,
      });

      const full = await listClaimCorrections({
        claimId: fixture.claim.id,
      });
      expect(full.total).toBe(3);
      expect(full.entries.map((entry) => entry.kind)).toEqual([
        "reassessment_proposed",
        "assessment_superseded",
        "assessment_recorded",
      ]);
      expect(full.entries[0]).toMatchObject({
        id: `audit:${proposal.auditEventId}`,
        actorLabel: "Test reviewer",
      });
      expect(full.entries[1]).toMatchObject({
        assessmentId: second.id,
        supersedesAssessmentId: first.id,
        outcome: "insufficient_evidence",
      });
      expect(full.entries[2]).toMatchObject({
        assessmentId: first.id,
        supersedesAssessmentId: null,
      });
      const times = full.entries.map((entry) => entry.occurredAt.getTime());
      expect(times).toEqual([...times].sort((left, right) => right - left));

      const bounded = await listClaimCorrections({
        claimId: fixture.claim.id,
        limit: 2,
      });
      expect(bounded.limit).toBe(2);
      expect(bounded.total).toBe(3);
      expect(bounded.entries.map((entry) => entry.kind)).toEqual([
        "reassessment_proposed",
        "assessment_superseded",
      ]);
    } finally {
      await cleanup({
        entityIds: [fixture.entityA.id, fixture.entityB.id],
        userId: fixture.user.id,
        methodologyId: fixture.methodology.id,
        claimIds: fixture.claimIds,
        evidenceIds: fixture.evidenceIds,
      });
    }
  });

  it("rejects an unknown claim for every read or proposal", async () => {
    const unknownClaimId = randomUUID();
    await expect(
      summarizeClaimUncertainty({ claimId: unknownClaimId }),
    ).rejects.toThrow("Claim was not found");
    await expect(
      proposeClaimReassessment({
        claimId: unknownClaimId,
        reason: "Check whether any evidence exists for this claim.",
        actorLabel: "Test reviewer",
      }),
    ).rejects.toThrow("Claim was not found");
    await expect(
      listClaimCorrections({ claimId: unknownClaimId }),
    ).rejects.toThrow("Claim was not found");
    await expect(
      summarizeClaimUncertainty({ claimId: "not-a-uuid" }),
    ).rejects.toThrow();
  });
});
