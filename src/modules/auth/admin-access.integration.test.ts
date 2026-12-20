import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { GET as getOverview } from "@/app/api/admin/overview/route";
import { hashPassword } from "@/modules/auth/password";
import {
  SESSION_COOKIE,
  createSessionToken,
  hashToken,
} from "@/modules/auth/session";
import { requireAdministratorApi } from "@/server/api";
import { sessions, users } from "@/server/db/schema";
import * as schema from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

function requestWithSession(token?: string): Request {
  return new Request("http://localhost/api/admin/overview", {
    headers: token
      ? { cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}` }
      : {},
  });
}

async function createSyntheticSession(role: "administrator" | "editor") {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const credentials = await hashPassword("long-secure-password");
  const [user] = await testDb
    .insert(users)
    .values({
      email: `admin-access-${randomUUID()}@example.test`,
      displayName: "Synthetic admin-access user",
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
  return { id: user.id, token };
}

integrationDescribe("administrator API access", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("returns 401 without a session", async () => {
    const result = await requireAdministratorApi(requestWithSession());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("returns 403 for a non-administrator session", async () => {
    const editor = await createSyntheticSession("editor");
    try {
      const result = await requireAdministratorApi(
        requestWithSession(editor.token),
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.response.status).toBe(403);
    } finally {
      await testDb?.delete(users).where(inArray(users.id, [editor.id]));
    }
  });

  it("allows an administrator and serves the bounded overview", async () => {
    const administrator = await createSyntheticSession("administrator");
    try {
      const result = await requireAdministratorApi(
        requestWithSession(administrator.token),
      );
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.user.id).toBe(administrator.id);

      const response = await getOverview(
        requestWithSession(administrator.token),
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        data: {
          users: { total: number; byRole: Record<string, number> };
          sessions: { active: number };
          auditEvents: { last24Hours: number };
        };
      };
      expect(body.data.users.total).toBeGreaterThanOrEqual(1);
      expect(body.data.users.byRole.administrator).toBeGreaterThanOrEqual(1);
      expect(body.data.sessions.active).toBeGreaterThanOrEqual(1);
      expect(body.data.auditEvents.last24Hours).toBeGreaterThanOrEqual(0);
    } finally {
      await testDb?.delete(users).where(inArray(users.id, [administrator.id]));
    }
  });

  it("rejects unauthenticated and non-administrator overview requests", async () => {
    const unauthenticated = await getOverview(requestWithSession());
    expect(unauthenticated.status).toBe(401);

    const editor = await createSyntheticSession("editor");
    try {
      const forbidden = await getOverview(requestWithSession(editor.token));
      expect(forbidden.status).toBe(403);
    } finally {
      await testDb?.delete(users).where(inArray(users.id, [editor.id]));
    }
  });
});
