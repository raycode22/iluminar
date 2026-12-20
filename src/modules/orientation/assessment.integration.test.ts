import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  analyticalAssessments,
  auditEvents,
  entities,
  evidenceItems,
  orientationAssessmentEvidence,
  orientationAssessments,
  users,
} from "@/server/db/schema";
import { editorialOrientationLabels } from "@/domain/media-intelligence";
import {
  getPublisherOrientationView,
  listOrientationAssessments,
  OrientationAssessmentError,
  recordOrientationAssessment,
  reviewOrientationAssessment,
  type RecordOrientationAssessmentInput,
} from "@/modules/orientation/assessment";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

const day = (value: number) => new Date(`2026-01-0${value}T00:00:00Z`);

async function createFixture(name = "Orientation Test Publisher") {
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
      email: `orientation-reviewer-${suffix}@example.test`,
      displayName: `Orientation Reviewer ${suffix}`,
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
    .select({ id: orientationAssessments.id })
    .from(orientationAssessments)
    .where(eq(orientationAssessments.subjectEntityId, input.entityId));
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
    .delete(orientationAssessments)
    .where(eq(orientationAssessments.subjectEntityId, input.entityId));
  await testDb
    .delete(evidenceItems)
    .where(eq(evidenceItems.sourceEntityId, input.entityId));
  await testDb.delete(entities).where(eq(entities.id, input.entityId));
  await testDb.delete(users).where(eq(users.id, input.userId));
}

function baseInput(
  subjectEntityId: string,
  overrides: Partial<RecordOrientationAssessmentInput> = {},
): RecordOrientationAssessmentInput {
  return {
    subjectEntityId,
    category: "institutional_corporate_center",
    state: "category_assigned",
    scope: "Publisher-level editorial orientation, national coverage",
    periodStart: new Date("2025-01-01T00:00:00Z"),
    periodEnd: new Date("2025-12-31T00:00:00Z"),
    confidence: 60,
    evidenceReferences: [
      {
        sourceUrl: "https://orientation-test.example/evidence-one",
        note: "Reviewed editorial page from the assessment period.",
      },
    ],
    rationale:
      "Several dated examples across the period show the recorded pattern; no single article drove the label.",
    reviewerLabel: "Test reviewer",
    ...overrides,
  };
}

const secondReference = {
  sourceUrl: "https://orientation-test.example/evidence-two",
  note: "Independent second review of the same period.",
};

function errorChainMessage(error: unknown): string {
  const messages: string[] = [];
  let current: unknown = error;
  while (current instanceof Error) {
    messages.push(current.message);
    current = (current as Error & { cause?: unknown }).cause;
  }
  return messages.join(" ");
}

