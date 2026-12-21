import { readFile } from "node:fs/promises";
import { stdout } from "node:process";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import {
  contentItems,
  entities,
  sourceEndpoints,
} from "../src/server/db/schema.ts";
import {
  aggregatorCatalogPath,
  parseAggregatorCatalog,
  type AggregatorCatalog,
} from "../src/modules/sources/aggregator-catalog.ts";
import {
  ingestAggregatorCatalog,
  planAggregatorFeeds,
  type AggregatorPersist,
  type PolicyGate,
} from "../src/modules/sources/aggregator-ingestion.ts";
import { buildFreshnessFeedUrl } from "../src/modules/sources/google-news-rss.ts";
import {
  createLocalDatabase,
  optional,
  parseArguments,
  repeated,
  runOperatorCommand,
} from "./operator-common.ts";

function hostnameOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function printCatalogSummary(catalog: AggregatorCatalog): void {
  const s = catalog.summary;
  stdout.write("Aggregator catalog\n");
  stdout.write(`  data rows: ${s.dataRows}\n`);
  stdout.write(`  accepted entries: ${s.acceptedEntries}\n`);
  stdout.write(`  Tier 3 excluded: ${s.excludedTier3}\n`);
  stdout.write(`  security hard-block rejections: ${s.rejectedHardBlock}\n`);
  stdout.write(`  invalid row rejections: ${s.rejectedInvalidRow}\n`);
  stdout.write(`  invalid URL rejections: ${s.rejectedInvalidUrl}\n`);
  stdout.write(`  native feed entries: ${s.nativeFeedEntries}\n`);
  stdout.write(`  bridge entries: ${s.bridgeFeedEntries}\n`);
  stdout.write(
    `  entries without a fetchable URL: ${s.entriesWithoutFetchableUrl}\n`,
  );
  for (const [tier, count] of Object.entries(s.tierCounts)) {
    stdout.write(`  tier ${tier}: ${count}\n`);
  }
}

function printPlan(
  catalog: AggregatorCatalog,
  input: { limit: number; outlets: string[]; tier?: 1 | 2 },
): void {
  const { planned, skipped } = planAggregatorFeeds(catalog, input);
  stdout.write(`\nPlanned feeds (${planned.length})\n`);
  for (const [index, feed] of planned.entries()) {
    stdout.write(
      `  [${index + 1}] ${feed.entry.outletName} (${feed.entry.tier}) -> ${feed.kind}\n`,
    );
    stdout.write(`      feed: ${feed.feedUrl}\n`);
    if (feed.fallbackUrl) stdout.write(`      fallback: ${feed.fallbackUrl}\n`);
    const domain = hostnameOf(feed.entry.primaryWebsite);
    if (domain) {
      try {
        stdout.write(
          `      freshness query: ${buildFreshnessFeedUrl(domain)}\n`,
        );
      } catch {
        stdout.write(`      freshness query: unavailable for ${domain}\n`);
      }
    }
  }
  if (skipped.length > 0) {
    stdout.write(`\nSkipped feeds (${skipped.length})\n`);
    for (const entry of skipped) {
      stdout.write(`  ${entry.outletName}: ${entry.reason}\n`);
    }
  }
}

function createPolicyGate(
  db: ReturnType<typeof createLocalDatabase>["db"],
): PolicyGate {
  return async ({ hostnames, explicitEndpointId }) => {
    if (explicitEndpointId) {
      const [endpoint] = await db
        .select({ id: sourceEndpoints.id })
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.id, explicitEndpointId))
        .limit(1);
      return endpoint
        ? { authorized: true, endpointId: endpoint.id }
        : { authorized: false, reason: "no_authorized_endpoint" };
    }
    const rows = await db
      .select({
        endpointId: sourceEndpoints.id,
        url: sourceEndpoints.url,
        domain: entities.canonicalDomain,
      })
      .from(sourceEndpoints)
      .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
      .where(
        and(
          eq(sourceEndpoints.status, "active"),
          isNull(sourceEndpoints.deactivatedAt),
        ),
      );
    const normalizedHosts = hostnames
      .map((host) => host.toLowerCase().replace(/^www\./, ""))
      .filter(Boolean);
    for (const row of rows) {
      const endpointHost = hostnameOf(row.url);
      const domain = row.domain?.toLowerCase().replace(/^www\./, "") ?? null;
      const matches = normalizedHosts.some(
        (host) =>
          (endpointHost !== null && host === endpointHost) ||
          (domain !== null && (host === domain || host.endsWith(`.${domain}`))),
      );
      if (matches) return { authorized: true, endpointId: row.endpointId };
    }
    return { authorized: false, reason: "no_authorized_endpoint" };
  };
}

