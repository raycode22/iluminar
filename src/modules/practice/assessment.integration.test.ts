import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  editorialPracticeAssessmentEvidence,
  editorialPracticeAssessments,
  entities,
  evidenceItems,
  methodologyVersions,
  users,
} from "@/server/db/schema";
import {
  getPublisherPracticeView,
  listPracticeAssessments,
  PracticeAssessmentError,
  recordPracticeAssessment,
  reviewPracticeAssessment,
  type RecordPracticeAssessmentInput,
} from "@/modules/practice/assessment";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

const day = (value: number) => new Date(`2026-01-0${value}T00:00:00Z`);

async function createFixture(name = "Practice Test Publisher") {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [entity] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: `${name} ${suffix}`,
    })
    .returning();
  const [user] = await testDb
    .insert(users)
    .values({
      email: `practice-reviewer-${suffix}@example.test`,
      displayName: `Practice Reviewer ${suffix}`,
      passwordHash: `hash-secret-${suffix}`,
      passwordSalt: `salt-secret-${suffix}`,
      role: "reviewer",
    })
    .returning();
  return { entity, user };
}

async function cleanup(input: { entityId: string; userId: string }) {
  if (!testDb) return;
  const assessments = await testDb
    .select({ id: editorialPracticeAssessments.id })
    .from(editorialPracticeAssessments)
    .where(eq(editorialPracticeAssessments.subjectEntityId, input.entityId));
  const assessmentIds = assessments.map((assessment) => assessment.id);
  await testDb
    .delete(auditEvents)
    .where(
      assessmentIds.length > 0
        ? or(
            eq(auditEvents.actorUserId, input.userId),
            inArray(auditEvents.targetId, assessmentIds),
          )
        : eq(auditEvents.actorUserId, input.userId),
    );
  await testDb
    .delete(editorialPracticeAssessments)
    .where(eq(editorialPracticeAssessments.subjectEntityId, input.entityId));
  await testDb
    .delete(evidenceItems)
    .where(eq(evidenceItems.sourceEntityId, input.entityId));
  await testDb.delete(entities).where(eq(entities.id, input.entityId));
  await testDb.delete(users).where(eq(users.id, input.userId));
}

function baseInput(
  subjectEntityId: string,
  overrides: Partial<RecordPracticeAssessmentInput> = {},
): RecordPracticeAssessmentInput {
  return {
    subjectEntityId,
    dimension: "verification_transparency",
    rating: "standard_editorial",
    scope: "Publisher-level editorial practice, national coverage",
    periodStart: new Date("2025-01-01T00:00:00Z"),
    periodEnd: new Date("2025-12-31T00:00:00Z"),
    confidence: 60,
    evidenceReferences: [
      {
        sourceUrl: "https://practice-test.example/evidence-one",
        note: "Reviewed corrections and attribution page from the period.",
      },
    ],
    rationale:
      "Several dated examples across the period show the recorded practice; no single article drove the rating.",
    reviewerLabel: "Test reviewer",
    ...overrides,
  };
}

const secondReference = {
  sourceUrl: "https://practice-test.example/evidence-two",
  note: "Independent second review of the same period.",
};

