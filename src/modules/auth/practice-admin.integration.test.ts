import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { count, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import {
  GET as listPractice,
  POST as recordPractice,
} from "@/app/api/admin/practice/route";
import { POST as reviewPractice } from "@/app/api/admin/practice/[assessmentId]/review/route";
import { hashPassword } from "@/modules/auth/password";
import type { IluminarRole } from "@/modules/auth/roles";
import {
  SESSION_COOKIE,
  createSessionToken,
  hashToken,
} from "@/modules/auth/session";
import {
  auditEvents,
  editorialPracticeAssessments,
  entities,
  evidenceItems,
  sessions,
  users,
} from "@/server/db/schema";
import * as schema from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

function jsonRequest(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Request {
  return new Request(url, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function reviewContext(assessmentId: string) {
  return { params: Promise.resolve({ assessmentId }) };
}

async function createSessionUser(role: IluminarRole) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const credentials = await hashPassword("long-secure-password");
  const [user] = await testDb
    .insert(users)
    .values({
      email: `practice-admin-${role}-${randomUUID()}@example.test`,
      displayName: `Synthetic practice ${role}`,
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
      role,
    })
    .returning({ id: users.id, displayName: users.displayName });
  const token = createSessionToken();
  await testDb.insert(sessions).values({
    tokenHash: hashToken(token),
    userId: user.id,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  return {
    userId: user.id,
    displayName: user.displayName,
    headers: { cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}` },
  };
}

type AssessmentSummary = {
  id: string;
  subjectEntityId: string;
  subjectEntityName: string;
  dimension: string | null;
  dimensionLabel: string | null;
  rating: string | null;
  ratingLabel: string | null;
  scope: string;
  periodStart: string | null;
  periodEnd: string | null;
  confidence: number | null;
  reviewStatus: string;
  reviewedByUserId: string | null;
  supersedesAssessmentId: string | null;
  methodologyVersionId: string;
  methodologyVersion: string;
  evidenceCount: number;
};

type AssessmentBody = { data: AssessmentSummary };
type ListBody = { data: AssessmentSummary[] };
type ErrorBody = {
  error: { code: string; details?: { path: (string | number)[] }[] };
};

const validRecord = (entityId: string) => ({
  subjectEntityId: entityId,
  dimension: "verification_transparency",
  rating: "standard_editorial",
  scope: "Integration test scope",
  periodStart: "2025-01-01T00:00:00.000Z",
  periodEnd: "2025-06-01T00:00:00.000Z",
  confidence: 40,
  evidenceReferences: [
    {
      sourceUrl: "https://evidence.example.test/practice-one",
      note: "Synthetic supporting material",
    },
  ],
  rationale: "Integration test editorial-practice assessment.",
});

const secondReference = {
  sourceUrl: "https://evidence.example.test/practice-two",
  note: "Synthetic second supporting material",
};

integrationDescribe("editorial-practice administration", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("adapts Core's single-dimension contract with roles, validation, and superseding reviews", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createSessionUser("administrator");
    const editor = await createSessionUser("editor");
    const reviewer = await createSessionUser("reviewer");
    const readOnly = await createSessionUser("read_only");
    const userIds = [
      administrator.userId,
      editor.userId,
      reviewer.userId,
      readOnly.userId,
    ];
    const suffix = randomUUID();
    const [entity] = await testDb
      .insert(entities)
      .values({
        entityType: "publisher",
        canonicalName: `Synthetic Practice Publisher ${suffix}`,
      })
      .returning({ id: entities.id, canonicalName: entities.canonicalName });
    const record = validRecord(entity.id);

    try {
      const listUrl = `http://localhost/api/admin/practice?subjectEntityId=${entity.id}`;

      // Session required on every handler.
      expect((await listPractice(new Request(listUrl))).status).toBe(401);
      expect(
        (
          await recordPractice(
            jsonRequest("http://localhost/api/admin/practice", {}, record),
          )
        ).status,
      ).toBe(401);
      expect(
        (
          await reviewPractice(
            jsonRequest(
              `http://localhost/api/admin/practice/${randomUUID()}/review`,
              {},
              {
                decision: "verify",
                rationale: "Unauthenticated review attempt.",
              },
            ),
            reviewContext(randomUUID()),
          )
        ).status,
      ).toBe(401);

      // A cross-origin mutation is rejected before any authorization work.
      expect(
        (
          await recordPractice(
            jsonRequest(
              "http://localhost/api/admin/practice",
              { origin: "https://evil.example" },
              record,
            ),
          )
        ).status,
      ).toBe(403);

      // Reviewer and read-only are denied; the guard is administrator/editor.
      expect(
        (
          await listPractice(
            new Request(listUrl, { headers: reviewer.headers }),
          )
        ).status,
      ).toBe(403);
      for (const account of [reviewer, readOnly]) {
        expect(
          (
            await recordPractice(
              jsonRequest(
                "http://localhost/api/admin/practice",
                account.headers,
                record,
              ),
            )
          ).status,
        ).toBe(403);
        expect(
          (
            await reviewPractice(
              jsonRequest(
                `http://localhost/api/admin/practice/${randomUUID()}/review`,
                account.headers,
                {
                  decision: "verify",
                  rationale: "Role-denied review rationale.",
                  evidenceReferences: [secondReference],
                },
              ),
              reviewContext(randomUUID()),
            )
          ).status,
        ).toBe(403);
      }
      expect(
        (await listPractice(new Request(listUrl, { headers: editor.headers })))
          .status,
      ).toBe(200);

      // One dimension per assessment with a controlled rating.
      const invalidUuid = await recordPractice(
        jsonRequest(
          "http://localhost/api/admin/practice",
          administrator.headers,
          {
            ...record,
            subjectEntityId: "not-a-uuid",
          },
        ),
      );
      expect(invalidUuid.status).toBe(400);
      const invalidUuidBody = (await invalidUuid.json()) as ErrorBody;
      expect(invalidUuidBody.error.code).toBe("VALIDATION_ERROR");
      expect(
        invalidUuidBody.error.details?.some((issue) =>
          issue.path.includes("subjectEntityId"),
        ),
      ).toBe(true);

      for (const [label, body] of [
        ["missing dimension", { ...record, dimension: undefined }],
        ["unknown dimension", { ...record, dimension: "combined_score" }],
        ["rating from another dimension", { ...record, rating: "partisan" }],
        ["empty evidence", { ...record, evidenceReferences: [] }],
        ["short rationale", { ...record, rationale: "too short" }],
      ] as const) {
        const rejected = await recordPractice(
          jsonRequest(
            "http://localhost/api/admin/practice",
            administrator.headers,
            body,
          ),
        );
        expect(rejected.status, label).toBe(400);
      }

      const invalidRating = await recordPractice(
        jsonRequest(
          "http://localhost/api/admin/practice",
          administrator.headers,
          {
            ...record,
            rating: "partisan",
          },
        ),
      );
      const invalidRatingBody = (await invalidRating.json()) as ErrorBody;
      expect(
        invalidRatingBody.error.details?.some((issue) =>
          issue.path.includes("rating"),
        ),
      ).toBe(true);

      const credentialUrl = await recordPractice(
        jsonRequest(
          "http://localhost/api/admin/practice",
          administrator.headers,
          {
            ...record,
            evidenceReferences: [
              {
                sourceUrl: "https://user:secret@evidence.example.test/practice",
                note: "Synthetic credential-bearing material",
              },
            ],
          },
        ),
      );
      expect(credentialUrl.status).toBe(400);

      // Client identity is rejected by the strict body, never trusted.
      const clientIdentity = await recordPractice(
        jsonRequest(
          "http://localhost/api/admin/practice",
          administrator.headers,
          {
            ...record,
            reviewerUserId: administrator.userId,
          },
        ),
      );
      expect(clientIdentity.status).toBe(400);

      const unknownEntity = await recordPractice(
        jsonRequest(
          "http://localhost/api/admin/practice",
          administrator.headers,
          {
            ...record,
            subjectEntityId: randomUUID(),
          },
        ),
      );
      expect(unknownEntity.status).toBe(404);
      expect(((await unknownEntity.json()) as ErrorBody).error.code).toBe(
        "SUBJECT_NOT_FOUND",
      );

      const invertedPeriod = await recordPractice(
        jsonRequest(
          "http://localhost/api/admin/practice",
          administrator.headers,
          {
            ...record,
            periodStart: "2025-06-01T00:00:00.000Z",
            periodEnd: "2025-01-01T00:00:00.000Z",
          },
        ),
      );
      expect(invertedPeriod.status).toBe(400);
      expect(((await invertedPeriod.json()) as ErrorBody).error.code).toBe(
        "INVALID_PERIOD",
      );

      const futurePeriod = await recordPractice(
        jsonRequest(
          "http://localhost/api/admin/practice",
          administrator.headers,
          {
            ...record,
            periodEnd: "2099-01-01T00:00:00.000Z",
          },
        ),
      );
      expect(futurePeriod.status).toBe(400);
      expect(((await futurePeriod.json()) as ErrorBody).error.code).toBe(
        "FUTURE_PERIOD",
      );

      // A reviewed row needs two evidence references in Core's contract.
      const reviewedWithoutEnough = await recordPractice(
        jsonRequest(
          "http://localhost/api/admin/practice",
          administrator.headers,
          {
            ...record,
            reviewStatus: "reviewed",
          },
        ),
      );
      expect(reviewedWithoutEnough.status).toBe(400);
      expect(
        ((await reviewedWithoutEnough.json()) as ErrorBody).error.code,
      ).toBe("INSUFFICIENT_EVIDENCE");

      const recorded = await recordPractice(
        jsonRequest(
          "http://localhost/api/admin/practice",
          administrator.headers,
          record,
        ),
      );
      expect(recorded.status).toBe(201);
      const recordedText = await recorded.text();
      expect(recordedText).not.toMatch(
        /passwordHash|passwordSalt|tokenHash|provenance|collector/,
      );
      const recordedBody = JSON.parse(recordedText) as AssessmentBody;
      const assessmentId = recordedBody.data.id;
      expect(recordedBody.data.dimension).toBe("verification_transparency");
      expect(recordedBody.data.dimensionLabel).toBe(
        "Verification / Transparency",
      );
      expect(recordedBody.data.rating).toBe("standard_editorial");
      expect(recordedBody.data.ratingLabel).toBe("Standard Editorial");
      expect(recordedBody.data.subjectEntityName).toBe(entity.canonicalName);
      expect(recordedBody.data.reviewStatus).toBe("draft");
      expect(recordedBody.data.reviewedByUserId).toBe(administrator.userId);
      expect(recordedBody.data.evidenceCount).toBe(1);
      expect(recordedBody.data.methodologyVersion).toBe(
        "ph-editorial-practice-v1",
      );

      const recordedAudit = await testDb
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(eq(auditEvents.targetId, assessmentId));
      expect(recordedAudit.map((row) => row.action)).toContain(
        "practice.assessment.recorded",
      );

      // Core's flat, bounded list contract.
      const listed = await listPractice(
        new Request(
          `http://localhost/api/admin/practice?subjectEntityId=${entity.id}&limit=200`,
          { headers: administrator.headers },
        ),
      );
      expect(listed.status).toBe(200);
      const listedBody = (await listed.json()) as ListBody;
      expect(Object.keys(listedBody).sort()).toEqual(["data"]);
      expect(listedBody.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: assessmentId,
            subjectEntityName: entity.canonicalName,
            dimension: "verification_transparency",
            evidenceCount: 1,
          }),
        ]),
      );

      const byDimension = await listPractice(
        new Request(
          `http://localhost/api/admin/practice?subjectEntityId=${entity.id}&dimension=advocacy_partisanship`,
          { headers: administrator.headers },
        ),
      );
      expect(byDimension.status).toBe(200);
      expect(((await byDimension.json()) as ListBody).data).toEqual([]);

      const byStatus = await listPractice(
        new Request(
          `http://localhost/api/admin/practice?subjectEntityId=${entity.id}&reviewStatus=draft&limit=1`,
          { headers: administrator.headers },
        ),
      );
      expect(byStatus.status).toBe(200);
      const byStatusBody = (await byStatus.json()) as ListBody;
      expect(byStatusBody.data).toHaveLength(1);
      expect(byStatusBody.data[0]?.reviewStatus).toBe("draft");

      for (const query of [
        "limit=0",
        "limit=201",
        "reviewStatus=nope",
        "dimension=nope",
        "subjectEntityId=not-a-uuid",
      ]) {
        const rejected = await listPractice(
          new Request(`http://localhost/api/admin/practice?${query}`, {
            headers: administrator.headers,
          }),
        );
        expect(rejected.status, query).toBe(400);
      }

      // Review validation and target resolution.
      const invalidReviewUuid = await reviewPractice(
        jsonRequest(
          "http://localhost/api/admin/practice/not-a-uuid/review",
          administrator.headers,
          {
            decision: "verify",
            rationale: "Integration test invalid UUID rationale.",
            evidenceReferences: [secondReference],
          },
        ),
        reviewContext("not-a-uuid"),
      );
      expect(invalidReviewUuid.status).toBe(400);

      const unknown = await reviewPractice(
        jsonRequest(
          `http://localhost/api/admin/practice/${randomUUID()}/review`,
          administrator.headers,
          {
            decision: "verify",
            rationale: "Integration test unknown assessment.",
            evidenceReferences: [secondReference],
          },
        ),
        reviewContext(randomUUID()),
      );
      expect(unknown.status).toBe(404);
      expect(((await unknown.json()) as ErrorBody).error.code).toBe(
        "ASSESSMENT_NOT_FOUND",
      );

      const clientLabel = await reviewPractice(
        jsonRequest(
          `http://localhost/api/admin/practice/${assessmentId}/review`,
          administrator.headers,
          {
            decision: "verify",
            rationale: "Integration test client label rationale.",
            evidenceReferences: [secondReference],
            reviewerLabel: "Forged label",
          },
        ),
        reviewContext(assessmentId),
      );
      expect(clientLabel.status).toBe(400);

      const reviewWithoutEvidence = await reviewPractice(
        jsonRequest(
          `http://localhost/api/admin/practice/${assessmentId}/review`,
          administrator.headers,
          {
            decision: "verify",
            rationale: "Integration test missing evidence.",
          },
        ),
        reviewContext(assessmentId),
      );
      expect(reviewWithoutEvidence.status).toBe(400);

      const verifyWithoutEnough = await reviewPractice(
        jsonRequest(
          `http://localhost/api/admin/practice/${assessmentId}/review`,
          administrator.headers,
          {
            decision: "verify",
            rationale: "Integration test verification rationale.",
            evidenceReferences: [secondReference],
          },
        ),
        reviewContext(assessmentId),
      );
      expect(verifyWithoutEnough.status).toBe(400);
      expect(((await verifyWithoutEnough.json()) as ErrorBody).error.code).toBe(
        "INSUFFICIENT_EVIDENCE",
      );

      const reviewed = await reviewPractice(
        jsonRequest(
          `http://localhost/api/admin/practice/${assessmentId}/review`,
          editor.headers,
          {
            decision: "verify",
            rationale: "Integration test verification rationale.",
            evidenceReferences: [
              secondReference,
              {
                sourceUrl: "https://evidence.example.test/practice-three",
                note: "Synthetic third supporting material",
              },
            ],
          },
        ),
        reviewContext(assessmentId),
      );
      expect(reviewed.status).toBe(200);
      const reviewedBody = (await reviewed.json()) as AssessmentBody;
      expect(reviewedBody.data.reviewStatus).toBe("reviewed");
      expect(reviewedBody.data.reviewedByUserId).toBe(editor.userId);
      expect(reviewedBody.data.supersedesAssessmentId).toBe(assessmentId);
      expect(reviewedBody.data.id).not.toBe(assessmentId);
      expect(reviewedBody.data.evidenceCount).toBe(2);

      const reviewedAudit = await testDb
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(eq(auditEvents.targetId, reviewedBody.data.id));
      expect(reviewedAudit.map((row) => row.action)).toContain(
        "practice.assessment.verified",
      );

      // The original row is untouched; the review is a new row.
      const [original] = await testDb
        .select({
          reviewStatus: editorialPracticeAssessments.reviewStatus,
        })
        .from(editorialPracticeAssessments)
        .where(eq(editorialPracticeAssessments.id, assessmentId));
      expect(original.reviewStatus).toBe("draft");
      const [{ value: supersedingRows }] = await testDb
        .select({ value: count() })
        .from(editorialPracticeAssessments)
        .where(
          eq(editorialPracticeAssessments.supersedesAssessmentId, assessmentId),
        );
      expect(Number(supersedingRows)).toBe(1);

      // Reviewing an already-reviewed row is allowed: it appends again.
      const disputed = await reviewPractice(
        jsonRequest(
          `http://localhost/api/admin/practice/${reviewedBody.data.id}/review`,
          administrator.headers,
          {
            decision: "dispute",
            rationale: "Integration test dispute rationale.",
            evidenceReferences: [
              {
                sourceUrl: "https://evidence.example.test/practice-counter",
                note: "Synthetic counterevidence material",
              },
            ],
          },
        ),
        reviewContext(reviewedBody.data.id),
      );
      expect(disputed.status).toBe(200);
      const disputedBody = (await disputed.json()) as AssessmentBody;
      expect(disputedBody.data.reviewStatus).toBe("disputed");
      expect(disputedBody.data.supersedesAssessmentId).toBe(
        reviewedBody.data.id,
      );
      const disputedAudit = await testDb
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(eq(auditEvents.targetId, disputedBody.data.id));
      expect(disputedAudit.map((row) => row.action)).toContain(
        "practice.assessment.disputed",
      );

      // A stored row that does not identify exactly one dimension is a 409.
      const [malformed] = await testDb
        .insert(editorialPracticeAssessments)
        .values({
          subjectEntityId: entity.id,
          scope: "Integration test unattributed scope",
          methodologyVersionId: recordedBody.data.methodologyVersionId,
          rationale:
            "Integration test stored row without one practice dimension.",
          reviewStatus: "draft",
        })
        .returning({ id: editorialPracticeAssessments.id });
      const unreviewable = await reviewPractice(
        jsonRequest(
          `http://localhost/api/admin/practice/${malformed.id}/review`,
          administrator.headers,
          {
            decision: "verify",
            rationale: "Integration test unattributed review rationale.",
            evidenceReferences: [secondReference],
          },
        ),
        reviewContext(malformed.id),
      );
      expect(unreviewable.status).toBe(409);
      expect(((await unreviewable.json()) as ErrorBody).error.code).toBe(
        "INVALID_DIMENSION",
      );
    } finally {
      await testDb
        .delete(auditEvents)
        .where(inArray(auditEvents.actorUserId, userIds));
      await testDb
        .delete(editorialPracticeAssessments)
        .where(eq(editorialPracticeAssessments.subjectEntityId, entity.id));
      await testDb
        .delete(evidenceItems)
        .where(eq(evidenceItems.sourceEntityId, entity.id));
      // The shared practice methodology row is intentionally kept: it is the
      // app's own published methodology identity and other suites reuse it.
      await testDb.delete(entities).where(eq(entities.id, entity.id));
      await testDb.delete(users).where(inArray(users.id, userIds));
    }
  });
});
