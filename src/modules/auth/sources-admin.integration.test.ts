import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { GET as listAdminSources } from "@/app/api/admin/sources/route";
import { PUT as putSourceSettings } from "@/app/api/admin/sources/[endpointId]/settings/route";
import { GET as getIngestionSummary } from "@/app/api/admin/ingestion/route";
import { GET as getFailedIngestion } from "@/app/api/admin/ingestion/failed/route";
import { hashPassword } from "@/modules/auth/password";
import {
  SESSION_COOKIE,
  createSessionToken,
  hashToken,
} from "@/modules/auth/session";
import {
  auditEvents,
  entities,
  sessions,
  sourceEndpoints,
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
      email: `sources-admin-${randomUUID()}@example.test`,
      displayName: "Synthetic sources admin",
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

async function createSource() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [entity] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: `Synthetic Sources Publisher ${suffix}`,
    })
    .returning({ id: entities.id });
  const [endpoint] = await testDb
    .insert(sourceEndpoints)
    .values({
      ownerEntityId: entity.id,
      platform: "website",
      endpointType: "rss_atom",
      url: `https://sources-${suffix}.example.test/feed.xml`,
      status: "active",
      validationStatus: "validated",
      termsReviewed: true,
      pollIntervalSeconds: 3600,
    })
    .returning({ id: sourceEndpoints.id });
  return { entityId: entity.id, endpointId: endpoint.id };
}

integrationDescribe("sources and ingestion administration", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("lists schedulable source fields without private metadata", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    const source = await createSource();
    try {
      const response = await listAdminSources(
        new Request("http://localhost/api/admin/sources?pageSize=100", {
          headers: administrator.headers,
        }),
      );
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).not.toContain("feedParserResult");
      expect(text).not.toContain("claimTokenHash");
      const body = JSON.parse(text) as {
        data: Array<{ id: string; schedulable: boolean; ownerName: string }>;
        scheduler: { source: string };
      };
      expect(body.scheduler.source).toBe("local_source_endpoints");
      const row = body.data.find((item) => item.id === source.endpointId);
      expect(row).toMatchObject({ schedulable: true });
    } finally {
      await cleanupSource(source, administrator.userId);
    }
  });

  it("applies operational settings and surfaces refusal codes", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    const source = await createSource();
    try {
      const deactivated = await putSourceSettings(
        jsonRequest(
          `http://localhost/api/admin/sources/${source.endpointId}/settings`,
          "PUT",
          administrator.headers,
          {
            active: false,
            pollIntervalSeconds: 600,
            rationale: "Integration test deactivation",
          },
        ),
        { params: Promise.resolve({ endpointId: source.endpointId }) },
      );
      expect(deactivated.status).toBe(200);
      expect(await deactivated.json()).toMatchObject({
        data: { active: false, pollIntervalSeconds: 600 },
      });

      // Reactivation needs a live-verified feed and approved policy.
      const refused = await putSourceSettings(
        jsonRequest(
          `http://localhost/api/admin/sources/${source.endpointId}/settings`,
          "PUT",
          administrator.headers,
          {
            active: true,
            rationale: "Integration test reactivation",
          },
        ),
        { params: Promise.resolve({ endpointId: source.endpointId }) },
      );
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({
        error: { code: "ACTIVATION_REQUIREMENTS_NOT_MET" },
      });
    } finally {
      await cleanupSource(source, administrator.userId);
    }
  });

  it("reports bounded operations and failed-ingestion summaries", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    try {
      const summary = await getIngestionSummary(
        new Request("http://localhost/api/admin/ingestion", {
          headers: administrator.headers,
        }),
      );
      expect(summary.status).toBe(200);
      expect(await summary.json()).toMatchObject({
        data: {
          windows: { recentHours: 24 },
          relatedApis: {
            runs: "/api/ingestion/runs",
            rejected: "/api/ingestion/rejected",
          },
          summarySource: "local_operational_tables",
        },
      });

      const failed = await getFailedIngestion(
        new Request("http://localhost/api/admin/ingestion/failed?limit=5", {
          headers: administrator.headers,
        }),
      );
      expect(failed.status).toBe(200);
      const failedText = await failed.text();
      expect(failedText).not.toContain("claimTokenHash");
      expect(failedText).not.toContain("leaseExpiresAt");
      expect(JSON.parse(failedText)).toMatchObject({ limit: 5 });
    } finally {
      await testDb
        .delete(users)
        .where(inArray(users.id, [administrator.userId]));
    }
  });
});

async function cleanupSource(
  source: { entityId: string; endpointId: string },
  administratorId: string,
) {
  if (!testDb) return;
  await testDb
    .delete(auditEvents)
    .where(eq(auditEvents.targetId, source.endpointId));
  await testDb
    .delete(sourceEndpoints)
    .where(eq(sourceEndpoints.id, source.endpointId));
  await testDb.delete(entities).where(eq(entities.id, source.entityId));
  await testDb.delete(users).where(inArray(users.id, [administratorId]));
}
