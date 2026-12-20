import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  claims,
  contentItems,
  entities,
  evidenceItems,
  methodologyVersions,
  sourceEndpoints,
  users,
} from "@/server/db/schema";
import { recordEvidence } from "@/modules/evidence/record";
import {
  getArticleEvidenceAndClaims,
  listRecentEvidence,
} from "@/modules/evidence/reads";
import { recordClaim, linkClaimEvidence } from "@/modules/claims/record";
import { listClaimsWithDetails } from "@/modules/claims/reads";
import { recordClaimAssessment } from "@/modules/claims/assess";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

async function createFixture() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [entity] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: `Reads Test Publisher ${suffix}`,
    })
    .returning();
  const [endpoint] = await testDb
    .insert(sourceEndpoints)
    .values({
      ownerEntityId: entity.id,
      platform: "rss",
      endpointType: "rss_atom",
      url: `https://reads-test-${suffix}.example/feed.xml`,
    })
    .returning();
  const [article] = await testDb
    .insert(contentItems)
    .values({
      endpointId: endpoint.id,
      canonicalUrl: `https://reads-test-${suffix}.example/story`,
      title: `Reads test article ${suffix}`,
      fingerprint: `reads-test-${suffix}`,
      extractionVersion: "test-v1",
    })
    .returning();
  const [user] = await testDb
    .insert(users)
    .values({
      email: `reads-actor-${suffix}@example.test`,
      displayName: `Reads Actor ${suffix}`,
      passwordHash: `hash-secret-${suffix}`,
      passwordSalt: `salt-secret-${suffix}`,
      role: "administrator",
    })
    .returning();
  const [methodology] = await testDb
    .insert(methodologyVersions)
    .values({
      name: `reads-methodology-${suffix}`,
      version: "v1",
      effectiveAt: new Date(),
    })
    .returning();
  return { entity, endpoint, article, user, methodology };
}

async function cleanup(input: {
  entityId: string;
  endpointId: string;
  contentItemId: string;
  userId: string;
  methodologyId: string;
}) {
  if (!testDb) return;
  await testDb
    .delete(auditEvents)
    .where(inArray(auditEvents.actorUserId, [input.userId]));
  await testDb
    .delete(claims)
    .where(eq(claims.sourceContentItemId, input.contentItemId));
  await testDb
    .delete(evidenceItems)
    .where(eq(evidenceItems.contentItemId, input.contentItemId));
  await testDb
    .delete(methodologyVersions)
    .where(eq(methodologyVersions.id, input.methodologyId));
  await testDb
    .delete(contentItems)
    .where(eq(contentItems.id, input.contentItemId));
  await testDb
    .delete(sourceEndpoints)
    .where(eq(sourceEndpoints.id, input.endpointId));
  await testDb.delete(entities).where(eq(entities.id, input.entityId));
  await testDb.delete(users).where(eq(users.id, input.userId));
}

