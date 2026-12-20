import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import {
  GET as getAnalysis,
  PUT as putAnalysis,
} from "@/app/api/admin/analysis/route";
import { GET as getSystemSettings } from "@/app/api/admin/system-settings/route";
import { isRegisteredConfigurationPath } from "@/modules/auth/control-center-settings";
import { hashPassword } from "@/modules/auth/password";
import {
  SESSION_COOKIE,
  createSessionToken,
  hashToken,
} from "@/modules/auth/session";
import {
  auditEvents,
  configurationEntries,
  configurationHistory,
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
      email: `settings-admin-${randomUUID()}@example.test`,
      displayName: "Synthetic settings admin",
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

integrationDescribe("analysis and system settings administration", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("reads and atomically updates analysis settings with field-level validation", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    const [priorEntry] = await testDb
      .select()
      .from(configurationEntries)
      .where(
        and(
          eq(configurationEntries.namespace, "analysis"),
          eq(configurationEntries.key, "methodology"),
        ),
      );
    const priorHistoryIds = priorEntry
      ? (
          await testDb
            .select({ id: configurationHistory.id })
            .from(configurationHistory)
            .where(eq(configurationHistory.entryId, priorEntry.id))
        ).map((row) => row.id)
      : [];
    const priorAuditIds = priorEntry
      ? (
          await testDb
            .select({ id: auditEvents.id })
            .from(auditEvents)
            .where(eq(auditEvents.targetId, priorEntry.id))
        ).map((row) => row.id)
      : [];

    try {
      const read = await getAnalysis(
        new Request("http://localhost/api/admin/analysis", {
          headers: administrator.headers,
        }),
      );
      expect(read.status).toBe(200);
      expect(await read.json()).toMatchObject({
        data: {
          definitions: [
            { namespace: "analysis", key: "methodology", valid: true },
          ],
        },
        resolutionSource: "local_configuration_registry",
      });

      const unknown = await putAnalysis(
        jsonRequest(
          "http://localhost/api/admin/analysis",
          "PUT",
          administrator.headers,
          {
            values: { unknownSetting: true },
            rationale: "Integration test unknown configuration key",
          },
        ),
      );
      expect(unknown.status).toBe(400);
      expect(await unknown.text()).toContain("Unknown configuration key");

      const shortRationale = await putAnalysis(
        jsonRequest(
          "http://localhost/api/admin/analysis",
          "PUT",
          administrator.headers,
          {
            values: { coverageSufficiencyPolicy: { minimumItems: 2 } },
            rationale: "too short",
          },
        ),
      );
      expect(shortRationale.status).toBe(400);

      const invalid = await putAnalysis(
        jsonRequest(
          "http://localhost/api/admin/analysis",
          "PUT",
          administrator.headers,
          {
            values: {
              activeMethodologyVersionIds: { "article-framing": "not-a-uuid" },
            },
            rationale: "Integration test invalid methodology identifier",
          },
        ),
      );
      expect(invalid.status).toBe(400);

      // No rejected request wrote anything.
      expect(
        await testDb
          .select()
          .from(configurationEntries)
          .where(
            and(
              eq(configurationEntries.namespace, "analysis"),
              eq(configurationEntries.key, "methodology"),
            ),
          ),
      ).toEqual(priorEntry ? [priorEntry] : []);

      const updated = await putAnalysis(
        jsonRequest(
          "http://localhost/api/admin/analysis",
          "PUT",
          administrator.headers,
          {
            values: { coverageSufficiencyPolicy: { minimumItems: 5 } },
            rationale: "Integration test coverage sufficiency policy",
          },
        ),
      );
      expect(updated.status).toBe(200);
      const updatedBody = (await updated.json()) as {
        data: { changedKeys: string[]; historyId: string | null };
      };
      expect(updatedBody.data.changedKeys).toEqual([
        "coverageSufficiencyPolicy",
      ]);
      expect(updatedBody.data.historyId).toEqual(expect.any(String));
    } finally {
      await restoreConfigurationEntry(
        priorEntry,
        priorHistoryIds,
        priorAuditIds,
      );
      await testDb
        .delete(users)
        .where(inArray(users.id, [administrator.userId]));
    }
  });

  it("reports the system settings namespace only when registered", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    try {
      const response = await getSystemSettings(
        new Request("http://localhost/api/admin/system-settings", {
          headers: administrator.headers,
        }),
      );
      if (isRegisteredConfigurationPath("system.operations")) {
        expect(response.status).toBe(200);
      } else {
        expect(response.status).toBe(503);
        expect(await response.json()).toMatchObject({
          error: { code: "NAMESPACE_NOT_REGISTERED" },
        });
      }
    } finally {
      await testDb
        .delete(users)
        .where(inArray(users.id, [administrator.userId]));
    }
  });
});

async function restoreConfigurationEntry(
  priorEntry: typeof configurationEntries.$inferSelect | undefined,
  priorHistoryIds: string[],
  priorAuditIds: string[],
) {
  if (!testDb) return;
  const [entry] = await testDb
    .select()
    .from(configurationEntries)
    .where(
      and(
        eq(configurationEntries.namespace, "analysis"),
        eq(configurationEntries.key, "methodology"),
      ),
    );
  if (!entry) return;

  const newHistoryIds = (
    await testDb
      .select({ id: configurationHistory.id })
      .from(configurationHistory)
      .where(eq(configurationHistory.entryId, entry.id))
  )
    .map((row) => row.id)
    .filter((id) => !priorHistoryIds.includes(id));
  if (newHistoryIds.length > 0) {
    await testDb
      .delete(configurationHistory)
      .where(inArray(configurationHistory.id, newHistoryIds));
  }
  const newAuditIds = (
    await testDb
      .select({ id: auditEvents.id })
      .from(auditEvents)
      .where(eq(auditEvents.targetId, entry.id))
  )
    .map((row) => row.id)
    .filter((id) => !priorAuditIds.includes(id));
  if (newAuditIds.length > 0) {
    await testDb
      .delete(auditEvents)
      .where(inArray(auditEvents.id, newAuditIds));
  }
  if (priorEntry) {
    await testDb
      .update(configurationEntries)
      .set(priorEntry)
      .where(eq(configurationEntries.id, entry.id));
  } else {
    await testDb
      .delete(configurationEntries)
      .where(eq(configurationEntries.id, entry.id));
  }
}
