import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  entities,
  entityRelationships,
  evidenceItems,
  orientationAssessments,
  researchFindingDependencies,
  researchFindings,
  users,
} from "@/server/db/schema";
import {
  escalateResearchFinding,
  getPublisherResearchView,
  listResearchFindings,
  proposePublisherOrientationFromFinding,
  recordResearchFinding,
  reviewResearchFinding,
  type RecordResearchFindingInput,
} from "@/modules/research/evidence-research";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

type Fixture = {
  subjectId: string;
  relatedId: string;
  researcherId: string;
  reviewerId: string;
};

const fixtures: Fixture[] = [];

async function createFixture(): Promise<Fixture> {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [subject] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: `Research Subject Publisher ${suffix}`,
    })
    .returning();
  const [related] = await testDb
    .insert(entities)
    .values({
      entityType: "organization",
      canonicalName: `Research Related Organization ${suffix}`,
    })
    .returning();
  const [researcher] = await testDb
    .insert(users)
    .values({
      email: `research-researcher-${suffix}@example.test`,
      displayName: `Research Researcher ${suffix}`,
      passwordHash: `hash-secret-${suffix}`,
      passwordSalt: `salt-secret-${suffix}`,
      role: "analyst",
    })
    .returning();
  const [reviewer] = await testDb
    .insert(users)
    .values({
      email: `research-reviewer-${suffix}@example.test`,
      displayName: `Research Reviewer ${suffix}`,
      passwordHash: `hash-secret-${suffix}`,
      passwordSalt: `salt-secret-${suffix}`,
      role: "reviewer",
    })
    .returning();
  const fixture = {
    subjectId: subject.id,
    relatedId: related.id,
    researcherId: researcher.id,
    reviewerId: reviewer.id,
  };
  fixtures.push(fixture);
  return fixture;
}

async function cleanup(fixture: Fixture) {
  if (!testDb) return;
  const findings = await testDb
    .select({ id: researchFindings.id })
    .from(researchFindings)
    .where(eq(researchFindings.subjectEntityId, fixture.subjectId));
  const findingIds = findings.map((row) => row.id);
  const assessments = await testDb
    .select({ id: orientationAssessments.id })
    .from(orientationAssessments)
    .where(eq(orientationAssessments.subjectEntityId, fixture.subjectId));
  const targets = [...findingIds, ...assessments.map((row) => row.id)];
  await testDb
    .delete(auditEvents)
    .where(
      targets.length > 0
        ? or(
            inArray(auditEvents.actorUserId, [
              fixture.researcherId,
              fixture.reviewerId,
            ]),
            inArray(auditEvents.targetId, targets),
          )
        : inArray(auditEvents.actorUserId, [
            fixture.researcherId,
            fixture.reviewerId,
          ]),
    );
  // Assessments must go before evidence: assessment-evidence links cascade
  // from the assessment but reference the evidence items.
  await testDb
    .delete(orientationAssessments)
    .where(eq(orientationAssessments.subjectEntityId, fixture.subjectId));
  if (findingIds.length > 0) {
    await testDb
      .delete(researchFindingDependencies)
      .where(
        or(
          inArray(researchFindingDependencies.findingId, findingIds),
          inArray(researchFindingDependencies.dependsOnFindingId, findingIds),
        ),
      );
    await testDb
      .delete(evidenceItems)
      .where(
        or(
          eq(evidenceItems.sourceEntityId, fixture.subjectId),
          inArray(
            sql`${evidenceItems.provenance}->>'researchFindingId'`,
            findingIds,
          ),
        ),
      );
  } else {
    await testDb
      .delete(evidenceItems)
      .where(eq(evidenceItems.sourceEntityId, fixture.subjectId));
  }
  await testDb
    .delete(researchFindings)
    .where(eq(researchFindings.subjectEntityId, fixture.subjectId));
  await testDb
    .delete(entities)
    .where(inArray(entities.id, [fixture.subjectId, fixture.relatedId]));
  await testDb
    .delete(users)
    .where(inArray(users.id, [fixture.researcherId, fixture.reviewerId]));
}

afterEach(async () => {
  for (const fixture of fixtures.splice(0)) {
    await cleanup(fixture);
  }
});

function reference(
  url: string,
  sourceKind:
    "primary" | "secondary" | "self_published" | "directory" | "unknown",
  note = "Dated reference collected by the researcher.",
) {
  return { sourceUrl: url, sourceKind, note };
}

