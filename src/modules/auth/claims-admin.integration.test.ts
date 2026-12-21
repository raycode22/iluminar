import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { GET as getClaimDetail } from "@/app/api/admin/claims/[claimId]/route";
import { POST as assessClaim } from "@/app/api/admin/claims/[claimId]/assessments/route";
import { POST as linkClaimEvidenceRoute } from "@/app/api/admin/claims/[claimId]/evidence/route";
import { POST as reassessClaim } from "@/app/api/admin/claims/[claimId]/reassess/route";
import { hashPassword } from "@/modules/auth/password";
import {
  SESSION_COOKIE,
  createSessionToken,
  hashToken,
} from "@/modules/auth/session";
import {
  auditEvents,
  claimAssessments,
  claimEvidence,
  claims,
  evidenceItems,
  methodologyVersions,
  sessions,
  users,
} from "@/server/db/schema";
import * as schema from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

type TestRole = "administrator" | "editor" | "reviewer" | "read_only";

function jsonRequest(
  url: string,
  headers: Record<string, string>,
  body?: unknown,
): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      ...headers,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function claimContext(claimId: string) {
  return { params: Promise.resolve({ claimId }) };
}

async function createSessionUser(role: TestRole) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const credentials = await hashPassword("long-secure-password");
  const [user] = await testDb
    .insert(users)
    .values({
      email: `claims-admin-${role}-${randomUUID()}@example.test`,
      displayName: `Synthetic claims ${role}`,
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

async function createClaimFixture() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [evidence] = await testDb
    .insert(evidenceItems)
    .values({
      sourceUrl: `https://claims-admin-${suffix}.example.test/evidence`,
      evidenceType: "official_record",
      provenance: {
        method: "test",
        collector: "claims-admin-integration",
        collectedAt: new Date().toISOString(),
      },
    })
    .returning({ id: evidenceItems.id });
  const [methodology] = await testDb
    .insert(methodologyVersions)
    .values({
      name: `claims-admin-methodology-${suffix}`,
      version: "v1",
      effectiveAt: new Date(),
      changeRationale: "Test-only methodology version",
    })
    .returning({ id: methodologyVersions.id });
  const [claim] = await testDb
    .insert(claims)
    .values({
      normalizedClaim: `Synthetic claim administration claim ${suffix}`,
      methodVersion: "claim-method-v1",
    })
    .returning({ id: claims.id });
  return {
    claimId: claim.id,
    evidenceId: evidence.id,
    methodologyId: methodology.id,
  };
}

async function cleanup(input: {
  claimIds: string[];
  evidenceIds: string[];
  methodologyIds: string[];
  userIds: string[];
}) {
  if (!testDb) return;
  const targetIds = [
    ...input.claimIds,
    ...input.evidenceIds,
    ...input.methodologyIds,
  ];
  if (targetIds.length > 0) {
    await testDb
      .delete(auditEvents)
      .where(inArray(auditEvents.targetId, targetIds));
  }
  if (input.userIds.length > 0) {
    await testDb
      .delete(auditEvents)
      .where(inArray(auditEvents.actorUserId, input.userIds));
  }
  for (const claimId of input.claimIds) {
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
  if (input.userIds.length > 0) {
    await testDb.delete(users).where(inArray(users.id, input.userIds));
  }
}

function assessmentBody(evidenceId: string, methodologyId: string) {
  return {
    outcome: "supported",
    rationale: "The official record supports the reported claim.",
    methodologyVersionId: methodologyId,
    evidence: [
      {
        evidenceItemId: evidenceId,
        relation: "supports",
        rationale: "The record directly supports it.",
      },
    ],
  };
}

integrationDescribe("claim administration API", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("records assessments with session reviewer identity and maps errors", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const editor = await createSessionUser("editor");
    const administrator = await createSessionUser("administrator");
    const reviewer = await createSessionUser("reviewer");
    const readOnly = await createSessionUser("read_only");
    const fixture = await createClaimFixture();
    const url = `http://localhost/api/admin/claims/${fixture.claimId}/assessments`;
    const body = assessmentBody(fixture.evidenceId, fixture.methodologyId);

    try {
      expect(
        (
          await assessClaim(
            jsonRequest(url, {}, body),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(401);
      for (const ineligible of [reviewer, readOnly]) {
        expect(
          (
            await assessClaim(
              jsonRequest(url, ineligible.headers, body),
              claimContext(fixture.claimId),
            )
          ).status,
        ).toBe(403);
      }

      const recorded = await assessClaim(
        jsonRequest(url, editor.headers, body),
        claimContext(fixture.claimId),
      );
      expect(recorded.status).toBe(201);
      const recordedBody = (await recorded.json()) as {
        data: {
          id: string;
          reviewerUserId: string;
          reviewStatus: string;
          supersedesAssessmentId: string | null;
        };
      };
      expect(recordedBody.data.reviewerUserId).toBe(editor.userId);
      expect(recordedBody.data.reviewStatus).toBe("under_review");
      expect(recordedBody.data.supersedesAssessmentId).toBeNull();

      const [stored] = await testDb
        .select()
        .from(claimAssessments)
        .where(eq(claimAssessments.id, recordedBody.data.id));
      expect(stored.reviewedByUserId).toBe(editor.userId);
      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, fixture.claimId),
            eq(auditEvents.action, "claim.assessment.recorded"),
          ),
        );
      expect(audit.actorUserId).toBe(editor.userId);

      const superseding = await assessClaim(
        jsonRequest(url, administrator.headers, {
          ...body,
          outcome: "mixed",
        }),
        claimContext(fixture.claimId),
      );
      expect(superseding.status).toBe(201);
      const supersedingBody = (await superseding.json()) as {
        data: { supersedesAssessmentId: string | null };
      };
      expect(supersedingBody.data.supersedesAssessmentId).toBe(
        recordedBody.data.id,
      );

      expect(
        (
          await assessClaim(
            jsonRequest(url, editor.headers, { outcome: "supported" }),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await assessClaim(
            jsonRequest(url, editor.headers, body),
            claimContext(randomUUID()),
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await assessClaim(
            jsonRequest(
              url,
              editor.headers,
              assessmentBody(fixture.evidenceId, randomUUID()),
            ),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(422);
      expect(
        (
          await assessClaim(
            jsonRequest(
              url,
              editor.headers,
              assessmentBody(randomUUID(), fixture.methodologyId),
            ),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(422);
      expect(
        (
          await assessClaim(
            jsonRequest(url, editor.headers, body),
            claimContext("not-a-uuid"),
          )
        ).status,
      ).toBe(400);

      await testDb
        .update(claims)
        .set({ reviewStatus: "superseded" })
        .where(eq(claims.id, fixture.claimId));
      const lifecycle = await assessClaim(
        jsonRequest(url, editor.headers, body),
        claimContext(fixture.claimId),
      );
      expect(lifecycle.status).toBe(409);
      expect(
        ((await lifecycle.json()) as { error: { code: string } }).error.code,
      ).toBe("CLAIM_LIFECYCLE_CONFLICT");
    } finally {
      await cleanup({
        claimIds: [fixture.claimId],
        evidenceIds: [fixture.evidenceId],
        methodologyIds: [fixture.methodologyId],
        userIds: [
          editor.userId,
          administrator.userId,
          reviewer.userId,
          readOnly.userId,
        ],
      });
    }
  });

  it("proposes reassessment without writing an assessment", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const editor = await createSessionUser("editor");
    const reviewer = await createSessionUser("reviewer");
    const fixture = await createClaimFixture();
    const url = `http://localhost/api/admin/claims/${fixture.claimId}/reassess`;
    const body = {
      reason: "New corroborating evidence was received for this claim.",
    };

    try {
      expect(
        (
          await reassessClaim(
            jsonRequest(url, {}, body),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(401);
      expect(
        (
          await reassessClaim(
            jsonRequest(url, reviewer.headers, body),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(403);

      const proposed = await reassessClaim(
        jsonRequest(url, editor.headers, body),
        claimContext(fixture.claimId),
      );
      expect(proposed.status).toBe(200);
      const proposedBody = (await proposed.json()) as {
        data: {
          claimId: string;
          auditEventId: string;
          lifecycleState: string;
          uncertaintyLevel: string;
          evidenceNeeded: string[];
        };
      };
      expect(proposedBody.data.claimId).toBe(fixture.claimId);
      expect(proposedBody.data.lifecycleState).toBe("unassessed");
      expect(proposedBody.data.evidenceNeeded.length).toBeGreaterThan(0);

      expect(
        await testDb
          .select()
          .from(claimAssessments)
          .where(eq(claimAssessments.claimId, fixture.claimId)),
      ).toHaveLength(0);
      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, fixture.claimId),
            eq(auditEvents.action, "claim.reassessment.proposed"),
          ),
        );
      expect(audit.actorUserId).toBe(editor.userId);
      expect(audit.metadata).toMatchObject({ reason: body.reason });

      expect(
        (
          await reassessClaim(
            jsonRequest(url, editor.headers, { reason: "short" }),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await reassessClaim(
            jsonRequest(url, editor.headers, body),
            claimContext(randomUUID()),
          )
        ).status,
      ).toBe(404);
    } finally {
      await cleanup({
        claimIds: [fixture.claimId],
        evidenceIds: [fixture.evidenceId],
        methodologyIds: [fixture.methodologyId],
        userIds: [editor.userId, reviewer.userId],
      });
    }
  });

  it("links evidence once and returns 409 for a duplicate", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const editor = await createSessionUser("editor");
    const reviewer = await createSessionUser("reviewer");
    const fixture = await createClaimFixture();
    const url = `http://localhost/api/admin/claims/${fixture.claimId}/evidence`;
    const body = {
      evidenceItemId: fixture.evidenceId,
      relation: "supports",
      rationale: "The official record supports the claim text.",
    };

    try {
      expect(
        (
          await linkClaimEvidenceRoute(
            jsonRequest(url, reviewer.headers, body),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(403);

      const linked = await linkClaimEvidenceRoute(
        jsonRequest(url, editor.headers, body),
        claimContext(fixture.claimId),
      );
      expect(linked.status).toBe(201);
      const linkedBody = (await linked.json()) as {
        data: { claimId: string; evidenceItemId: string; relation: string };
      };
      expect(linkedBody.data).toMatchObject({
        claimId: fixture.claimId,
        evidenceItemId: fixture.evidenceId,
        relation: "supports",
      });

      const duplicate = await linkClaimEvidenceRoute(
        jsonRequest(url, editor.headers, body),
        claimContext(fixture.claimId),
      );
      expect(duplicate.status).toBe(409);
      expect(
        ((await duplicate.json()) as { error: { code: string } }).error.code,
      ).toBe("EVIDENCE_ALREADY_LINKED");

      expect(
        (
          await linkClaimEvidenceRoute(
            jsonRequest(url, editor.headers, {
              ...body,
              evidenceItemId: randomUUID(),
            }),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(422);
      expect(
        (
          await linkClaimEvidenceRoute(
            jsonRequest(url, editor.headers, body),
            claimContext(randomUUID()),
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await linkClaimEvidenceRoute(
            jsonRequest(url, editor.headers, {
              ...body,
              relation: "not-a-relation",
            }),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(400);

      expect(
        await testDb
          .select()
          .from(claimEvidence)
          .where(eq(claimEvidence.claimId, fixture.claimId)),
      ).toHaveLength(1);
      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetId, fixture.claimId),
            eq(auditEvents.action, "claim.evidence_linked"),
          ),
        );
      expect(audit.actorUserId).toBe(editor.userId);
    } finally {
      await cleanup({
        claimIds: [fixture.claimId],
        evidenceIds: [fixture.evidenceId],
        methodologyIds: [fixture.methodologyId],
        userIds: [editor.userId, reviewer.userId],
      });
    }
  });

  it("returns bounded claim detail without provenance", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const editor = await createSessionUser("editor");
    const reviewer = await createSessionUser("reviewer");
    const fixture = await createClaimFixture();
    const baseUrl = `http://localhost/api/admin/claims/${fixture.claimId}`;

    try {
      await assessClaim(
        jsonRequest(
          `${baseUrl}/assessments`,
          editor.headers,
          assessmentBody(fixture.evidenceId, fixture.methodologyId),
        ),
        claimContext(fixture.claimId),
      );
      await reassessClaim(
        jsonRequest(`${baseUrl}/reassess`, editor.headers, {
          reason: "A second look is warranted after new evidence.",
        }),
        claimContext(fixture.claimId),
      );

      const detail = await getClaimDetail(
        new Request(baseUrl, { headers: editor.headers }),
        claimContext(fixture.claimId),
      );
      expect(detail.status).toBe(200);
      const detailText = await detail.text();
      expect(detailText).not.toContain("provenance");
      expect(detailText).not.toContain("claims-admin-integration");
      const detailBody = JSON.parse(detailText) as {
        data: {
          claim: { id: string };
          evidenceLinks: unknown[];
          independence: { evidenceCount: number };
          uncertainty: { level: string };
          latestAssessment: { id: string } | null;
          corrections: { limit: number; total: number; entries: unknown[] };
        };
      };
      expect(detailBody.data.claim.id).toBe(fixture.claimId);
      expect(detailBody.data.evidenceLinks).toHaveLength(1);
      expect(detailBody.data.independence.evidenceCount).toBe(1);
      expect(detailBody.data.uncertainty.level).toBeTruthy();
      expect(detailBody.data.latestAssessment?.id).toBeTruthy();
      expect(detailBody.data.corrections.total).toBeGreaterThanOrEqual(2);

      const bounded = await getClaimDetail(
        new Request(`${baseUrl}?limit=1`, { headers: editor.headers }),
        claimContext(fixture.claimId),
      );
      const boundedBody = (await bounded.json()) as {
        data: { corrections: { limit: number; entries: unknown[] } };
      };
      expect(boundedBody.data.corrections.limit).toBe(1);
      expect(boundedBody.data.corrections.entries).toHaveLength(1);

      expect(
        (
          await getClaimDetail(
            new Request(baseUrl, { headers: editor.headers }),
            claimContext("not-a-uuid"),
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await getClaimDetail(
            new Request(baseUrl, { headers: editor.headers }),
            claimContext(randomUUID()),
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await getClaimDetail(
            new Request(baseUrl),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(401);
      expect(
        (
          await getClaimDetail(
            new Request(baseUrl, { headers: reviewer.headers }),
            claimContext(fixture.claimId),
          )
        ).status,
      ).toBe(403);
    } finally {
      await cleanup({
        claimIds: [fixture.claimId],
        evidenceIds: [fixture.evidenceId],
        methodologyIds: [fixture.methodologyId],
        userIds: [editor.userId, reviewer.userId],
      });
    }
  });
});
