import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { count, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { hashPassword } from "@/modules/auth/password";
import {
  AUTH_CLEANUP_BATCH_SIZE,
  RATE_WINDOW_RETENTION_MS,
  SESSION_RETENTION_MS,
  LOGIN_ATTEMPT_RETENTION_MS,
  cleanupAuthArtifacts,
} from "@/modules/auth/retention";
import {
  ingestionRateLimitWindows,
  loginAttempts,
  sessions,
  users,
} from "@/server/db/schema";
import * as schema from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

// A fixed ancient clock keeps the global cleanup cutoffs behind any real row,
// so the test only ever removes the rows it seeded.
const now = new Date("2000-01-01T00:00:00.000Z");
const loginCutoff = new Date(now.getTime() - LOGIN_ATTEMPT_RETENTION_MS);
const rateCutoff = new Date(now.getTime() - RATE_WINDOW_RETENTION_MS);
const sessionCutoff = new Date(now.getTime() - SESSION_RETENTION_MS);

async function createSyntheticUser() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const credentials = await hashPassword("long-secure-password");
  const [user] = await testDb
    .insert(users)
    .values({
      email: `retention-${randomUUID()}@example.test`,
      displayName: "Synthetic retention user",
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
      role: "analyst",
    })
    .returning({ id: users.id });
  return user.id;
}

