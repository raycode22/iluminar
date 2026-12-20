import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { count, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import {
  GET as listOrientation,
  POST as proposeOrientation,
} from "@/app/api/admin/orientation/route";
import { POST as reviewOrientation } from "@/app/api/admin/orientation/[assessmentId]/review/route";
import { hashPassword } from "@/modules/auth/password";
import {
  SESSION_COOKIE,
  createSessionToken,
  hashToken,
} from "@/modules/auth/session";
import {
  auditEvents,
  entities,
  evidenceItems,
  orientationAssessments,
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

async function createSessionUser(role: "administrator" | "editor") {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const credentials = await hashPassword("long-secure-password");
  const [user] = await testDb
    .insert(users)
    .values({
      email: `orientation-admin-${randomUUID()}@example.test`,
      displayName: `Synthetic orientation ${role}`,
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
      role,
    })
    .returning({ id: users.id });
  const token = createSessionToken();
  await testDb.insert(sessions).values({
    tokenHash: hashToken(token),
    userId: user.id,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  return {
    userId: user.id,
    headers: { cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}` },
  };
}

integrationDescribe("orientation administration", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("keeps the flat contract, session identity, and superseding review", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createSessionUser("administrator");
    const editor = await createSessionUser("editor");
    const suffix = randomUUID();
    const [entity] = await testDb
      .insert(entities)
      .values({
        entityType: "publisher",
        canonicalName: `Synthetic Orientation Publisher ${suffix}`,
      })
      .returning({ id: entities.id });
    try {
      // Administrator-only enforcement on every handler.
      const unauthenticated = await listOrientation(
        new Request("http://localhost/api/admin/orientation"),
      );
      expect(unauthenticated.status).toBe(401);
      const editorList = await listOrientation(
        new Request("http://localhost/api/admin/orientation", {
          headers: editor.headers,
        }),
      );
      expect(editorList.status).toBe(403);
      const editorPropose = await proposeOrientation(
        jsonRequest("http://localhost/api/admin/orientation", editor.headers, {
          subjectEntityId: randomUUID(),
        }),
      );
      expect(editorPropose.status).toBe(403);
      const editorReview = await reviewOrientation(
        jsonRequest(
          `http://localhost/api/admin/orientation/${randomUUID()}/review`,
          editor.headers,
          { decision: "verify" },
        ),
        { params: Promise.resolve({ assessmentId: randomUUID() }) },
      );
      expect(editorReview.status).toBe(403);

      // Validation maps to 400 with field issues; unknown entity maps to 404.
      const invalid = await proposeOrientation(
        jsonRequest(
          "http://localhost/api/admin/orientation",
          administrator.headers,
          { subjectEntityId: "not-a-uuid" },
        ),
      );
      expect(invalid.status).toBe(400);
      const invalidBody = (await invalid.json()) as {
        error: { code: string; details: { path: unknown[] }[] };
      };
      expect(invalidBody.error.code).toBe("VALIDATION_ERROR");
      expect(
        invalidBody.error.details.some((issue) =>
          issue.path.includes("subjectEntityId"),
        ),
      ).toBe(true);

      const unknownEntity = await proposeOrientation(
        jsonRequest(
          "http://localhost/api/admin/orientation",
          administrator.headers,
          {
            subjectEntityId: randomUUID(),
            state: "unclassified",
            scope: "Integration test scope",
            evidenceReferences: [],
            rationale: "Integration test unknown entity proposal.",
          },
        ),
      );
      expect(unknownEntity.status).toBe(404);

      // A client can never supply reviewer identity.
      const clientIdentity = await proposeOrientation(
        jsonRequest(
          "http://localhost/api/admin/orientation",
          administrator.headers,
          {
            subjectEntityId: entity.id,
            state: "unclassified",
            scope: "Integration test scope",
            evidenceReferences: [],
            rationale: "Integration test client identity proposal.",
            reviewerUserId: administrator.userId,
          },
        ),
      );
      expect(clientIdentity.status).toBe(400);

      const proposed = await proposeOrientation(
        jsonRequest(
          "http://localhost/api/admin/orientation",
          administrator.headers,
          {
            subjectEntityId: entity.id,
            category: "institutional_corporate_center",
            state: "category_assigned",
            scope: "Integration test scope",
            issueContext: "Synthetic issue context",
            periodStart: "2026-01-01T00:00:00.000Z",
            periodEnd: "2026-06-01T00:00:00.000Z",
            confidence: 40,
            evidenceReferences: [
              {
                sourceUrl: "https://evidence.example.test/one",
                note: "Synthetic supporting material",
              },
            ],
            rationale: "Integration test orientation proposal.",
          },
        ),
      );
      expect(proposed.status).toBe(201);
      const proposedText = await proposed.text();
      expect(proposedText).not.toContain("passwordHash");
      expect(proposedText).not.toContain("passwordSalt");
      const proposedBody = JSON.parse(proposedText) as {
        data: {
          id: string;
          methodologyVersionId: string;
          reviewedByUserId: string;
          reviewStatus: string;
        };
      };
      const assessmentId = proposedBody.data.id;
      expect(proposedBody.data.reviewedByUserId).toBe(administrator.userId);
      expect(proposedBody.data.reviewStatus).toBe("draft");

      // Flat list contract: no nested data.data and no stand-in metadata.
      const listed = await listOrientation(
        new Request("http://localhost/api/admin/orientation?limit=50", {
          headers: administrator.headers,
        }),
      );
      expect(listed.status).toBe(200);
      const listedBody = (await listed.json()) as {
        data: { id: string; subjectName: string }[];
        reviewableCount: number;
        categories: { value: string; label: string }[];
        states: { value: string; label: string }[];
      };
      expect(Object.keys(listedBody).sort()).toEqual([
        "categories",
        "data",
        "reviewableCount",
        "states",
      ]);
      expect(Array.isArray(listedBody.data)).toBe(true);
      expect(listedBody.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: assessmentId,
            subjectName: expect.any(String),
          }),
        ]),
      );
      expect(listedBody.reviewableCount).toBeGreaterThanOrEqual(1);
      expect(listedBody.categories).toContainEqual({
        value: "institutional_corporate_center",
        label: "Institutional / Corporate Center",
      });
      expect(listedBody.states).toContainEqual({
        value: "category_assigned",
        label: "Category Assigned",
      });

      const filtered = await listOrientation(
        new Request(
          "http://localhost/api/admin/orientation?reviewStatus=draft&limit=1",
          { headers: administrator.headers },
        ),
      );
      expect(filtered.status).toBe(200);
      const filteredBody = (await filtered.json()) as {
        data: { reviewStatus: string }[];
      };
      expect(filteredBody.data.length).toBeLessThanOrEqual(1);
      for (const row of filteredBody.data) {
        expect(row.reviewStatus).toBe("draft");
      }

      for (const query of ["limit=0", "limit=51", "reviewStatus=nope"]) {
        const rejected = await listOrientation(
          new Request(`http://localhost/api/admin/orientation?${query}`, {
            headers: administrator.headers,
          }),
        );
        expect(rejected.status, query).toBe(400);
      }

      const invalidUuid = await reviewOrientation(
        jsonRequest(
          "http://localhost/api/admin/orientation/not-a-uuid/review",
          administrator.headers,
          {
            decision: "verify",
            rationale: "Integration test invalid UUID rationale.",
            evidenceReferences: [],
          },
        ),
        { params: Promise.resolve({ assessmentId: "not-a-uuid" }) },
      );
      expect(invalidUuid.status).toBe(400);

      const unknown = await reviewOrientation(
        jsonRequest(
          `http://localhost/api/admin/orientation/${randomUUID()}/review`,
          administrator.headers,
          {
            decision: "verify",
            rationale: "Integration test unknown assessment.",
            evidenceReferences: [],
          },
        ),
        { params: Promise.resolve({ assessmentId: randomUUID() }) },
      );
      expect(unknown.status).toBe(404);

      const clientLabel = await reviewOrientation(
        jsonRequest(
          `http://localhost/api/admin/orientation/${assessmentId}/review`,
          administrator.headers,
          {
            decision: "verify",
            rationale: "Integration test client label rationale.",
            evidenceReferences: [],
            reviewerLabel: "Forged label",
          },
        ),
        { params: Promise.resolve({ assessmentId }) },
      );
      expect(clientLabel.status).toBe(400);

      const reviewed = await reviewOrientation(
        jsonRequest(
          `http://localhost/api/admin/orientation/${assessmentId}/review`,
          administrator.headers,
          {
            decision: "verify",
            rationale: "Integration test verification rationale.",
            evidenceReferences: [
              {
                sourceUrl: "https://evidence.example.test/two",
                note: "Synthetic verification material",
              },
            ],
          },
        ),
        { params: Promise.resolve({ assessmentId }) },
      );
      expect(reviewed.status).toBe(200);
      const reviewedBody = (await reviewed.json()) as {
        data: {
          id: string;
          reviewedByUserId: string;
          reviewStatus: string;
          supersedesAssessmentId: string;
        };
      };
      expect(reviewedBody.data.reviewStatus).toBe("reviewed");
      expect(reviewedBody.data.reviewedByUserId).toBe(administrator.userId);
      expect(reviewedBody.data.supersedesAssessmentId).toBe(assessmentId);
      expect(reviewedBody.data.id).not.toBe(assessmentId);

      // The original row is untouched; the review is a new row.
      const [original] = await testDb
        .select({ reviewStatus: orientationAssessments.reviewStatus })
        .from(orientationAssessments)
        .where(eq(orientationAssessments.id, assessmentId));
      expect(original.reviewStatus).toBe("draft");
      const [{ value: supersedingRows }] = await testDb
        .select({ value: count() })
        .from(orientationAssessments)
        .where(eq(orientationAssessments.supersedesAssessmentId, assessmentId));
      expect(Number(supersedingRows)).toBe(1);

      const repeated = await reviewOrientation(
        jsonRequest(
          `http://localhost/api/admin/orientation/${assessmentId}/review`,
          administrator.headers,
          {
            decision: "dispute",
            rationale: "Integration test repeated review rationale.",
            evidenceReferences: [],
          },
        ),
        { params: Promise.resolve({ assessmentId }) },
      );
      expect(repeated.status).toBe(409);

      // A row already outside the reviewable states is not reviewable.
      const [nonReviewable] = await testDb
        .insert(orientationAssessments)
        .values({
          subjectEntityId: entity.id,
          state: "unclassified",
          scope: "Integration test non-reviewable scope",
          methodologyVersionId: proposedBody.data.methodologyVersionId,
          rationale: "Integration test non-reviewable assessment.",
          reviewStatus: "reviewed",
        })
        .returning({ id: orientationAssessments.id });
      const rejectedReview = await reviewOrientation(
        jsonRequest(
          `http://localhost/api/admin/orientation/${nonReviewable.id}/review`,
          administrator.headers,
          {
            decision: "verify",
            rationale: "Integration test non-reviewable rationale.",
            evidenceReferences: [],
          },
        ),
        { params: Promise.resolve({ assessmentId: nonReviewable.id }) },
      );
      expect(rejectedReview.status).toBe(409);
    } finally {
      await testDb
        .delete(auditEvents)
        .where(
          inArray(auditEvents.actorUserId, [
            administrator.userId,
            editor.userId,
          ]),
        );
      await testDb
        .delete(orientationAssessments)
        .where(eq(orientationAssessments.subjectEntityId, entity.id));
      await testDb
        .delete(evidenceItems)
        .where(eq(evidenceItems.sourceEntityId, entity.id));
      // The shared orientation methodology row is intentionally kept: it is
      // the app's own published methodology identity and other suites reuse it.
      await testDb.delete(entities).where(eq(entities.id, entity.id));
      await testDb
        .delete(users)
        .where(inArray(users.id, [administrator.userId, editor.userId]));
    }
  });
});
