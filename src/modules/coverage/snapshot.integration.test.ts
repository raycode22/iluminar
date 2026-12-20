import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  contentItems,
  entities,
  providerArticleProvenance,
  sourceEndpoints,
} from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

type ArticleGraph = {
  entity: { id: string };
  endpoint: { id: string };
  article: { id: string };
};

async function createArticle(options: {
  publisherName: string;
  apiProvider?: boolean;
  provenancePublisherName?: string;
}): Promise<ArticleGraph> {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [entity] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: options.publisherName,
      metadata: options.apiProvider ? { apiProvider: true } : {},
    })
    .returning();
  const [endpoint] = await testDb
    .insert(sourceEndpoints)
    .values({
      ownerEntityId: entity.id,
      platform: "rss",
      endpointType: "rss_atom",
      url: `https://coverage-test-${suffix}.example/feed.xml`,
    })
    .returning();
  const [article] = await testDb
    .insert(contentItems)
    .values({
      endpointId: endpoint.id,
      canonicalUrl: `https://coverage-test-${suffix}.example/story`,
      title: `Coverage test article ${suffix}`,
      fingerprint: `coverage-test-${suffix}`,
      extractionVersion: "test-v1",
      publishedAt: new Date(),
    })
    .returning();
  if (options.provenancePublisherName) {
    await testDb.insert(providerArticleProvenance).values({
      providerKey: "test-provider",
      providerArticleId: suffix,
      contentItemId: article.id,
      articleUrl: article.canonicalUrl,
      publisherName: options.provenancePublisherName,
      disposition: "accepted",
      fetchedAt: new Date(),
    });
  }
  return { entity, endpoint, article };
}

async function cleanupGraph(graphs: ArticleGraph[]) {
  if (!testDb) return;
  for (const graph of graphs) {
    await testDb
      .delete(providerArticleProvenance)
      .where(eq(providerArticleProvenance.contentItemId, graph.article.id));
    await testDb
      .delete(contentItems)
      .where(eq(contentItems.id, graph.article.id));
    await testDb
      .delete(sourceEndpoints)
      .where(eq(sourceEndpoints.id, graph.endpoint.id));
    await testDb.delete(entities).where(eq(entities.id, graph.entity.id));
  }
}

integrationDescribe("getCoverageSnapshot", () => {
  it("attributes provenance publishers and excludes API channel names", async () => {
    const { getCoverageSnapshot } = await import("@/modules/coverage/snapshot");
    const suffix = randomUUID();
    const directPublisher = `Coverage Direct Publisher ${suffix}`;
    const provenancePublisher = `Coverage Provenance Publisher ${suffix}`;
    const apiChannel = `Coverage API Channel ${suffix}`;
    const apiChannelWithProvenance = `Coverage API Delivery ${suffix}`;
    const graphs: ArticleGraph[] = [];
    try {
      graphs.push(
        await createArticle({ publisherName: directPublisher }),
        await createArticle({
          publisherName: apiChannel,
          apiProvider: true,
        }),
        await createArticle({
          publisherName: apiChannelWithProvenance,
          apiProvider: true,
          provenancePublisherName: provenancePublisher,
        }),
      );
      const snapshot = await getCoverageSnapshot({ windowDays: 1 });
      const names = snapshot.summary.publisherCounts.map(
        (publisher) => publisher.publisherName,
      );
      expect(names).toContain(directPublisher);
      expect(names).toContain(provenancePublisher);
      expect(names).not.toContain(apiChannel);
      expect(names).not.toContain(apiChannelWithProvenance);
      expect(
        snapshot.summary.unknownPublisher.observations,
      ).toBeGreaterThanOrEqual(1);
      expect(snapshot.summary.denominator).toBeGreaterThanOrEqual(3);
      expect(snapshot.attributionRule).toContain("API provider channel names");
      expect(snapshot.summary.sampleLabel).toBe("Observed sample");
    } finally {
      await cleanupGraph(graphs);
    }
  });
});

afterAll(async () => {
  await client?.end();
});