integrationDescribe("auth artifact retention", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("prunes rows past each retention boundary and is idempotent", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const prefix = `retention-${randomUUID()}`;
    const userId = await createSyntheticUser();

    try {
      // Remove any ancient leftovers from an interrupted earlier run first.
      await cleanupAuthArtifacts({ now, force: true, database: testDb });
      await testDb.insert(loginAttempts).values([
        {
          email: `${prefix}-old@example.test`,
          attemptedAt: new Date(loginCutoff.getTime() - 1),
        },
        {
          email: `${prefix}-boundary@example.test`,
          attemptedAt: loginCutoff,
        },
        {
          email: `${prefix}-recent@example.test`,
          attemptedAt: new Date(loginCutoff.getTime() + 1),
        },
      ]);
      await testDb.insert(ingestionRateLimitWindows).values([
        {
          bucketKey: `${prefix}-old`,
          windowStart: new Date(rateCutoff.getTime() - 1),
          requestCount: 1,
        },
        {
          bucketKey: `${prefix}-boundary`,
          windowStart: rateCutoff,
          requestCount: 1,
        },
        {
          bucketKey: `${prefix}-recent`,
          windowStart: new Date(rateCutoff.getTime() + 1),
          requestCount: 1,
        },
      ]);
      const expiresAt = new Date(now.getTime() + 60 * 60 * 1000);
      const [oldRevoked, recentRevoked, oldExpired, recentExpired] =
        await testDb
          .insert(sessions)
          .values([
            {
              tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
              userId,
              expiresAt,
              revokedAt: new Date(sessionCutoff.getTime() - 1),
            },
            {
              tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
              userId,
              expiresAt,
              revokedAt: new Date(sessionCutoff.getTime() + 1),
            },
            {
              tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
              userId,
              expiresAt: new Date(sessionCutoff.getTime() - 1),
            },
            {
              tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
              userId,
              expiresAt: new Date(sessionCutoff.getTime() + 1),
            },
          ])
          .returning({ id: sessions.id });

      const first = await cleanupAuthArtifacts({
        now,
        force: true,
        database: testDb,
      });
      expect(first).toMatchObject({
        skipped: false,
        loginAttempts: 1,
        rateWindows: 1,
        sessions: 2,
      });

      const [remainingAttempts] = await testDb
        .select({ value: count() })
        .from(loginAttempts)
        .where(
          inArray(loginAttempts.email, [
            `${prefix}-boundary@example.test`,
            `${prefix}-recent@example.test`,
          ]),
        );
      expect(Number(remainingAttempts.value)).toBe(2);
      const [remainingWindows] = await testDb
        .select({ value: count() })
        .from(ingestionRateLimitWindows)
        .where(
          inArray(ingestionRateLimitWindows.bucketKey, [
            `${prefix}-boundary`,
            `${prefix}-recent`,
          ]),
        );
      expect(Number(remainingWindows.value)).toBe(2);
      const remainingSessions = await testDb
        .select({ id: sessions.id })
        .from(sessions)
        .where(inArray(sessions.id, [recentRevoked.id, recentExpired.id]));
      expect(remainingSessions).toHaveLength(2);
      expect(
        await testDb
          .select({ id: sessions.id })
          .from(sessions)
          .where(inArray(sessions.id, [oldRevoked.id, oldExpired.id])),
      ).toHaveLength(0);

      expect(
        await cleanupAuthArtifacts({ now, force: true, database: testDb }),
      ).toEqual({
        skipped: false,
        loginAttempts: 0,
        rateWindows: 0,
        sessions: 0,
      });
    } finally {
      await testDb
        .delete(loginAttempts)
        .where(eq(loginAttempts.email, `${prefix}-boundary@example.test`));
      await testDb
        .delete(loginAttempts)
        .where(eq(loginAttempts.email, `${prefix}-recent@example.test`));
      await testDb
        .delete(ingestionRateLimitWindows)
        .where(
          inArray(ingestionRateLimitWindows.bucketKey, [
            `${prefix}-old`,
            `${prefix}-boundary`,
            `${prefix}-recent`,
          ]),
        );
      await testDb.delete(users).where(eq(users.id, userId));
    }
  });

  it("deletes at most one batch per table per run", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const email = `retention-batch-${randomUUID()}@example.test`;

    try {
      await testDb.insert(loginAttempts).values(
        Array.from({ length: AUTH_CLEANUP_BATCH_SIZE + 5 }, () => ({
          email,
          attemptedAt: new Date(loginCutoff.getTime() - 1),
        })),
      );

      const first = await cleanupAuthArtifacts({
        now,
        force: true,
        database: testDb,
      });
      expect(first.skipped).toBe(false);
      if (first.skipped) return;
      expect(first.loginAttempts).toBe(AUTH_CLEANUP_BATCH_SIZE);
      const [afterFirst] = await testDb
        .select({ value: count() })
        .from(loginAttempts)
        .where(eq(loginAttempts.email, email));
      expect(Number(afterFirst.value)).toBe(5);

      const second = await cleanupAuthArtifacts({
        now,
        force: true,
        database: testDb,
      });
      expect(second.skipped).toBe(false);
      if (second.skipped) return;
      expect(second.loginAttempts).toBeGreaterThanOrEqual(5);
      const [afterSecond] = await testDb
        .select({ value: count() })
        .from(loginAttempts)
        .where(eq(loginAttempts.email, email));
      expect(Number(afterSecond.value)).toBe(0);
    } finally {
      await testDb.delete(loginAttempts).where(eq(loginAttempts.email, email));
    }
  });

  it("preserves active sessions and skips when the marker is recent", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const userId = await createSyntheticUser();

    try {
      const [active] = await testDb
        .insert(sessions)
        .values({
          tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
          userId,
          expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
        })
        .returning({ id: sessions.id });

      // A forced run sets the in-process marker for `now`...
      const forced = await cleanupAuthArtifacts({
        now,
        force: true,
        database: testDb,
      });
      expect(forced.skipped).toBe(false);
      // ...so an unforced run at the same clock is skipped.
      expect(await cleanupAuthArtifacts({ now, database: testDb })).toEqual({
        skipped: true,
      });

      expect(
        await testDb
          .select({ id: sessions.id })
          .from(sessions)
          .where(eq(sessions.id, active.id)),
      ).toHaveLength(1);
    } finally {
      await testDb.delete(users).where(eq(users.id, userId));
    }
  });
});