integrationDescribe(
  "editorial practice assessment on its authoritative table",
  () => {
    it("keeps the three dimensions separate and never collapses them", async () => {
      if (!testDb) throw new Error("TEST_DATABASE_URL is required");
      const fixture = await createFixture();
      try {
        const expected = [
          {
            dimension: "verification_transparency" as const,
            rating: "verified_rigorous",
          },
          {
            dimension: "reporting_opinion_separation" as const,
            rating: "opinion_heavy",
          },
          {
            dimension: "advocacy_partisanship" as const,
            rating: "partisan",
          },
        ];
        for (const [index, entry] of expected.entries()) {
          await recordPracticeAssessment(
            baseInput(fixture.entity.id, {
              dimension: entry.dimension,
              rating: entry.rating,
              reviewStatus: "reviewed",
              evidenceReferences: [
                baseInput(fixture.entity.id).evidenceReferences[0],
                secondReference,
              ],
            }),
            day(index + 1),
          );
        }

        const rows = await testDb
          .select()
          .from(editorialPracticeAssessments)
          .where(
            eq(editorialPracticeAssessments.subjectEntityId, fixture.entity.id),
          );
        expect(rows).toHaveLength(3);
        for (const row of rows) {
          const present = [
            row.verificationTransparency,
            row.reportingOpinionSeparation,
            row.advocacyPartisanship,
          ].filter((value) => value !== null);
          expect(present).toHaveLength(1);
        }

        const view = await getPublisherPracticeView(fixture.entity.id);
        expect(view.state).toBe("reviewed");
        for (const entry of expected) {
          const dimension = view.dimensions.find(
            (candidate) => candidate.dimension === entry.dimension,
          );
          expect(dimension?.state).toBe("reviewed");
          expect(dimension?.reviewed.map((row) => row.rating)).toEqual([
            entry.rating,
          ]);
          expect(dimension?.underReview).toEqual([]);
        }
        expect(
          view.dimensions.flatMap((entry) =>
            entry.reviewed.map((row) => row.rating),
          ),
        ).toHaveLength(3);

        const filtered = await listPracticeAssessments({
          subjectEntityId: fixture.entity.id,
          dimension: "advocacy_partisanship",
        });
        expect(filtered).toHaveLength(1);
        expect(filtered[0]?.rating).toBe("partisan");
        expect(filtered[0]?.dimensionLabel).toBe("Advocacy / Partisanship");
      } finally {
        await cleanup({ entityId: fixture.entity.id, userId: fixture.user.id });
      }
    });

    it("requires two evidence references for reviewed status and stores provenance", async () => {
      if (!testDb) throw new Error("TEST_DATABASE_URL is required");
      const fixture = await createFixture();
      try {
        await expect(
          recordPracticeAssessment(
            baseInput(fixture.entity.id, { reviewStatus: "reviewed" }),
            day(1),
          ),
        ).rejects.toMatchObject({ code: "insufficient_evidence" });

        const reviewed = await recordPracticeAssessment(
          baseInput(fixture.entity.id, {
            reviewStatus: "reviewed",
            evidenceReferences: [
              baseInput(fixture.entity.id).evidenceReferences[0],
              secondReference,
            ],
          }),
          day(2),
        );
        expect(reviewed.reviewStatus).toBe("reviewed");
        expect(reviewed.evidenceCount).toBe(2);

        const evidence = await testDb
          .select()
          .from(evidenceItems)
          .where(eq(evidenceItems.sourceEntityId, fixture.entity.id));
        expect(evidence).toHaveLength(2);
        for (const row of evidence) {
          expect(row.provenance).toMatchObject({
            assessmentId: reviewed.id,
            dimension: "verification_transparency",
            methodologyVersionId: reviewed.methodologyVersionId,
            methodologyVersion: "ph-editorial-practice-v1",
          });
        }
        const links = await testDb
          .select()
          .from(editorialPracticeAssessmentEvidence)
          .where(
            eq(editorialPracticeAssessmentEvidence.assessmentId, reviewed.id),
          );
        expect(links).toHaveLength(2);

        const methodology = await testDb
          .select({ id: methodologyVersions.id })
          .from(methodologyVersions)
          .where(eq(methodologyVersions.version, "ph-editorial-practice-v1"));
        expect(methodology).toHaveLength(1);

        await expect(
          reviewPracticeAssessment(
            {
              assessmentId: reviewed.id,
              decision: "verify",
              rationale:
                "Confirmation attempt with only one reference must not be accepted.",
              evidenceReferences: [secondReference],
              reviewerLabel: "Second reviewer",
            },
            day(3),
          ),
        ).rejects.toMatchObject({ code: "insufficient_evidence" });
      } finally {
        await cleanup({ entityId: fixture.entity.id, userId: fixture.user.id });
      }
    });

    it("validates the dimension, rating, URLs, and bounded text", async () => {
      if (!testDb) throw new Error("TEST_DATABASE_URL is required");
      const fixture = await createFixture();
      try {
        await expect(
          recordPracticeAssessment(
            baseInput(fixture.entity.id, {
              dimension: "combined_score" as never,
            }),
            day(1),
          ),
        ).rejects.toThrow();

        await expect(
          recordPracticeAssessment(
            baseInput(fixture.entity.id, { rating: "partisan" }),
            day(1),
          ),
        ).rejects.toThrow(/Rating is not defined/);

        await expect(
          recordPracticeAssessment(
            baseInput(fixture.entity.id, {
              evidenceReferences: [
                {
                  sourceUrl: "https://user:secret@practice-test.example/x",
                  note: "Credentialed URLs must be rejected.",
                },
              ],
            }),
            day(1),
          ),
        ).rejects.toThrow(/credentials/i);

        await expect(
          recordPracticeAssessment(
            baseInput(fixture.entity.id, { scope: "x".repeat(201) }),
            day(1),
          ),
        ).rejects.toThrow();

        await expect(
          recordPracticeAssessment(
            baseInput(fixture.entity.id, { rationale: "too short" }),
            day(1),
          ),
        ).rejects.toThrow();

        await expect(
          recordPracticeAssessment(
            baseInput(fixture.entity.id, {
              periodStart: new Date("2025-12-31T00:00:00Z"),
              periodEnd: new Date("2025-01-01T00:00:00Z"),
            }),
            day(1),
          ),
        ).rejects.toMatchObject({ code: "invalid_period" });

        await expect(
          recordPracticeAssessment(
            baseInput(fixture.entity.id, {
              periodEnd: new Date("2099-01-01T00:00:00Z"),
            }),
            day(1),
          ),
        ).rejects.toMatchObject({ code: "future_period" });
      } finally {
        await cleanup({ entityId: fixture.entity.id, userId: fixture.user.id });
      }
    });

    it("appends superseding review rows and never mutates history", async () => {
      if (!testDb) throw new Error("TEST_DATABASE_URL is required");
      const fixture = await createFixture();
      try {
        const draft = await recordPracticeAssessment(
          baseInput(fixture.entity.id),
          day(1),
        );
        expect(draft.supersedesAssessmentId).toBeNull();
        const [before] = await testDb
          .select()
          .from(editorialPracticeAssessments)
          .where(eq(editorialPracticeAssessments.id, draft.id));

        const reviewed = await reviewPracticeAssessment(
          {
            assessmentId: draft.id,
            decision: "verify",
            rationale:
              "Second reviewer confirmed the evidence across the period and scope.",
            evidenceReferences: [
              secondReference,
              {
                sourceUrl: "https://practice-test.example/evidence-three",
                note: "Corrections history reviewed across a second period.",
              },
            ],
            reviewerLabel: "Second reviewer",
            reviewerUserId: fixture.user.id,
          },
          day(2),
        );
        expect(reviewed.reviewStatus).toBe("reviewed");
        expect(reviewed.dimension).toBe("verification_transparency");
        expect(reviewed.supersedesAssessmentId).toBe(draft.id);
        const [afterDraft] = await testDb
          .select()
          .from(editorialPracticeAssessments)
          .where(eq(editorialPracticeAssessments.id, draft.id));
        expect(afterDraft).toEqual(before);

        const disputed = await reviewPracticeAssessment(
          {
            assessmentId: reviewed.id,
            decision: "dispute",
            rationale:
              "The second reviewer found the evidence did not support the recorded rating.",
            evidenceReferences: [
              {
                sourceUrl: "https://practice-test.example/evidence-four",
                note: "Contradicting corrections page from the same period.",
              },
            ],
            reviewerLabel: "Third reviewer",
            reviewerUserId: fixture.user.id,
          },
          day(3),
        );
        expect(disputed.reviewStatus).toBe("disputed");
        expect(disputed.supersedesAssessmentId).toBe(reviewed.id);
        const [afterReviewed] = await testDb
          .select()
          .from(editorialPracticeAssessments)
          .where(eq(editorialPracticeAssessments.id, reviewed.id));
        expect(afterReviewed?.reviewStatus).toBe("reviewed");

        const rows = await testDb
          .select({ id: editorialPracticeAssessments.id })
          .from(editorialPracticeAssessments)
          .where(
            eq(editorialPracticeAssessments.subjectEntityId, fixture.entity.id),
          );
        expect(rows).toHaveLength(3);

        const audits = await testDb
          .select({ action: auditEvents.action })
          .from(auditEvents)
          .where(eq(auditEvents.actorUserId, fixture.user.id));
        expect(audits.map((audit) => audit.action)).toEqual(
          expect.arrayContaining([
            "practice.assessment.verified",
            "practice.assessment.disputed",
          ]),
        );

        const newest = await listPracticeAssessments({
          subjectEntityId: fixture.entity.id,
          limit: 1,
        });
        expect(newest[0]?.id).toBe(disputed.id);
      } finally {
        await cleanup({ entityId: fixture.entity.id, userId: fixture.user.id });
      }
    });

    it("separates reviewed findings from pending rows in the reader view", async () => {
      if (!testDb) throw new Error("TEST_DATABASE_URL is required");
      const fixture = await createFixture();
      try {
        const empty = await getPublisherPracticeView(fixture.entity.id);
        expect(empty.state).toBe("none");
        expect(empty.dimensions.every((entry) => entry.state === "none")).toBe(
          true,
        );
        expect(
          empty.dimensions.every((entry) => entry.reviewed.length === 0),
        ).toBe(true);
        expect(empty.unattributed).toEqual([]);
        expect(empty.separation).toContain("never a single combined score");

        const draft = await recordPracticeAssessment(
          baseInput(fixture.entity.id),
          day(1),
        );
        const pending = await getPublisherPracticeView(fixture.entity.id);
        expect(pending.state).toBe("under_review");
        for (const entry of pending.dimensions) {
          expect(entry.reviewed).toEqual([]);
        }
        const pendingDimension = pending.dimensions.find(
          (entry) => entry.dimension === "verification_transparency",
        );
        expect(pendingDimension?.state).toBe("under_review");
        expect(pendingDimension?.underReview.map((row) => row.id)).toEqual([
          draft.id,
        ]);

        const reviewed = await reviewPracticeAssessment(
          {
            assessmentId: draft.id,
            decision: "verify",
            rationale:
              "Independent review confirmed the recorded rating and scope.",
            evidenceReferences: [
              secondReference,
              {
                sourceUrl: "https://practice-test.example/evidence-three",
                note: "Second independent reference for the same period.",
              },
            ],
            reviewerLabel: "Second reviewer",
            reviewerUserId: fixture.user.id,
          },
          day(2),
        );
        const confirmed = await getPublisherPracticeView(fixture.entity.id);
        expect(confirmed.state).toBe("reviewed");
        const confirmedDimension = confirmed.dimensions.find(
          (entry) => entry.dimension === "verification_transparency",
        );
        expect(confirmedDimension?.reviewed.map((row) => row.id)).toEqual([
          reviewed.id,
        ]);
        expect(confirmedDimension?.underReview).toEqual([]);
        expect(
          confirmed.dimensions.flatMap((entry) =>
            entry.reviewed.map((row) => row.reviewStatus),
          ),
        ).toEqual(["reviewed"]);

        const disputed = await reviewPracticeAssessment(
          {
            assessmentId: reviewed.id,
            decision: "dispute",
            rationale:
              "A later reviewer found the evidence did not support the rating.",
            evidenceReferences: [
              {
                sourceUrl: "https://practice-test.example/evidence-four",
                note: "Contradicting corrections page from the same period.",
              },
            ],
            reviewerLabel: "Third reviewer",
            reviewerUserId: fixture.user.id,
          },
          day(3),
        );
        const reopened = await getPublisherPracticeView(fixture.entity.id);
        expect(reopened.state).toBe("under_review");
        expect(
          reopened.dimensions.every((entry) => entry.reviewed.length === 0),
        ).toBe(true);
        const reopenedDimension = reopened.dimensions.find(
          (entry) => entry.dimension === "verification_transparency",
        );
        expect(reopenedDimension?.underReview.map((row) => row.id)).toEqual([
          disputed.id,
        ]);
      } finally {
        await cleanup({ entityId: fixture.entity.id, userId: fixture.user.id });
      }
    });

    it("rejects unknown entities and unknown assessments", async () => {
      if (!testDb) throw new Error("TEST_DATABASE_URL is required");
      const fixture = await createFixture();
      try {
        await expect(
          recordPracticeAssessment(baseInput(randomUUID()), day(1)),
        ).rejects.toMatchObject({ code: "unknown_entity" });

        await expect(
          getPublisherPracticeView(randomUUID()),
        ).rejects.toBeInstanceOf(PracticeAssessmentError);

        await expect(
          reviewPracticeAssessment(
            {
              assessmentId: randomUUID(),
              decision: "verify",
              rationale:
                "Reviewing a row that does not exist must fail explicitly.",
              evidenceReferences: [secondReference],
              reviewerLabel: "Second reviewer",
            },
            day(2),
          ),
        ).rejects.toMatchObject({ code: "unknown_assessment" });
      } finally {
        await cleanup({ entityId: fixture.entity.id, userId: fixture.user.id });
      }
    });
  },
);

afterAll(async () => {
  await client?.end();
});
