import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq, inArray, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { GET as listUsers } from "@/app/api/admin/users/route";
import { PATCH as changeRole } from "@/app/api/admin/users/[userId]/role/route";
import { PATCH as changeStatus } from "@/app/api/admin/users/[userId]/status/route";
import { POST as revokeSessions } from "@/app/api/admin/users/[userId]/revoke-sessions/route";
import { GET as getRegistrationPolicy } from "@/app/api/admin/registration-policy/route";
import { hashPassword } from "@/modules/auth/password";
import {
  SESSION_COOKIE,
  createSessionToken,
  getSession,
  hashToken,
} from "@/modules/auth/session";
import { auditEvents, sessions, users } from "@/server/db/schema";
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

async function createUserWithSession(
  role: "administrator" | "editor",
): Promise<{ id: string; token: string; email: string }> {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const credentials = await hashPassword("long-secure-password");
  const email = `user-admin-${randomUUID()}@example.test`;
  const [user] = await testDb
    .insert(users)
    .values({
      email,
      displayName: "Synthetic user-admin user",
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
  return { id: user.id, token, email };
}

function sessionHeaders(token: string): Record<string, string> {
  return { cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}` };
}

function sessionRequest(token: string): Request {
  return new Request("http://localhost/api/auth/me", {
    headers: sessionHeaders(token),
  });
}

integrationDescribe("user administration", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("lists users without credentials and reports active sessions", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createUserWithSession("administrator");
    const editor = await createUserWithSession("editor");
    try {
      const response = await listUsers(
        new Request(
          `http://localhost/api/admin/users?search=${encodeURIComponent(editor.email)}`,
          { headers: sessionHeaders(administrator.token) },
        ),
      );
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).not.toContain("passwordHash");
      expect(text).not.toContain("passwordSalt");
      const body = JSON.parse(text) as {
        data: Array<{ id: string; activeSessionCount: number }>;
      };
      expect(body.data).toHaveLength(1);
      expect(body.data[0]).toMatchObject({
        id: editor.id,
        activeSessionCount: 1,
      });
    } finally {
      await cleanupUsers([administrator.id, editor.id]);
    }
  });

  it("guards the last administrator and audits role changes", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    // Park administrators left by other files so this scenario controls the
    // last-administrator state deterministically.
    const parked = await testDb
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, "administrator"), eq(users.status, "active")));
    if (parked.length > 0) {
      await testDb
        .update(users)
        .set({ status: "deactivated" })
        .where(
          inArray(
            users.id,
            parked.map((row) => row.id),
          ),
        );
    }
    const administrator = await createUserWithSession("administrator");
    const secondAdministrator = await createUserWithSession("administrator");
    try {
      const demoted = await changeRole(
        jsonRequest(
          `http://localhost/api/admin/users/${secondAdministrator.id}/role`,
          "PATCH",
          sessionHeaders(administrator.token),
          { role: "reviewer", rationale: "Second administrator demoted" },
        ),
        { params: Promise.resolve({ userId: secondAdministrator.id }) },
      );
      expect(demoted.status).toBe(200);
      expect(await demoted.json()).toMatchObject({
        data: { id: secondAdministrator.id, role: "reviewer" },
      });

      const lastAdmin = await changeRole(
        jsonRequest(
          `http://localhost/api/admin/users/${administrator.id}/role`,
          "PATCH",
          sessionHeaders(administrator.token),
          { role: "editor", rationale: "Attempt to demote the last admin" },
        ),
        { params: Promise.resolve({ userId: administrator.id }) },
      );
      expect(lastAdmin.status).toBe(409);

      const [audit] = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, secondAdministrator.id));
      expect(audit?.metadata).toMatchObject({
        previousRole: "administrator",
        nextRole: "reviewer",
        selfChange: false,
      });
    } finally {
      await cleanupUsers([administrator.id, secondAdministrator.id]);
      if (parked.length > 0) {
        await testDb
          .update(users)
          .set({ status: "active" })
          .where(
            inArray(
              users.id,
              parked.map((row) => row.id),
            ),
          );
      }
    }
  });

  it("revokes sessions on deactivation and through the revoke route", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createUserWithSession("administrator");
    const deactivated = await createUserWithSession("editor");
    const revoked = await createUserWithSession("editor");
    try {
      const statusResponse = await changeStatus(
        jsonRequest(
          `http://localhost/api/admin/users/${deactivated.id}/status`,
          "PATCH",
          sessionHeaders(administrator.token),
          { status: "inactive", rationale: "Deactivation integration test" },
        ),
        { params: Promise.resolve({ userId: deactivated.id }) },
      );
      expect(statusResponse.status).toBe(200);
      expect(await statusResponse.json()).toMatchObject({
        data: { id: deactivated.id, status: "inactive", revokedSessions: 1 },
      });
      expect(await getSession(sessionRequest(deactivated.token))).toBeNull();

      const repeated = await changeStatus(
        jsonRequest(
          `http://localhost/api/admin/users/${deactivated.id}/status`,
          "PATCH",
          sessionHeaders(administrator.token),
          { status: "inactive", rationale: "Repeated status change" },
        ),
        { params: Promise.resolve({ userId: deactivated.id }) },
      );
      expect(repeated.status).toBe(409);

      const revokeResponse = await revokeSessions(
        jsonRequest(
          `http://localhost/api/admin/users/${revoked.id}/revoke-sessions`,
          "POST",
          sessionHeaders(administrator.token),
          { rationale: "Revoke integration test" },
        ),
        { params: Promise.resolve({ userId: revoked.id }) },
      );
      expect(revokeResponse.status).toBe(200);
      expect(await revokeResponse.json()).toMatchObject({
        data: { userId: revoked.id, revoked: 1 },
      });
      expect(await getSession(sessionRequest(revoked.token))).toBeNull();
    } finally {
      await cleanupUsers([administrator.id, deactivated.id, revoked.id]);
    }
  });

  it("returns the registration policy to administrators", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const administrator = await createUserWithSession("administrator");
    try {
      const response = await getRegistrationPolicy(
        new Request("http://localhost/api/admin/registration-policy", {
          headers: sessionHeaders(administrator.token),
        }),
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        data: { policy: expect.stringMatching(/open|invite_only|closed/) },
      });
    } finally {
      await cleanupUsers([administrator.id]);
    }
  });
});

async function cleanupUsers(userIds: string[]) {
  if (!testDb || userIds.length === 0) return;
  await testDb
    .delete(auditEvents)
    .where(
      or(
        inArray(auditEvents.actorUserId, userIds),
        inArray(auditEvents.targetId, userIds),
      ),
    );
  await testDb.delete(users).where(inArray(users.id, userIds));
}