function uniqueUrl(label: string): string {
  return `https://${label}-${randomUUID()}.example/reference`;
}

function baseInput(
  fixture: Fixture,
  overrides: Partial<RecordResearchFindingInput> = {},
): RecordResearchFindingInput {
  return {
    subjectEntityId: fixture.subjectId,
    findingType: "ownership",
    summary:
      "Dated public records suggest a possible ownership relationship that still requires human verification.",
    evidenceReferences: [
      reference(uniqueUrl("primary"), "primary"),
      reference(uniqueUrl("secondary"), "secondary"),
    ],
    methodologyVersion: "evidence-research-v1",
    researcherLabel: "Integration researcher",
    researcherUserId: fixture.researcherId,
    ...overrides,
  };
}

integrationDescribe("evidence research workflow", () => {
  it("accepts a primary reference plus a secondary reference", async () => {
    const fixture = await createFixture();
    const result = await recordResearchFinding(
      baseInput(fixture, {
        proposedRelationshipType: "ownership",
        proposedRelatedEntityId: fixture.relatedId,
      }),
    );
    expect(result.finding.status).toBe("proposed");
    expect(result.evidenceItemIds).toHaveLength(2);
    const evidence = await testDb!
      .select({
        sourceUrl: evidenceItems.sourceUrl,
        provenance: evidenceItems.provenance,
      })
      .from(evidenceItems)
      .where(
        inArray(sql`${evidenceItems.provenance}->>'researchFindingId'`, [
          result.finding.id,
        ]),
      );
    expect(evidence).toHaveLength(2);
    for (const row of evidence) {
      expect(
        (row.provenance as Record<string, unknown>).researchFindingId,
      ).toBe(result.finding.id);
    }
    const relationships = await testDb!
      .select({ id: entityRelationships.id })
      .from(entityRelationships)
      .where(eq(entityRelationships.subjectEntityId, fixture.subjectId));
    expect(relationships).toHaveLength(0);
  });

  it("accepts two secondary references from distinct origins", async () => {
    const fixture = await createFixture();
    const result = await recordResearchFinding(
      baseInput(fixture, {
        proposedRelationshipType: "affiliation",
        proposedRelatedEntityId: fixture.relatedId,
        evidenceReferences: [
          reference(uniqueUrl("outlet-one"), "secondary"),
          reference(uniqueUrl("outlet-two"), "secondary"),
        ],
      }),
    );
    expect(result.finding.status).toBe("proposed");
  });

  it("rejects two secondary references sharing one origin", async () => {
    const fixture = await createFixture();
    const suffix = randomUUID();
    await expect(
      recordResearchFinding(
        baseInput(fixture, {
          proposedRelationshipType: "affiliation",
          proposedRelatedEntityId: fixture.relatedId,
          evidenceReferences: [
            reference(`https://shared-origin.example/${suffix}/a`, "secondary"),
            reference(`https://shared-origin.example/${suffix}/b`, "secondary"),
          ],
        }),
      ),
    ).rejects.toMatchObject({
      code: "insufficient_independent_corroboration",
    });
  });

  it("rejects a proposal backed only by self-published references", async () => {
    const fixture = await createFixture();
    await expect(
      recordResearchFinding(
        baseInput(fixture, {
          proposedRelationshipType: "funding",
          proposedRelatedEntityId: fixture.relatedId,
          evidenceReferences: [
            reference(uniqueUrl("self-one"), "self_published"),
            reference(uniqueUrl("self-two"), "self_published"),
          ],
        }),
      ),
    ).rejects.toMatchObject({
      code: "insufficient_independent_corroboration",
    });
  });

  it("rejects a proposal with a single reference", async () => {
    const fixture = await createFixture();
    await expect(
      recordResearchFinding(
        baseInput(fixture, {
          proposedRelationshipType: "syndication",
          proposedRelatedEntityId: fixture.relatedId,
          evidenceReferences: [reference(uniqueUrl("only"), "primary")],
        }),
      ),
    ).rejects.toMatchObject({ code: "proposal_requires_two_references" });
  });

  it("rejects duplicate reference URLs and future publication dates", async () => {
    const fixture = await createFixture();
    const url = uniqueUrl("duplicate");
    await expect(
      recordResearchFinding(
        baseInput(fixture, {
          evidenceReferences: [
            reference(url, "primary"),
            reference(url, "secondary"),
          ],
        }),
      ),
    ).rejects.toMatchObject({ code: "duplicate_reference_url" });
    await expect(
      recordResearchFinding(
        baseInput(fixture, {
          evidenceReferences: [
            reference(uniqueUrl("future"), "primary"),
            {
              ...reference(uniqueUrl("future-two"), "secondary"),
              publishedAt: new Date(Date.now() + 86_400_000),
            },
          ],
        }),
        new Date(),
      ),
    ).rejects.toMatchObject({ code: "future_publication_date" });
  });

  it("detects dependencies on shared evidence URLs and related entities", async () => {
    const fixture = await createFixture();
    const sharedUrl = uniqueUrl("shared");
    const first = await recordResearchFinding(
      baseInput(fixture, {
        proposedRelationshipType: "ownership",
        proposedRelatedEntityId: fixture.relatedId,
        evidenceReferences: [
          reference(sharedUrl, "primary"),
          reference(uniqueUrl("first-secondary"), "secondary"),
        ],
      }),
    );
    expect(first.dependencies).toEqual([]);
    const second = await recordResearchFinding(
      baseInput(fixture, {
        proposedRelationshipType: "ownership",
        proposedRelatedEntityId: fixture.relatedId,
        evidenceReferences: [
          reference(sharedUrl, "primary"),
          reference(uniqueUrl("second-secondary"), "secondary"),
        ],
      }),
    );
    const dependency = second.dependencies.find(
      (entry) => entry.findingId === first.finding.id,
    );
    expect(dependency?.reasons).toEqual(
      expect.arrayContaining(["shared_evidence_url", "shared_related_entity"]),
    );
    const third = await recordResearchFinding(
      baseInput(fixture, {
        dependencies: [first.finding.id],
        evidenceReferences: [
          reference(uniqueUrl("third-primary"), "primary"),
          reference(uniqueUrl("third-secondary"), "secondary"),
        ],
      }),
    );
    expect(third.dependencies).toEqual([
      { findingId: first.finding.id, reasons: ["declared_dependency"] },
    ]);
  });

  it("returns insufficient-evidence results for orientation proposals", async () => {
    const fixture = await createFixture();
    const recorded = await recordResearchFinding(
      baseInput(fixture, {
        findingType: "other",
        evidenceReferences: [
          reference(uniqueUrl("single-context"), "self_published"),
        ],
      }),
    );
    expect(recorded.finding.status).toBe("needs_more_evidence");
    const proposalInput = {
      findingId: recorded.finding.id,
      category: "institutional_corporate_center" as const,
      state: "category_assigned" as const,
      scope: "Publisher-level orientation, national coverage",
      periodStart: new Date("2025-01-01T00:00:00Z"),
      periodEnd: new Date("2025-12-31T00:00:00Z"),
      rationale:
        "Dated references were reviewed across the period before proposing any umbrella label.",
      reviewerLabel: "Integration reviewer",
      reviewerUserId: fixture.reviewerId,
    };
    const notEscalated =
      await proposePublisherOrientationFromFinding(proposalInput);
    expect(notEscalated).toMatchObject({
      ok: false,
      reason: "finding_not_verified",
    });
    await escalateResearchFinding({
      findingId: recorded.finding.id,
      reason: "Consequential identity question requiring human review.",
      reviewerLabel: "Integration reviewer",
    });
    const stillInsufficient =
      await proposePublisherOrientationFromFinding(proposalInput);
    expect(stillInsufficient).toMatchObject({
      ok: false,
      reason: "insufficient_independent_evidence",
      referenceCount: 1,
    });
  });

  it("escalates and verifies by appending revisions only", async () => {
    const fixture = await createFixture();
    const recorded = await recordResearchFinding(
      baseInput(fixture, {
        proposedRelationshipType: "ownership",
        proposedRelatedEntityId: fixture.relatedId,
      }),
    );
    const escalated = await escalateResearchFinding({
      findingId: recorded.finding.id,
      reason: "Ownership proposal is consequential and disputed.",
      reviewerLabel: "Integration reviewer",
    });
    expect(escalated.status).toBe("escalated");
    expect(escalated.supersedesId).toBe(recorded.finding.id);
    const [original] = await testDb!
      .select({ status: researchFindings.status })
      .from(researchFindings)
      .where(eq(researchFindings.id, recorded.finding.id));
    expect(original.status).toBe("proposed");
    const heads = await listResearchFindings({
      subjectEntityId: fixture.subjectId,
    });
    expect(heads).toHaveLength(1);
    expect(heads[0]).toMatchObject({
      id: escalated.id,
      status: "escalated",
      evidenceCount: 2,
    });
    const verified = await reviewResearchFinding({
      findingId: escalated.id,
      decision: "verify",
      rationale:
        "Primary filing and independent report were checked against each other.",
      reviewerLabel: "Integration reviewer",
      reviewerUserId: fixture.reviewerId,
    });
    expect(verified.status).toBe("verified");
    const chain = await testDb!
      .select({
        id: researchFindings.id,
        status: researchFindings.status,
        supersedesId: researchFindings.supersedesId,
      })
      .from(researchFindings)
      .where(eq(researchFindings.subjectEntityId, fixture.subjectId));
    expect(chain).toHaveLength(3);
    expect(chain.map((row) => row.status).sort()).toEqual([
      "escalated",
      "proposed",
      "verified",
    ]);
    await expect(
      escalateResearchFinding({
        findingId: verified.id,
        reason: "Trying to escalate a closed finding should be rejected.",
        reviewerLabel: "Integration reviewer",
      }),
    ).rejects.toMatchObject({ code: "finding_not_escalatable" });
  });

  it("creates only a draft orientation assessment from a verified finding", async () => {
    const fixture = await createFixture();
    const recorded = await recordResearchFinding(
      baseInput(fixture, {
        proposedRelationshipType: "ownership",
        proposedRelatedEntityId: fixture.relatedId,
      }),
    );
    await escalateResearchFinding({
      findingId: recorded.finding.id,
      reason: "Orientation proposal requires human review of the evidence.",
      reviewerLabel: "Integration reviewer",
    });
    const result = await proposePublisherOrientationFromFinding({
      findingId: recorded.finding.id,
      category: "institutional_corporate_center",
      state: "category_assigned",
      scope: "Publisher-level orientation, national coverage",
      periodStart: new Date("2025-01-01T00:00:00Z"),
      periodEnd: new Date("2025-12-31T00:00:00Z"),
      rationale:
        "Dated references were reviewed across the period before proposing any umbrella label.",
      reviewerLabel: "Integration reviewer",
      reviewerUserId: fixture.reviewerId,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.assessment.reviewStatus).toBe("draft");
      const [stored] = await testDb!
        .select({
          reviewStatus: orientationAssessments.reviewStatus,
          state: orientationAssessments.state,
        })
        .from(orientationAssessments)
        .where(eq(orientationAssessments.id, result.assessment.id));
      expect(stored).toEqual({
        reviewStatus: "draft",
        state: "category_assigned",
      });
    }
  });

  it("rejects unknown entities and unknown findings", async () => {
    const fixture = await createFixture();
    await expect(
      recordResearchFinding(
        baseInput(fixture, { subjectEntityId: randomUUID() }),
      ),
    ).rejects.toMatchObject({ code: "unknown_subject_entity" });
    await expect(
      recordResearchFinding(
        baseInput(fixture, {
          proposedRelationshipType: "ownership",
          proposedRelatedEntityId: randomUUID(),
        }),
      ),
    ).rejects.toMatchObject({ code: "unknown_related_entity" });
    await expect(getPublisherResearchView(randomUUID())).rejects.toMatchObject({
      code: "unknown_subject_entity",
    });
    await expect(
      proposePublisherOrientationFromFinding({
        findingId: randomUUID(),
        category: "mixed_issue_dependent",
        state: "category_assigned",
        scope: "Publisher-level orientation",
        rationale:
          "This rationale is long enough to pass input validation for the call.",
        reviewerLabel: "Integration reviewer",
      }),
    ).rejects.toMatchObject({ code: "unknown_finding" });
  });

  it("groups findings and reports the no-verified-research state", async () => {
    const fixture = await createFixture();
    await recordResearchFinding(
      baseInput(fixture, {
        proposedRelationshipType: "ownership",
        proposedRelatedEntityId: fixture.relatedId,
      }),
    );
    const view = await getPublisherResearchView(fixture.subjectId);
    expect(view.state).toBe("no_verified_research");
    expect(view.counts.proposed).toBe(1);
    expect(view.proposals).toHaveLength(1);
    expect(view.proposals[0].evidenceState).toBe("unverified");
    expect(view.orientation.state).toBe("none");
  });
});

afterAll(async () => {
  await client?.end();
});
