import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/modules/auth/password";
import {
  createSessionToken,
  getSession,
  hashToken,
  revokeSession,
  revokeUserSessions,
  SESSION_COOKIE,
} from "@/modules/auth/session";
import { sessions, users } from "@/server/db/schema";
import * as schema from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

function sessionRequest(token: string): Request {
  return new Request("http://localhost/api/auth/me", {
    headers: { cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}` },
  });
}

async function createSyntheticUser(role: "administrator" | "analyst") {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const credentials = await hashPassword("long-secure-password");
  const [user] = await testDb
    .insert(users)
    .values({
      email: `session-test-${randomUUID()}@example.test`,
      displayName: "Synthetic session user",
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
      role,
    })
    .returning({ id: users.id });
  return { user, credentials };
}

integrationDescribe("session revocation", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("revokes only the target user's sessions and rejects that cookie", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const target = await createSyntheticUser("administrator");
    const other = await createSyntheticUser("analyst");
    const targetToken = createSessionToken();
    const otherToken = createSessionToken();

    try {
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await testDb.insert(sessions).values([
        {
          tokenHash: hashToken(targetToken),
          userId: target.user.id,
          expiresAt,
        },
        { tokenHash: hashToken(otherToken), userId: other.user.id, expiresAt },
      ]);

      expect(await getSession(sessionRequest(targetToken))).toMatchObject({
        id: target.user.id,
      });
      expect(await revokeUserSessions(target.user.id)).toEqual({ revoked: 1 });
      expect(await getSession(sessionRequest(targetToken))).toBeNull();
      expect(await getSession(sessionRequest(otherToken))).toMatchObject({
        id: other.user.id,
      });
      // Idempotent: nothing active remains for the target.
      expect(await revokeUserSessions(target.user.id)).toEqual({ revoked: 0 });
    } finally {
      await testDb
        .delete(users)
        .where(inArray(users.id, [target.user.id, other.user.id]));
    }
  });

  it("revokes every session after a password reset", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const target = await createSyntheticUser("administrator");
    const firstToken = createSessionToken();
    const secondToken = createSessionToken();

    try {
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await testDb.insert(sessions).values([
        { tokenHash: hashToken(firstToken), userId: target.user.id, expiresAt },
        {
          tokenHash: hashToken(secondToken),
          userId: target.user.id,
          expiresAt,
        },
      ]);

      const nextCredentials = await hashPassword("replacement-password");
      await testDb
        .update(users)
        .set({
          passwordHash: nextCredentials.hash,
          passwordSalt: nextCredentials.salt,
        })
        .where(eq(users.id, target.user.id));

      expect(await revokeUserSessions(target.user.id)).toEqual({ revoked: 2 });
      expect(await getSession(sessionRequest(firstToken))).toBeNull();
      expect(await getSession(sessionRequest(secondToken))).toBeNull();
      expect(
        await verifyPassword(
          "replacement-password",
          nextCredentials.salt,
          nextCredentials.hash,
        ),
      ).toBe(true);
      expect(await revokeUserSessions(target.user.id)).toEqual({ revoked: 0 });
    } finally {
      await testDb.delete(users).where(eq(users.id, target.user.id));
    }
  });

  it("logout revokes only the presented session", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const target = await createSyntheticUser("analyst");
    const loggedOutToken = createSessionToken();
    const remainingToken = createSessionToken();

    try {
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await testDb.insert(sessions).values([
        {
          tokenHash: hashToken(loggedOutToken),
          userId: target.user.id,
          expiresAt,
        },
        {
          tokenHash: hashToken(remainingToken),
          userId: target.user.id,
          expiresAt,
        },
      ]);

      await revokeSession(sessionRequest(loggedOutToken));
      expect(await getSession(sessionRequest(loggedOutToken))).toBeNull();
      expect(await getSession(sessionRequest(remainingToken))).toMatchObject({
        id: target.user.id,
      });
    } finally {
      await testDb.delete(users).where(eq(users.id, target.user.id));
    }
  });
});
