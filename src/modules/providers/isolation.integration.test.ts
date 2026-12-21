import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  entities,
  ingestionProviders,
  ingestionRuns,
  providerCollectionRuns,
  providerCollectionState,
  sourceEndpoints,
} from "@/server/db/schema";
import { collectFromProvider } from "@/modules/providers/collect";
import type { ProviderFetch } from "@/modules/providers/provider-fetch";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

integrationDescribe("provider failure isolation", () => {
  afterAll(async () => {
    await client?.end();
  });

  it("records a provider outage as a failed result without touching another provider", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const now = new Date("2026-12-19T12:00:00.000Z");
    const untouchedSuccess = new Date("2026-12-19T09:00:00.000Z");
    await testDb
      .insert(ingestionProviders)
      .values({
        providerKey: "newsdata_io",
        displayName: "NewsData.io",
        enabled: true,
        eligibility: "development_only",
        docsUrl: "https://newsdata.io/documentation",
      })
      .onConflictDoUpdate({
        target: ingestionProviders.providerKey,
        set: { enabled: true },
      });
    await testDb
      .delete(providerCollectionState)
      .where(
        inArray(providerCollectionState.providerKey, [
          "newsdata_io",
          "freenewsapi_io",
        ]),
      );
    await testDb.insert(providerCollectionState).values({
      providerKey: "freenewsapi_io",
      lastSuccessfulAt: untouchedSuccess,
      circuitState: "closed",
    });

    const failingFetch: ProviderFetch = async () => ({
      status: 503,
      headers: new Headers(),
      body: "{}",
    });

    try {
      const result = await collectFromProvider("newsdata_io", {
        now,
        fetchImpl: failingFetch,
        credential: "failure-isolation-test-credential",
      });
      expect(result.status).toBe("failed");
      expect(result.errorCode).toBe("PROVIDER_HTTP_ERROR");
      expect(result.ingestedArticles).toBe(0);

      const [failedState] = await testDb
        .select()
        .from(providerCollectionState)
        .where(eq(providerCollectionState.providerKey, "newsdata_io"));
      expect(failedState).toMatchObject({
        consecutiveFailures: 1,
        circuitState: "closed",
      });

      const [otherState] = await testDb
        .select()
        .from(providerCollectionState)
        .where(eq(providerCollectionState.providerKey, "freenewsapi_io"));
      expect(otherState.lastSuccessfulAt).toEqual(untouchedSuccess);
      expect(otherState.consecutiveFailures).toBe(0);
      expect(otherState.circuitState).toBe("closed");
    } finally {
      const endpoints = await testDb
        .select({
          id: sourceEndpoints.id,
          owner: sourceEndpoints.ownerEntityId,
        })
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.url, "https://newsdata.io/"));
      const endpointIds = endpoints.map((row) => row.id);
      await testDb
        .delete(providerCollectionRuns)
        .where(eq(providerCollectionRuns.providerKey, "newsdata_io"));
      if (endpointIds.length) {
        await testDb
          .delete(ingestionRuns)
          .where(inArray(ingestionRuns.endpointId, endpointIds));
        await testDb
          .delete(sourceEndpoints)
          .where(inArray(sourceEndpoints.id, endpointIds));
      }
      const owners = [...new Set(endpoints.map((row) => row.owner))];
      if (owners.length) {
        await testDb.delete(entities).where(inArray(entities.id, owners));
      }
      await testDb
        .delete(providerCollectionState)
        .where(
          inArray(providerCollectionState.providerKey, [
            "newsdata_io",
            "freenewsapi_io",
          ]),
        );
      await testDb
        .delete(ingestionProviders)
        .where(eq(ingestionProviders.providerKey, "newsdata_io"));
    }
  });
});