async function expectConstraintViolation(
  run: () => Promise<unknown>,
  constraint: string,
) {
  let caught: unknown;
  try {
    await run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeDefined();
  expect(errorChainMessage(caught)).toContain(constraint);
}

integrationDescribe("orientation assessment on its authoritative table", () => {
  it("enforces coherent category and state combinations", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await createFixture();
    try {
      const assigned = await recordOrientationAssessment(
        baseInput(fixture.entity.id),
        day(1),
      );
      expect(assigned.category).toBe("institutional_corporate_center");
      expect(assigned.categoryLabel).toBe(
        editorialOrientationLabels.institutional_corporate_center,
      );
      expect(assigned.state).toBe("category_assigned");

      const unclassified = await recordOrientationAssessment(
        baseInput(fixture.entity.id, {
          category: null,
          state: "unclassified",
        }),
        day(2),
      );
      expect(unclassified.category).toBeNull();
      expect(unclassified.categoryLabel).toBeNull();

      await expect(
        recordOrientationAssessment(
          baseInput(fixture.entity.id, { category: null }),
          day(3),
        ),
      ).rejects.toThrow(/category is required/i);
      await expect(
        recordOrientationAssessment(
          baseInput(fixture.entity.id, {
            category: "mixed_issue_dependent",
            state: "under_review",
          }),
          day(3),
        ),
      ).rejects.toThrow(/only allowed/i);

      const insertValues = {
        subjectEntityId: fixture.entity.id,
        scope: "Direct table constraint probe",
        methodologyVersionId: assigned.methodologyVersionId,
        rationale: "Direct insert probes the authoritative check constraint.",
      };
      await expectConstraintViolation(
        () =>
          testDb.insert(orientationAssessments).values({
            ...insertValues,
            category: null,
            state: "category_assigned",
          }),
        "orientation_assessment_category_state_check",
      );
      await expectConstraintViolation(
        () =>
          testDb.insert(orientationAssessments).values({
            ...insertValues,
            category: "mixed_issue_dependent",
            state: "unclassified",
          }),
        "orientation_assessment_category_state_check",
      );

      const analytical = await testDb
        .select({ id: analyticalAssessments.id })
        .from(analyticalAssessments)
        .where(eq(analyticalAssessments.subjectEntityId, fixture.entity.id));
      expect(analytical).toEqual([]);
    } finally {
      await cleanup({ entityId: fixture.entity.id, userId: fixture.user.id });
    }
  });

  it("requires two evidence references for reviewed status and stores provenance", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await createFixture();
    try {
      await expect(
        recordOrientationAssessment(
          baseInput(fixture.entity.id, { reviewStatus: "reviewed" }),
          day(1),
        ),
      ).rejects.toMatchObject({ code: "insufficient_evidence" });

      const reviewed = await recordOrientationAssessment(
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
          methodologyVersionId: reviewed.methodologyVersionId,
          methodologyVersion: "ph-orientation-v1",
        });
      }
      const links = await testDb
        .select()
        .from(orientationAssessmentEvidence)
        .where(eq(orientationAssessmentEvidence.assessmentId, reviewed.id));
      expect(links).toHaveLength(2);

      const listed = await listOrientationAssessments({
        subjectEntityId: fixture.entity.id,
      });
      expect(listed).toHaveLength(1);
      expect(listed[0]?.evidenceCount).toBe(2);
      expect(listed[0]?.subjectEntityName).toContain(
        "Orientation Test Publisher",
      );
    } finally {
      await cleanup({ entityId: fixture.entity.id, userId: fixture.user.id });
    }
  });

  it("appends superseding rows and never mutates the prior assessment", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await createFixture();
    try {
      const draft = await recordOrientationAssessment(
        baseInput(fixture.entity.id),
        day(1),
      );
      expect(draft.supersedesAssessmentId).toBeNull();
      const [before] = await testDb
        .select()
        .from(orientationAssessments)
        .where(eq(orientationAssessments.id, draft.id));

      const reviewed = await reviewOrientationAssessment(
        {
          assessmentId: draft.id,
          decision: "verify",
          rationale:
            "Second reviewer confirmed the evidence across the period and scope.",
          evidenceReferences: [
            secondReference,
            {
              sourceUrl: "https://orientation-test.example/evidence-three",
              note: "Counterexample review across a different issue.",
            },
          ],
          reviewerLabel: "Second reviewer",
          reviewerUserId: fixture.user.id,
        },
        day(2),
      );
      expect(reviewed.reviewStatus).toBe("reviewed");
      expect(reviewed.supersedesAssessmentId).toBe(draft.id);
      const [afterDraft] = await testDb
        .select()
        .from(orientationAssessments)
        .where(eq(orientationAssessments.id, draft.id));
      expect(afterDraft).toEqual(before);

      const disputed = await reviewOrientationAssessment(
        {
          assessmentId: reviewed.id,
          decision: "dispute",
          rationale:
            "The second reviewer found the evidence did not support the recorded category.",
          evidenceReferences: [
            {
              sourceUrl: "https://orientation-test.example/evidence-four",
              note: "Contradicting editorial page from the same period.",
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
        .from(orientationAssessments)
        .where(eq(orientationAssessments.id, reviewed.id));
      expect(afterReviewed?.reviewStatus).toBe("reviewed");

      const rows = await testDb
        .select({ id: orientationAssessments.id })
        .from(orientationAssessments)
        .where(eq(orientationAssessments.subjectEntityId, fixture.entity.id));
      expect(rows).toHaveLength(3);

      const audits = await testDb
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(eq(auditEvents.actorUserId, fixture.user.id));
      expect(audits.map((audit) => audit.action)).toEqual(
        expect.arrayContaining([
          "orientation.assessment.verified",
          "orientation.assessment.disputed",
        ]),
      );

      const newest = await listOrientationAssessments({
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
      expect(await getPublisherOrientationView(fixture.entity.id)).toEqual({
        state: "none",
        reviewed: [],
        underReview: [],
      });

      const draft = await recordOrientationAssessment(
        baseInput(fixture.entity.id),
        day(1),
      );
      const pending = await getPublisherOrientationView(fixture.entity.id);
      expect(pending.state).toBe("under_review");
      expect(pending.reviewed).toEqual([]);
      expect(pending.underReview.map((entry) => entry.id)).toEqual([draft.id]);

      const reviewed = await reviewOrientationAssessment(
        {
          assessmentId: draft.id,
          decision: "verify",
          rationale:
            "Independent review confirmed the recorded category and scope.",
          evidenceReferences: [
            secondReference,
            {
              sourceUrl: "https://orientation-test.example/evidence-three",
              note: "Second independent reference for the same period.",
            },
          ],
          reviewerLabel: "Second reviewer",
          reviewerUserId: fixture.user.id,
        },
        day(2),
      );
      const confirmed = await getPublisherOrientationView(fixture.entity.id);
      expect(confirmed.state).toBe("reviewed");
      expect(confirmed.reviewed.map((entry) => entry.id)).toEqual([
        reviewed.id,
      ]);
      expect(confirmed.underReview).toEqual([]);

      const disputed = await reviewOrientationAssessment(
        {
          assessmentId: reviewed.id,
          decision: "dispute",
          rationale:
            "A later reviewer found the evidence did not support the category.",
          evidenceReferences: [
            {
              sourceUrl: "https://orientation-test.example/evidence-four",
              note: "Contradicting editorial page from the same period.",
            },
          ],
          reviewerLabel: "Third reviewer",
          reviewerUserId: fixture.user.id,
        },
        day(3),
      );
      const reopened = await getPublisherOrientationView(fixture.entity.id);
      expect(reopened.state).toBe("under_review");
      expect(reopened.reviewed).toEqual([]);
      expect(reopened.underReview.map((entry) => entry.id)).toEqual([
        disputed.id,
      ]);
    } finally {
      await cleanup({ entityId: fixture.entity.id, userId: fixture.user.id });
    }
  });

  it("rejects unknown entities, invalid periods, future ends, and credentialed URLs", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const fixture = await createFixture();
    try {
      await expect(
        recordOrientationAssessment(baseInput(randomUUID()), day(1)),
      ).rejects.toMatchObject({ code: "unknown_entity" });
      await expect(
        recordOrientationAssessment(
          baseInput(fixture.entity.id, {
            periodStart: new Date("2025-12-31T00:00:00Z"),
            periodEnd: new Date("2025-01-01T00:00:00Z"),
          }),
          day(1),
        ),
      ).rejects.toMatchObject({ code: "invalid_period" });
      await expect(
        recordOrientationAssessment(
          baseInput(fixture.entity.id, {
            periodEnd: new Date("2026-02-01T00:00:00Z"),
          }),
          day(1),
        ),
      ).rejects.toMatchObject({ code: "future_period" });
      await expect(
        recordOrientationAssessment(
          baseInput(fixture.entity.id, {
            evidenceReferences: [
              {
                sourceUrl: "https://user:secret@orientation-test.example/x",
                note: "Credentialed URLs must be rejected.",
              },
            ],
          }),
          day(1),
        ),
      ).rejects.toThrow(/credentials/i);
      await expect(
        recordOrientationAssessment(
          baseInput(fixture.entity.id, { scope: "x".repeat(201) }),
          day(1),
        ),
      ).rejects.toThrow();
      await expect(
        reviewOrientationAssessment(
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
      await expect(
        getPublisherOrientationView(randomUUID()),
      ).rejects.toBeInstanceOf(OrientationAssessmentError);
    } finally {
      await cleanup({ entityId: fixture.entity.id, userId: fixture.user.id });
    }
  });
});

afterAll(async () => {
  await client?.end();
});