integrationDescribe("evidence and claim Control Center reads", () => {
  it("returns bounded projections with linked counts and matching totals", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await createFixture();
    const actor = {
      actorLabel: "Test operator",
      initiatedByUserId: fixture.user.id,
    };
    try {
      const first = await recordEvidence({
        sourceUrl: `https://reads-test.example/evidence-one`,
        contentItemId: fixture.article.id,
        evidenceType: "official_record",
        provenance: {
          method: "test",
          collector: "test-suite",
          collectedAt: new Date(),
        },
        permittedExcerpt: "Short excerpt that reads must not project.",
        ...actor,
      });
      const second = await recordEvidence({
        sourceUrl: `https://reads-test.example/evidence-two`,
        contentItemId: fixture.article.id,
        evidenceType: "independent_reporting",
        provenance: {
          method: "test",
          collector: "test-suite",
          collectedAt: new Date(),
        },
        ...actor,
      });
      const { claim } = await recordClaim({
        normalizedClaim:
          "The ferry terminal was closed after inspectors found structural damage.",
        sourceContentItemId: fixture.article.id,
        methodVersion: "claim-method-v1",
        ...actor,
      });
      await linkClaimEvidence({
        claimId: claim.id,
        evidenceItemId: first.evidence.id,
        relation: "supports",
        rationale: "The official record confirms the terminal closure.",
        ...actor,
      });
      const assessment = await recordClaimAssessment({
        claimId: claim.id,
        outcome: "supported",
        rationale:
          "The official inspection record directly supports the reported closure.",
        methodologyVersionId: fixture.methodology.id,
        evidenceLinks: [
          {
            evidenceItemId: first.evidence.id,
            relation: "supports",
            rationale: "The inspection record confirms the closure.",
          },
        ],
        ...actor,
      });

      const bounded = await listRecentEvidence({
        contentItemId: fixture.article.id,
        limit: 1,
      });
      expect(bounded.limit).toBe(1);
      expect(bounded.total).toBe(2);
      expect(bounded.rows).toHaveLength(1);
      const full = await listRecentEvidence({
        contentItemId: fixture.article.id,
        limit: 500,
      });
      expect(full.limit).toBe(100);
      expect(full.rows).toHaveLength(2);
      const linked = full.rows.find((row) => row.id === first.evidence.id);
      const unlinked = full.rows.find((row) => row.id === second.evidence.id);
      expect(linked?.linkedClaimCount).toBe(1);
      expect(unlinked?.linkedClaimCount).toBe(0);
      for (const row of full.rows) {
        expect(row).not.toHaveProperty("provenance");
        expect(row).not.toHaveProperty("permittedExcerpt");
        expect(row).not.toHaveProperty("ciphertext");
      }

      const claimList = await listClaimsWithDetails({
        contentItemId: fixture.article.id,
        reviewStatus: "draft",
        limit: 10,
      });
      expect(claimList.total).toBe(1);
      expect(claimList.rows[0]).toMatchObject({
        id: claim.id,
        sourceContentItemId: fixture.article.id,
        sourceArticleTitle: fixture.article.title,
        sourcePublisherName: fixture.entity.canonicalName,
        evidenceLinkCount: 1,
        latestAssessment: {
          id: assessment.id,
          outcome: "supported",
          reviewStatus: "under_review",
        },
      });
      expect(claimList.rows[0]).not.toHaveProperty("claimSpan");

      const article = await getArticleEvidenceAndClaims(fixture.article.id);
      expect(article.counts).toEqual({ evidence: 2, claims: 1 });
      expect(article.evidence.rows).toHaveLength(2);
      expect(article.claims.rows).toHaveLength(1);
      expect(article.evidence.total).toBe(article.counts.evidence);
      expect(article.claims.total).toBe(article.counts.claims);
    } finally {
      await cleanup({
        entityId: fixture.entity.id,
        endpointId: fixture.endpoint.id,
        contentItemId: fixture.article.id,
        userId: fixture.user.id,
        methodologyId: fixture.methodology.id,
      });
    }
  });

  it("attributes the initiating user and label on every recording audit event", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await createFixture();
    const actor = {
      actorLabel: "Audit operator",
      initiatedByUserId: fixture.user.id,
    };
    try {
      const recordedEvidence = await recordEvidence({
        sourceUrl: `https://reads-test.example/audit-evidence`,
        contentItemId: fixture.article.id,
        evidenceType: "official_record",
        provenance: {
          method: "test",
          collector: "test-suite",
          collectedAt: new Date(),
        },
        ...actor,
      });
      const { claim } = await recordClaim({
        normalizedClaim:
          "The council approved the budget on its second reading.",
        sourceContentItemId: fixture.article.id,
        methodVersion: "claim-method-v1",
        ...actor,
      });
      await linkClaimEvidence({
        claimId: claim.id,
        evidenceItemId: recordedEvidence.evidence.id,
        relation: "qualifies",
        rationale: "The record qualifies the approval timeline.",
        ...actor,
      });
      await recordClaimAssessment({
        claimId: claim.id,
        outcome: "mixed",
        rationale:
          "The record supports parts of the claim and qualifies the rest.",
        methodologyVersionId: fixture.methodology.id,
        evidenceLinks: [
          {
            evidenceItemId: recordedEvidence.evidence.id,
            relation: "qualifies",
            rationale: "The record qualifies the approval timeline.",
          },
        ],
        ...actor,
      });
      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.actorUserId, fixture.user.id));
      const actions = audits.map((audit) => audit.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          "evidence.recorded",
          "claim.recorded",
          "claim.evidence_linked",
          "claim.assessment.recorded",
        ]),
      );
      for (const audit of audits) {
        expect(audit.metadata).toMatchObject({ actorLabel: "Audit operator" });
      }
    } finally {
      await cleanup({
        entityId: fixture.entity.id,
        endpointId: fixture.endpoint.id,
        contentItemId: fixture.article.id,
        userId: fixture.user.id,
        methodologyId: fixture.methodology.id,
      });
    }
  });
});

afterAll(async () => {
  await client?.end();
});
