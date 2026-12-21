import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import {
  GET as listEvidence,
  POST as createEvidence,
} from "@/app/api/admin/evidence/route";
import {
  GET as listClaims,
  POST as createClaim,
} from "@/app/api/admin/claims/route";
import { hashPassword } from "@/modules/auth/password";
import {
  SESSION_COOKIE,
  createSessionToken,
  hashToken,
} from "@/modules/auth/session";
import {
  auditEvents,
  claimEvidence,
  claims,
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
  method: string,
  headers: Record<string, string>,
  body?: unknown,
): Request {
  return new Request(url, {
    method,
    headers: {
      ...headers,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function createAdministratorSession() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const credentials = await hashPassword("long-secure-password");
  const [user] = await testDb
    .insert(users)
    .values({
      email: `capture-admin-${randomUUID()}@example.test`,
      displayName: "Synthetic capture admin",
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
      role: "administrator",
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

integrationDescribe("evidence and claim capture administration", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("records evidence and claims with session attribution", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    let evidenceId: string | undefined;
    let claimId: string | undefined;

    try {
      const evidenceResponse = await createEvidence(
        jsonRequest(
          "http://localhost/api/admin/evidence",
          "POST",
          administrator.headers,
          {
            sourceUrl: `https://evidence.example.test/${randomUUID()}`,
            evidenceType: "article",
            permittedExcerpt: "A permitted excerpt.",
            method: "manual_capture",
            collector: "integration-test",
          },
        ),
      );
      expect(evidenceResponse.status).toBe(201);
      const evidenceText = await evidenceResponse.text();
      expect(evidenceText).not.toContain("provenance");
      const evidenceBody = JSON.parse(evidenceText) as {
        data: { id: string; contentItemId: string | null };
      };
      evidenceId = evidenceBody.data.id;
      expect(evidenceBody.data.contentItemId).toBeNull();

      const evidenceList = await listEvidence(
        new Request("http://localhost/api/admin/evidence?limit=5", {
          headers: administrator.headers,
        }),
      );
      expect(evidenceList.status).toBe(200);
      const evidenceListText = await evidenceList.text();
      expect(evidenceListText).toContain(evidenceId);
      expect(evidenceListText).not.toContain("provenance");

      const unsafeUrl = await createEvidence(
        jsonRequest(
          "http://localhost/api/admin/evidence",
          "POST",
          administrator.headers,
          {
            sourceUrl: "ftp://evidence.example.test/report",
            evidenceType: "article",
            method: "manual_capture",
            collector: "integration-test",
          },
        ),
      );
      expect(unsafeUrl.status).toBe(400);

      const unknownContent = await createEvidence(
        jsonRequest(
          "http://localhost/api/admin/evidence",
          "POST",
          administrator.headers,
          {
            sourceUrl: `https://evidence.example.test/${randomUUID()}`,
            contentItemId: randomUUID(),
            evidenceType: "article",
            method: "manual_capture",
            collector: "integration-test",
          },
        ),
      );
      expect(unknownContent.status).toBe(422);

      const claimResponse = await createClaim(
        jsonRequest(
          "http://localhost/api/admin/claims",
          "POST",
          administrator.headers,
          {
            normalizedClaim:
              "A synthetic claim recorded by an integration test.",
            methodVersion: "manual-v1",
            evidenceItemId: evidenceId,
            relation: "supports",
            linkRationale: "The evidence directly supports the claim.",
          },
        ),
      );
      expect(claimResponse.status).toBe(201);
      const claimBody = (await claimResponse.json()) as {
        data: {
          claim: { id: string };
          evidenceLink: { claimId: string; relation: string };
        };
      };
      claimId = claimBody.data.claim.id;
      expect(claimBody.data.evidenceLink).toMatchObject({
        claimId,
        relation: "supports",
      });

      const claimList = await listClaims(
        new Request("http://localhost/api/admin/claims?limit=5", {
          headers: administrator.headers,
        }),
      );
      expect(claimList.status).toBe(200);
      expect(await claimList.text()).toContain(claimId);
    } finally {
      if (claimId) {
        await testDb
          .delete(claimEvidence)
          .where(eq(claimEvidence.claimId, claimId));
        await testDb.delete(claims).where(eq(claims.id, claimId));
      }
      if (evidenceId) {
        await testDb
          .delete(evidenceItems)
          .where(eq(evidenceItems.id, evidenceId));
      }
      const targetIds = [claimId, evidenceId].filter((id): id is string =>
        Boolean(id),
      );
      if (targetIds.length > 0) {
        await testDb
          .delete(auditEvents)
          .where(inArray(auditEvents.targetId, targetIds));
      }
      await testDb
        .delete(users)
        .where(inArray(users.id, [administrator.userId]));
    }
  });
});
