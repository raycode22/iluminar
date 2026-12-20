import { randomBytes, randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  GET as listNewsProviders,
  POST as createNewsProvider,
} from "@/app/api/admin/news/providers/route";
import { PATCH as patchNewsProvider } from "@/app/api/admin/news/providers/[providerKey]/credentials/[credentialId]/route";
import { PUT as putNewsSettings } from "@/app/api/admin/news/providers/[providerKey]/settings/route";
import { POST as checkNewsProvider } from "@/app/api/admin/news/providers/[providerKey]/check/route";
import { hashPassword } from "@/modules/auth/password";
import {
  SESSION_COOKIE,
  createSessionToken,
  hashToken,
} from "@/modules/auth/session";
import {
  auditEvents,
  ingestionProviders,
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
      email: `news-admin-${randomUUID()}@example.test`,
      displayName: "Synthetic news admin",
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

integrationDescribe("news provider administration", () => {
  it("stores, masks, disables, configures, and checks without consuming quota", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    const providerKey = "newsdata_io" as const;
    const plaintext = `news-test-${randomUUID()}`;
    let credentialId: string | undefined;
    const [priorProvider] = await testDb
      .select()
      .from(ingestionProviders)
      .where(eq(ingestionProviders.providerKey, providerKey));
    const priorAuditIds = (
      await testDb
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.targetId, providerKey))
    ).map((row) => row.id);

    try {
      const created = await createNewsProvider(
        jsonRequest(
          "http://localhost/api/admin/news/providers",
          "POST",
          administrator.headers,
          { providerKey, label: "Primary news key", apiKey: plaintext },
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

      const listed = await listNewsProviders(
        new Request("http://localhost/api/admin/news/providers", {
          headers: administrator.headers,
        }),
      );
      expect(listed.status).toBe(200);
      const listedText = await listed.text();
      expect(listedText).not.toContain(plaintext);
      const listedBody = JSON.parse(listedText) as {
        data: { providers: Array<{ providerKey: string }> };
      };
      expect(listedBody.data.providers.map((row) => row.providerKey)).toEqual(
        expect.arrayContaining([
          "newsapi_org",
          "freenewsapi_io",
          "newsdata_io",
        ]),
      );

      const disabled = await patchNewsProvider(
        jsonRequest(
          `http://localhost/api/admin/news/providers/${providerKey}/credentials/${credentialId}`,
          "PATCH",
          administrator.headers,
          { status: "disabled", changeReason: "Integration test" },
        ),
        { params: Promise.resolve({ providerKey, credentialId }) },
      );
      expect(disabled.status).toBe(200);
      expect(await disabled.json()).toMatchObject({
        data: { status: "disabled", previousStatus: "active" },
      });

      const settings = await putNewsSettings(
        jsonRequest(
          `http://localhost/api/admin/news/providers/${providerKey}/settings`,
          "PUT",
          administrator.headers,
          { enabled: true, eligibility: "development_only" },
        ),
        { params: Promise.resolve({ providerKey }) },
      );
      expect(settings.status).toBe(200);
      expect(await settings.json()).toMatchObject({
        data: { providerKey, enabled: true, eligibility: "development_only" },
      });

      const checked = await checkNewsProvider(
        jsonRequest(
          `http://localhost/api/admin/news/providers/${providerKey}/check`,
          "POST",
          administrator.headers,
        ),
        { params: Promise.resolve({ providerKey }) },
      );
      expect(checked.status).toBe(200);
      expect(await checked.json()).toMatchObject({
        data: {
          providerKey,
          networkCalled: false,
          quotaConsumed: false,
          storedActiveCredentials: 0,
        },
      });
    } finally {
      if (credentialId) {
        await testDb
          .delete(auditEvents)
          .where(eq(auditEvents.targetId, credentialId));
        await testDb
          .delete(providerCredentials)
          .where(eq(providerCredentials.id, credentialId));
      }
      if (priorProvider) {
        await testDb
          .update(ingestionProviders)
          .set(priorProvider)
          .where(eq(ingestionProviders.providerKey, providerKey));
      } else {
        await testDb
          .delete(ingestionProviders)
          .where(eq(ingestionProviders.providerKey, providerKey));
      }
      const newAuditIds = (
        await testDb
          .select({ id: auditEvents.id })
          .from(auditEvents)
          .where(eq(auditEvents.targetId, providerKey))
      )
        .map((row) => row.id)
        .filter((id) => !priorAuditIds.includes(id));
      if (newAuditIds.length > 0) {
        await testDb
          .delete(auditEvents)
          .where(inArray(auditEvents.id, newAuditIds));
      }
      await testDb
        .delete(users)
        .where(inArray(users.id, [administrator.userId]));
    }
  });

  it("rejects unknown news provider keys", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createAdministratorSession();
    try {
      const response = await createNewsProvider(
        jsonRequest(
          "http://localhost/api/admin/news/providers",
          "POST",
          administrator.headers,
          {
            providerKey: "unregistered_news_provider",
            label: "Nope",
            apiKey: "news-test-unregistered",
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
