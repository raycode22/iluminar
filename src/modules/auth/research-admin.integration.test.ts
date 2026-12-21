import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import {
  GET as listResearch,
  POST as recordResearch,
} from "@/app/api/admin/research/route";
import { POST as escalateResearch } from "@/app/api/admin/research/[findingId]/escalate/route";
import { POST as proposeOrientation } from "@/app/api/admin/research/[findingId]/propose-orientation/route";
import { POST as reviewResearch } from "@/app/api/admin/research/[findingId]/review/route";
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
  researchFindingDependencies,
  researchFindings,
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
  const suffix = randomUUID();
  const credentials = await hashPassword("long-secure-password");
  const [user] = await testDb
    .insert(users)
    .values({
      email: `research-admin-${suffix}@example.test`,
      displayName: `Synthetic research ${role} ${suffix}`,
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

integrationDescribe("evidence research administration", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("records, lists, escalates, and refuses an under-evidenced orientation proposal", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createSessionUser("administrator");
    const editor = await createSessionUser("editor");
    const suffix = randomUUID();
    const [subject] = await testDb
      .insert(entities)
      .values({
        entityType: "publisher",
        canonicalName: `Synthetic Research Publisher ${suffix}`,
      })
      .returning({ id: entities.id });
    const [related] = await testDb
      .insert(entities)
      .values({
        entityType: "organization",
        canonicalName: `Synthetic Research Organization ${suffix}`,
      })
      .returning({ id: entities.id });

    try {
      const listUrl = "http://localhost/api/admin/research";
      const findingUrl = (id: string, action: string) =>
        `http://localhost/api/admin/research/${id}/${action}`;

      // Administrator-only enforcement on list and mutation handlers.
      const unauthenticated = await listResearch(new Request(listUrl));
      expect(unauthenticated.status).toBe(401);
      const editorList = await listResearch(
        new Request(listUrl, { headers: editor.headers }),
      );
      expect(editorList.status).toBe(403);
      const editorRecord = await recordResearch(
        jsonRequest(listUrl, editor.headers, { subjectEntityId: randomUUID() }),
      );
      expect(editorRecord.status).toBe(403);
      const editorEscalate = await escalateResearch(
        jsonRequest(findingUrl(randomUUID(), "escalate"), editor.headers, {
          reason: "Editor escalation attempt.",
        }),
        { params: Promise.resolve({ findingId: randomUUID() }) },
      );
      expect(editorEscalate.status).toBe(403);

      // Record: researcher identity comes from the session.
      const recordBody = {
        subjectEntityId: subject.id,
        findingType: "ownership",
        proposedRelationshipType: "ownership",
        proposedRelatedEntityId: related.id,
        summary:
          "Dated public records suggest a possible ownership relationship that still requires human verification.",
        evidenceReferences: [
          {
            sourceUrl: `https://primary-${suffix}.example/reference`,
            sourceKind: "primary",
            note: "Primary dated record.",
          },
          {
            sourceUrl: `https://secondary-${suffix}.example/reference`,
            sourceKind: "secondary",
            note: "Independent secondary report.",
          },
        ],
        methodologyVersion: "evidence-research-v1",
      };
      const clientIdentity = await recordResearch(
        jsonRequest(listUrl, administrator.headers, {
          ...recordBody,
          researcherUserId: administrator.userId,
        }),
      );
      expect(clientIdentity.status).toBe(400);

      const recorded = await recordResearch(
        jsonRequest(listUrl, administrator.headers, recordBody),
      );
      expect(recorded.status).toBe(201);
      const recordedText = await recorded.text();
      expect(recordedText).not.toContain("passwordHash");
      expect(recordedText).not.toContain("passwordSalt");
      expect(recordedText).not.toContain("provenance");
      const recordedBody = JSON.parse(recordedText) as {
        data: {
          finding: {
            id: string;
            status: string;
            researcherUserId: string;
            researcherLabel: string;
            subjectEntityName: string;
            evidenceCount: number;
            dependencyCount: number;
          };
          evidenceItemIds: string[];
        };
      };
      const finding = recordedBody.data.finding;
      expect(finding.status).toBe("proposed");
      expect(finding.researcherUserId).toBe(administrator.userId);
      expect(finding.researcherLabel).toBe(administrator.displayName);
      expect(finding.subjectEntityName).toContain(
        "Synthetic Research Publisher",
      );
      expect(finding.evidenceCount).toBe(2);
      expect(finding.dependencyCount).toBe(0);
      expect(recordedBody.data.evidenceItemIds).toHaveLength(2);

      // List: bounded, filtered, with subject names and counts.
      const listed = await listResearch(
        new Request(`${listUrl}?subjectEntityId=${subject.id}&limit=10`, {
          headers: administrator.headers,
        }),
      );
      expect(listed.status).toBe(200);
      const listedBody = (await listed.json()) as {
        data: {
          id: string;
          subjectEntityName: string;
          evidenceCount: number;
          dependencyCount: number;
        }[];
        limit: number;
      };
      expect(listedBody.limit).toBe(10);
      expect(listedBody.data).toContainEqual(
        expect.objectContaining({
          id: finding.id,
          subjectEntityName: finding.subjectEntityName,
          evidenceCount: 2,
          dependencyCount: 0,
        }),
      );
      for (const query of ["limit=0", "limit=201", "status=nope"]) {
        const rejected = await listResearch(
          new Request(`${listUrl}?${query}`, {
            headers: administrator.headers,
          }),
        );
        expect(rejected.status, query).toBe(400);
      }

      // Review: the client cannot supply a reviewer user id.
      const clientReviewer = await reviewResearch(
        jsonRequest(findingUrl(finding.id, "review"), administrator.headers, {
          decision: "verify",
          rationale: "Synthetic review rationale for the finding.",
          reviewerUserId: administrator.userId,
        }),
        { params: Promise.resolve({ findingId: finding.id }) },
      );
      expect(clientReviewer.status).toBe(400);

      // Escalate: the reviewer label defaults to the session display name.
      const escalated = await escalateResearch(
        jsonRequest(findingUrl(finding.id, "escalate"), administrator.headers, {
          reason: "Synthetic escalation reason for human attention.",
        }),
        { params: Promise.resolve({ findingId: finding.id }) },
      );
      expect(escalated.status).toBe(200);
      const escalatedBody = (await escalated.json()) as {
        data: { id: string; status: string };
      };
      expect(escalatedBody.data.status).toBe("escalated");
      const [escalationAudit] = await testDb
        .select({ metadata: auditEvents.metadata })
        .from(auditEvents)
        .where(
          sql`${auditEvents.action} = 'research.finding_escalated'
            and ${auditEvents.metadata}->>'findingId' = ${finding.id}`,
        );
      expect(
        (escalationAudit.metadata as Record<string, unknown>).reviewerLabel,
      ).toBe(administrator.displayName);

      // A verified-status finding with two independent references may create
      // exactly one draft orientation assessment.
      const proposalBody = {
        state: "under_review",
        scope: "Synthetic integration test scope",
        periodStart: "2026-01-01T00:00:00.000Z",
        periodEnd: "2026-06-01T00:00:00.000Z",
        rationale:
          "Synthetic integration rationale for a draft orientation proposal.",
      };
      const proposed = await proposeOrientation(
        jsonRequest(
          findingUrl(finding.id, "propose-orientation"),
          administrator.headers,
          proposalBody,
        ),
        { params: Promise.resolve({ findingId: finding.id }) },
      );
      expect(proposed.status).toBe(201);
      const proposedBody = (await proposed.json()) as {
        data: {
          findingId: string;
          assessment: { id: string; reviewStatus: string };
        };
      };
      expect(proposedBody.data.findingId).toBe(escalatedBody.data.id);
      expect(proposedBody.data.assessment.reviewStatus).toBe("draft");

      // Under-evidenced finding: escalate is allowed, but the proposal is
      // refused with a typed 409 and writes no assessment.
      const thinRecord = await recordResearch(
        jsonRequest(listUrl, administrator.headers, {
          subjectEntityId: subject.id,
          findingType: "other",
          summary:
            "A single reference describes an editorial practice and needs corroboration.",
          evidenceReferences: [
            {
              sourceUrl: `https://thin-${suffix}.example/reference`,
              sourceKind: "primary",
              note: "Only dated reference collected.",
            },
          ],
          methodologyVersion: "evidence-research-v1",
        }),
      );
      expect(thinRecord.status).toBe(201);
      const thinBody = (await thinRecord.json()) as {
        data: { finding: { id: string; status: string } };
      };
      const thinId = thinBody.data.finding.id;
      expect(thinBody.data.finding.status).toBe("needs_more_evidence");
      const thinEscalation = await escalateResearch(
        jsonRequest(findingUrl(thinId, "escalate"), administrator.headers, {
          reason: "Synthetic escalation for an under-evidenced finding.",
        }),
        { params: Promise.resolve({ findingId: thinId }) },
      );
      expect(thinEscalation.status).toBe(200);
      const thinEscalated = (await thinEscalation.json()) as {
        data: { id: string };
      };

      const insufficient = await proposeOrientation(
        jsonRequest(
          findingUrl(thinId, "propose-orientation"),
          administrator.headers,
          proposalBody,
        ),
        { params: Promise.resolve({ findingId: thinId }) },
      );
      expect(insufficient.status).toBe(409);
      const insufficientBody = (await insufficient.json()) as {
        error: {
          code: string;
          details: {
            reason: string;
            findingId: string;
            referenceCount: number;
            independentReferenceCount: number;
          };
        };
      };
      expect(insufficientBody.error.code).toBe("INSUFFICIENT_EVIDENCE");
      expect(insufficientBody.error.details.reason).toBe(
        "insufficient_independent_evidence",
      );
      expect(insufficientBody.error.details.findingId).toBe(
        thinEscalated.data.id,
      );
      expect(insufficientBody.error.details.referenceCount).toBe(1);
      expect(insufficientBody.error.details.independentReferenceCount).toBe(1);
      const [assessmentCount] = await testDb
        .select({ value: sql<number>`count(*)` })
        .from(orientationAssessments)
        .where(eq(orientationAssessments.subjectEntityId, subject.id));
      expect(Number(assessmentCount.value)).toBe(1);

      // Unknown finding ids are 404; malformed params are 400.
      const unknown = await escalateResearch(
        jsonRequest(
          findingUrl(randomUUID(), "escalate"),
          administrator.headers,
          {
            reason: "Synthetic escalation for an unknown finding.",
          },
        ),
        { params: Promise.resolve({ findingId: randomUUID() }) },
      );
      expect(unknown.status).toBe(404);
      const invalidParam = await escalateResearch(
        jsonRequest(
          findingUrl("not-a-uuid", "escalate"),
          administrator.headers,
          {
            reason: "Synthetic escalation for a malformed finding id.",
          },
        ),
        { params: Promise.resolve({ findingId: "not-a-uuid" }) },
      );
      expect(invalidParam.status).toBe(400);
    } finally {
      const findings = await testDb
        .select({ id: researchFindings.id })
        .from(researchFindings)
        .where(eq(researchFindings.subjectEntityId, subject.id));
      const assessments = await testDb
        .select({ id: orientationAssessments.id })
        .from(orientationAssessments)
        .where(eq(orientationAssessments.subjectEntityId, subject.id));
      const allFindingIds = findings.map((row) => row.id);
      const targets = [...allFindingIds, ...assessments.map((row) => row.id)];
      await testDb
        .delete(auditEvents)
        .where(
          targets.length > 0
            ? or(
                inArray(auditEvents.actorUserId, [
                  administrator.userId,
                  editor.userId,
                ]),
                inArray(auditEvents.targetId, targets),
              )
            : inArray(auditEvents.actorUserId, [
                administrator.userId,
                editor.userId,
              ]),
        );
      await testDb
        .delete(orientationAssessments)
        .where(eq(orientationAssessments.subjectEntityId, subject.id));
      if (allFindingIds.length > 0) {
        await testDb
          .delete(researchFindingDependencies)
          .where(
            or(
              inArray(researchFindingDependencies.findingId, allFindingIds),
              inArray(
                researchFindingDependencies.dependsOnFindingId,
                allFindingIds,
              ),
            ),
          );
        await testDb
          .delete(evidenceItems)
          .where(
            inArray(
              sql`${evidenceItems.provenance}->>'researchFindingId'`,
              allFindingIds,
            ),
          );
      }
      // Orientation proposals store their evidence against the subject entity.
      await testDb
        .delete(evidenceItems)
        .where(inArray(evidenceItems.sourceEntityId, [subject.id, related.id]));
      await testDb
        .delete(researchFindings)
        .where(eq(researchFindings.subjectEntityId, subject.id));
      await testDb
        .delete(entities)
        .where(inArray(entities.id, [subject.id, related.id]));
      await testDb
        .delete(users)
        .where(inArray(users.id, [administrator.userId, editor.userId]));
    }
  });
});
