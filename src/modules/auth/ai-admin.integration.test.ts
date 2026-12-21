import { randomBytes, randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  GET as listProviders,
  POST as createProvider,
} from "@/app/api/admin/ai/providers/route";
import { PATCH as patchProvider } from "@/app/api/admin/ai/providers/[credentialId]/route";
import { POST as testProvider } from "@/app/api/admin/ai/providers/[credentialId]/test/route";
import { PUT as putRouting } from "@/app/api/admin/ai/routing/route";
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
  providerCredentials,
  sessions,
  users,
} from "@/server/db/schema";
import * as schema from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

const originalKey = process.env.CONFIG_ENCRYPTION_KEY;

beforeAll(() => {
  process.env.CONFIG_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});

afterAll(async () => {
  if (originalKey === undefined) delete process.env.CONFIG_ENCRYPTION_KEY;
  else process.env.CONFIG_ENCRYPTION_KEY = originalKey;
  await client?.end();
});

async function createAdministratorSession() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const credentials = await hashPassword("long-secure-password");
  const [user] = await testDb
    .insert(users)
    .values({
      email: `ai-admin-${randomUUID()}@example.test`,
      displayName: "Synthetic AI admin",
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

integrationDescribe("AI provider credential administration", () => {
  it("stores, masks, tests, and disables a credential without exposing it", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    const plaintext = `sk-test-${randomUUID()}`;
    let credentialId: string | undefined;

    try {
      const created = await createProvider(
        jsonRequest(
          "http://localhost/api/admin/ai/providers",
          "POST",
          administrator.headers,
          {
            providerKey: "google_ai_studio",
            label: "Primary Gemma key",
            apiKey: plaintext,
          },
        ),
      );
      expect(created.status).toBe(201);
      const createdText = await created.text();
      expect(createdText).not.toContain(plaintext);
      for (const forbidden of ["ciphertext", "nonce", "authTag"]) {
        expect(createdText).not.toContain(forbidden);
      }
      const createdBody = JSON.parse(createdText) as {
        data: { id: string; maskedHint: string; status: string };
      };
      credentialId = createdBody.data.id;
      expect(createdBody.data.maskedHint).toBe(`••••${plaintext.slice(-4)}`);
      expect(createdBody.data.status).toBe("active");

      const listed = await listProviders(
        new Request("http://localhost/api/admin/ai/providers", {
          headers: administrator.headers,
        }),
      );
      expect(listed.status).toBe(200);
      const listedText = await listed.text();
      expect(listedText).not.toContain(plaintext);
      for (const forbidden of ["ciphertext", "nonce", "authTag"]) {
        expect(listedText).not.toContain(forbidden);
      }

      const tested = await testProvider(
        jsonRequest(
          `http://localhost/api/admin/ai/providers/${credentialId}/test`,
          "POST",
          administrator.headers,
        ),
        { params: Promise.resolve({ credentialId }) },
      );
      expect(tested.status).toBe(200);
      expect(await tested.json()).toMatchObject({
        data: { status: "unavailable" },
      });
      const [readAudit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "secrets.read"),
            eq(auditEvents.targetId, credentialId),
          ),
        );
      expect(readAudit?.metadata).toMatchObject({
        providerKey: "google_ai_studio",
        maskedHint: `••••${plaintext.slice(-4)}`,
      });
      expect(JSON.stringify(readAudit?.metadata)).not.toContain(plaintext);

      const disabled = await patchProvider(
        jsonRequest(
          `http://localhost/api/admin/ai/providers/${credentialId}`,
          "PATCH",
          administrator.headers,
          { status: "disabled", changeReason: "Integration test" },
        ),
        { params: Promise.resolve({ credentialId }) },
      );
      expect(disabled.status).toBe(200);
      expect(await disabled.json()).toMatchObject({
        data: { status: "disabled", previousStatus: "active" },
      });

      const repeated = await patchProvider(
        jsonRequest(
          `http://localhost/api/admin/ai/providers/${credentialId}`,
          "PATCH",
          administrator.headers,
          { status: "disabled" },
        ),
        { params: Promise.resolve({ credentialId }) },
      );
      expect(repeated.status).toBe(409);
    } finally {
      if (credentialId) {
        await testDb
          .delete(auditEvents)
          .where(eq(auditEvents.targetId, credentialId));
        await testDb
          .delete(providerCredentials)
          .where(eq(providerCredentials.id, credentialId));
      }
      await testDb
        .delete(users)
        .where(inArray(users.id, [administrator.userId]));
    }
  });

  it("accepts SubQ credentials and reports honest connectivity", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    const plaintext = `subq-test-${randomUUID()}`;
    let credentialId: string | undefined;
    // Keep the probe local: an unroutable address fails fast without any
    // external request, so the test never depends on SubQ availability.
    const previousBaseUrl = process.env.SUBQ_BASE_URL;
    process.env.SUBQ_BASE_URL = "http://127.0.0.1:9";

    try {
      const created = await createProvider(
        jsonRequest(
          "http://localhost/api/admin/ai/providers",
          "POST",
          administrator.headers,
          {
            providerKey: "subq",
            label: "SubQ Snap decision key",
            apiKey: plaintext,
          },
        ),
      );
      expect(created.status).toBe(201);
      const createdText = await created.text();
      expect(createdText).not.toContain(plaintext);
      for (const forbidden of ["ciphertext", "nonce", "authTag"]) {
        expect(createdText).not.toContain(forbidden);
      }
      const createdBody = JSON.parse(createdText) as {
        data: { id: string; providerKey: string; adapterImplemented: boolean };
      };
      credentialId = createdBody.data.id;
      expect(createdBody.data).toMatchObject({
        providerKey: "subq",
        adapterImplemented: true,
      });

      const tested = await testProvider(
        jsonRequest(
          `http://localhost/api/admin/ai/providers/${credentialId}/test`,
          "POST",
          administrator.headers,
        ),
        { params: Promise.resolve({ credentialId }) },
      );
      expect(tested.status).toBe(200);
      const testedText = await tested.text();
      expect(testedText).not.toContain(plaintext);
      for (const forbidden of ["ciphertext", "nonce", "authTag"]) {
        expect(testedText).not.toContain(forbidden);
      }
      // The local probe cannot reach the unroutable address, so the honest
      // result is unavailable rather than a fabricated success.
      expect(JSON.parse(testedText)).toMatchObject({
        data: { status: "unavailable" },
      });

      const [readAudit] = await testDb
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "secrets.read"),
            eq(auditEvents.targetId, credentialId),
          ),
        );
      expect(readAudit?.metadata).toMatchObject({ providerKey: "subq" });
      expect(JSON.stringify(readAudit?.metadata)).not.toContain(plaintext);

      const routing = await putRouting(
        jsonRequest(
          "http://localhost/api/admin/ai/routing",
          "PUT",
          administrator.headers,
          {
            // Pin the defaults so the assertion does not depend on the
            // ambient routing of a shared database.
            defaultProvider: "google_ai_studio",
            defaultModel: "gemma-4-31b-it",
            tasks: {
              article_framing: { provider: "subq", model: "subq-snap-1.3" },
            },
            changeReason: "SubQ integration test",
          },
        ),
      );
      expect(routing.status).toBe(200);
    } finally {
      if (credentialId) {
        await testDb
          .delete(auditEvents)
          .where(eq(auditEvents.targetId, credentialId));
        await testDb
          .delete(providerCredentials)
          .where(eq(providerCredentials.id, credentialId));
      }
      await testDb
        .update(configurationEntries)
        .set({ updatedByUserId: null })
        .where(eq(configurationEntries.updatedByUserId, administrator.userId));
      await testDb
        .update(configurationHistory)
        .set({ actorUserId: null })
        .where(eq(configurationHistory.actorUserId, administrator.userId));
      await testDb
        .delete(auditEvents)
        .where(eq(auditEvents.actorUserId, administrator.userId));
      await testDb
        .delete(users)
        .where(inArray(users.id, [administrator.userId]));
      if (previousBaseUrl === undefined) {
        delete process.env.SUBQ_BASE_URL;
      } else {
        process.env.SUBQ_BASE_URL = previousBaseUrl;
      }
    }
  });

  it("rejects provider keys that are not registered", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    try {
      const response = await createProvider(
        jsonRequest(
          "http://localhost/api/admin/ai/providers",
          "POST",
          administrator.headers,
          {
            providerKey: "unregistered_provider",
            label: "Nope",
            apiKey: "sk-test-unregistered",
          },
        ),
      );
      expect(response.status).toBe(400);
    } finally {
      await testDb
        .delete(users)
        .where(inArray(users.id, [administrator.userId]));
    }
  });
});
