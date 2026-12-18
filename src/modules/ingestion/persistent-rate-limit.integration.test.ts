import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import { reserveIngestionRequest } from "@/modules/ingestion/persistent-rate-limit";
import * as schema from "@/server/db/schema";
import { ingestionRateLimitWindows } from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

integrationDescribe("persistent ingestion rate limits", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("atomically enforces source and global request limits", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");

    const firstEndpointId = randomUUID();
    const secondEndpointId = randomUUID();
    const concurrentEndpointId = randomUUID();
    const now = new Date("2001-02-03T04:05:06.000Z");
    const windowStart = new Date("2001-02-03T04:00:00.000Z");
    const globalKey = "global:ingestion";

    try {
      expect(
        await reserveIngestionRequest(testDb, firstEndpointId, 1, {
          now,
          globalLimit: 2,
        }),
      ).toBe(true);
      expect(
        await reserveIngestionRequest(testDb, firstEndpointId, 1, {
          now,
          globalLimit: 2,
        }),
      ).toBe(false);
      expect(
        await reserveIngestionRequest(testDb, secondEndpointId, 2, {
          now,
          globalLimit: 2,
        }),
      ).toBe(true);
      expect(
        await reserveIngestionRequest(testDb, secondEndpointId, 2, {
          now,
          globalLimit: 2,
        }),
      ).toBe(false);

      const concurrentResults = await Promise.all(
        Array.from({ length: 12 }, () =>
          reserveIngestionRequest(testDb, concurrentEndpointId, 10, {
            now,
            globalLimit: 12,
          }),
        ),
      );
      expect(concurrentResults.filter(Boolean)).toHaveLength(10);

      const [globalWindow] = await testDb
        .select()
        .from(ingestionRateLimitWindows)
        .where(
          and(
            eq(ingestionRateLimitWindows.bucketKey, globalKey),
            eq(ingestionRateLimitWindows.windowStart, windowStart),
          ),
        );
      expect(globalWindow?.requestCount).toBe(12);
    } finally {
      await testDb
        .delete(ingestionRateLimitWindows)
        .where(eq(ingestionRateLimitWindows.windowStart, windowStart));
    }
  });
});
