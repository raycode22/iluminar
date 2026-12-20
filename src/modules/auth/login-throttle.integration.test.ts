import { randomBytes, randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { loginAttempts } from "@/server/db/schema";
import * as schema from "@/server/db/schema";
import {
  LOGIN_MAX_FAILURES_PER_EMAIL,
  LOGIN_MAX_FAILURES_PER_IP,
  LOGIN_THROTTLE_WINDOW_MS,
  readLoginThrottle,
  recordLoginAttempt,
} from "@/modules/auth/login-throttle";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

integrationDescribe("persistent login throttle", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("locks out repeated failures and resets the email counter on success", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const now = new Date("2035-01-01T00:00:00.000Z");
    const email = `throttle-${randomUUID()}@example.test`;
    const ipHash = randomBytes(32).toString("hex");

    try {
      for (let index = 0; index < LOGIN_MAX_FAILURES_PER_EMAIL; index += 1) {
        await recordLoginAttempt(testDb, {
          email,
          ipHash,
          succeeded: false,
          now: new Date(now.getTime() + index),
        });
      }
      expect(
        await readLoginThrottle(testDb, {
          email,
          ipHash,
          now: new Date(now.getTime() + 1000),
        }),
      ).toMatchObject({ limited: true, reason: "email" });

      await recordLoginAttempt(testDb, {
        email,
        ipHash,
        succeeded: true,
        now: new Date(now.getTime() + 2000),
      });
      expect(
        await readLoginThrottle(testDb, {
          email,
          ipHash,
          now: new Date(now.getTime() + 3000),
        }),
      ).toEqual({ limited: false });

      // Old failures fall out of the bounded window.
      expect(
        await readLoginThrottle(testDb, {
          email,
          ipHash,
          now: new Date(now.getTime() + LOGIN_THROTTLE_WINDOW_MS + 10_000),
        }),
      ).toEqual({ limited: false });
    } finally {
      await testDb
        .delete(loginAttempts)
        .where(
          or(eq(loginAttempts.email, email), eq(loginAttempts.ipHash, ipHash)),
        );
    }
  });

  it("keeps an address locked out after one account succeeds", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const now = new Date("2035-01-02T00:00:00.000Z");
    const ipHash = randomBytes(32).toString("hex");
    const successfulEmail = `throttle-success-${randomUUID()}@example.test`;
    const freshEmail = `throttle-fresh-${randomUUID()}@example.test`;

    try {
      await testDb.insert(loginAttempts).values(
        Array.from({ length: LOGIN_MAX_FAILURES_PER_IP }, () => ({
          email: `throttle-ip-${randomUUID()}@example.test`,
          ipHash,
          succeeded: false,
          attemptedAt: now,
        })),
      );
      await recordLoginAttempt(testDb, {
        email: successfulEmail,
        ipHash,
        succeeded: true,
        now: new Date(now.getTime() + 1000),
      });
      expect(
        await readLoginThrottle(testDb, {
          email: freshEmail,
          ipHash,
          now: new Date(now.getTime() + 2000),
        }),
      ).toMatchObject({ limited: true, reason: "ip" });
    } finally {
      await testDb
        .delete(loginAttempts)
        .where(eq(loginAttempts.ipHash, ipHash));
    }
  });
});