function createPersist(
  db: ReturnType<typeof createLocalDatabase>["db"],
): AggregatorPersist {
  return async ({ endpointId, articles }) => {
    let inserted = 0;
    await db.transaction(async (transaction) => {
      for (const article of articles) {
        const [row] = await transaction
          .insert(contentItems)
          .values({
            endpointId,
            canonicalUrl: article.link,
            platformId: article.guid,
            title: article.title,
            author: article.author,
            language: article.language,
            publishedAt: article.publishedUtc
              ? new Date(article.publishedUtc)
              : null,
            permittedExcerpt: article.permittedExcerpt,
            fingerprint: article.dedupHash,
            extractionVersion: "aggregator-v1",
            acquisitionMethod: article.ingestionSource,
            category: article.category,
            imageUrl: article.imageUrl,
            externalGuid: article.guid,
            provenance: {
              outletName: article.outletName,
              publisherHostname: article.publisherHostname,
              sourceName: article.sourceName,
              feedUrl: article.feedUrl,
              ingestionSource: article.ingestionSource,
              publishedManila: article.publishedManila,
              dedupHash: article.dedupHash,
            },
            rightsMetadata: {
              metadataOnly: true,
              collection: "aggregator_catalog",
            },
          })
          .onConflictDoNothing()
          .returning({ id: contentItems.id });
        if (row) inserted += 1;
      }
    });
    return inserted;
  };
}

runOperatorCommand("Aggregator ingestion", async () => {
  const args = parseArguments(process.argv.slice(2), {
    limit: {},
    outlet: { repeatable: true },
    tier: {},
    "dry-run": { flag: true },
    "no-network": { flag: true },
    persist: { flag: true },
  });
  const limit = z.coerce
    .number()
    .int()
    .min(1)
    .max(20)
    .parse(optional(args, "limit") ?? "5");
  const tierRaw = optional(args, "tier");
  const tier =
    tierRaw === undefined
      ? undefined
      : (z.enum(["1", "2"]).parse(tierRaw) as "1" | "2");
  const outlets = repeated(args, "outlet");
  const dryRun = Boolean(args["dry-run"]);
  const noNetwork = Boolean(args["no-network"]);
  const shouldPersist = Boolean(args.persist);
  if (shouldPersist && (dryRun || noNetwork)) {
    throw new Error(
      "--persist cannot be combined with --dry-run or --no-network",
    );
  }

  const catalog = parseAggregatorCatalog(
    await readFile(aggregatorCatalogPath, "utf8"),
  );
  printCatalogSummary(catalog);

  if (dryRun || noNetwork) {
    printPlan(catalog, {
      limit,
      outlets,
      tier: tier === undefined ? undefined : tier === "1" ? 1 : 2,
    });
    return;
  }

  const { client, db } = createLocalDatabase();
  try {
    const result = await ingestAggregatorCatalog(catalog, {
      limit,
      outlets,
      tier: tier === undefined ? undefined : tier === "1" ? 1 : 2,
      policyGate: createPolicyGate(db),
      persist: shouldPersist ? createPersist(db) : undefined,
    });
    stdout.write(`\nRun summary\n${JSON.stringify(result.summary, null, 2)}\n`);
    if (result.skipped.length > 0) {
      stdout.write(`\nSkipped\n${JSON.stringify(result.skipped, null, 2)}\n`);
    }
  } finally {
    await client.end();
  }
});
