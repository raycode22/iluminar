import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItems,
  entities,
  ingestionProviders,
  ingestionRuns,
  providerArticleProvenance,
  providerCollectionRuns,
  providerCollectionState,
  providerQuotaSnapshots,
  sourceEndpoints,
} from "@/server/db/schema";
import { persistFeedItems } from "@/modules/articles/persistence";
import {
  assessPhilippineRelevance,
  type PhilippineRelevanceClassification,
} from "@/modules/providers/philippines-relevance";
import {
  classifyProviderFailure,
  circuitForAttempt,
  nextCircuit,
  providerBlockReason,
  type CircuitState,
  type ProviderRuntimeState,
} from "@/modules/providers/scheduler";
import {
  createProviderFetch,
  parseJsonBody,
  redactedQuotaHeaders,
  type ProviderFetch,
} from "@/modules/providers/provider-fetch";
import { providerAdapters } from "@/modules/providers/registry";
import { getNewsProviderCredentialSecret } from "@/modules/providers/configuration";
import type {
  ProviderArticle,
  ProviderKey,
  ProviderQuota,
} from "@/modules/providers/types";

export const providerExtractionVersion = "provider-normalized-v1";

const defaultApprovedFields = [
  "title",
  "link",
  "author",
  "publishedAt",
  "updatedAt",
  "language",
  "category",
  "imageUrl",
  "permittedExcerpt",
];

type CollectionStatus = "succeeded" | "partial" | "failed" | "skipped";

export type ProviderCollectionResult = {
  providerKey: ProviderKey;
  status: CollectionStatus;
  runId: string | null;
  ingestedArticles: number;
  discovered: number;
  accepted: number;
  rejected: number;
  duplicates: number;
  relevanceCounts: Record<PhilippineRelevanceClassification, number>;
  quota: ProviderQuota | null;
  nextPage: string | null;
  errorCode?: string;
  errorMessage?: string;
};

const emptyRelevance = (): Record<
  PhilippineRelevanceClassification,
  number
> => ({
  confirmed: 0,
  probable: 0,
  uncertain: 0,
  not_relevant: 0,
});

async function ensureProviderEndpoint(providerKey: ProviderKey) {
  const adapter = providerAdapters[providerKey];
  const name = `API provider: ${adapter.displayName}`;
  await db
    .insert(entities)
    .values({
      entityType: "company",
      canonicalName: name,
      metadata: { apiProvider: true, providerKey },
    })
    .onConflictDoNothing({ target: entities.canonicalName });
  const [entity] = await db
    .select({ id: entities.id })
    .from(entities)
    .where(eq(entities.canonicalName, name))
    .limit(1);
  if (!entity) throw new Error("Provider entity could not be resolved");

  const endpointUrl = `${new URL(adapter.docsUrl).origin}/`;
  await db
    .insert(sourceEndpoints)
    .values({
      ownerEntityId: entity.id,
      platform: "api",
      endpointType: "news_api",
      url: endpointUrl,
      status: "inactive",
      termsReviewed: false,
      metadata: { apiProvider: true, providerKey },
    })
    .onConflictDoNothing({ target: sourceEndpoints.url });
  const [endpoint] = await db
    .select({ id: sourceEndpoints.id })
    .from(sourceEndpoints)
    .where(eq(sourceEndpoints.url, endpointUrl))
    .limit(1);
  if (!endpoint) throw new Error("Provider endpoint could not be resolved");
  return { entityId: entity.id, endpointId: endpoint.id };
}

async function ensureState(providerKey: ProviderKey) {
  await db
    .insert(providerCollectionState)
    .values({ providerKey })
    .onConflictDoNothing();
  const [state] = await db
    .select()
    .from(providerCollectionState)
    .where(eq(providerCollectionState.providerKey, providerKey))
    .limit(1);
  if (!state) throw new Error("Provider state could not be resolved");
  return state;
}

async function latestQuota(providerKey: ProviderKey) {
  const [quota] = await db
    .select()
    .from(providerQuotaSnapshots)
    .where(eq(providerQuotaSnapshots.providerKey, providerKey))
    .orderBy(desc(providerQuotaSnapshots.capturedAt))
    .limit(1);
  return quota ?? null;
}

function runtimeState(input: {
  providerKey: ProviderKey;
  enabled: boolean;
  eligibility: string;
  circuitState: string;
  consecutiveFailures: number;
  cooldownUntil: Date | null;
  remaining: number | null;
  limit: number | null;
  resetAt: Date | null;
}) {
  return {
    providerKey: input.providerKey,
    enabled: input.enabled,
    eligibility:
      input.eligibility === "production_eligible"
        ? ("production_eligible" as const)
        : ("development_only" as const),
    circuitState: input.circuitState as CircuitState,
    consecutiveFailures: input.consecutiveFailures,
    cooldownUntil: input.cooldownUntil,
    remainingQuota: input.remaining,
    quotaLimit: input.limit,
    quotaResetAt: input.resetAt,
  };
}

export async function collectFromProvider(
  providerKey: ProviderKey,
  options: {
    now?: Date;
    fetchImpl?: ProviderFetch;
    pageSize?: number;
    publisherDomains?: string[];
    production?: boolean;
    windowHours?: number;
    credential?: string;
  } = {},
): Promise<ProviderCollectionResult> {
  const adapter = providerAdapters[providerKey];
  const now = options.now ?? new Date();
  const credential =
    options.credential ?? (await getNewsProviderCredentialSecret(providerKey));
  const [configuration] = await db
    .select()
    .from(ingestionProviders)
    .where(eq(ingestionProviders.providerKey, providerKey))
    .limit(1);
  const state = await ensureState(providerKey);
  const quota = await latestQuota(providerKey);
  const eligibility: ProviderRuntimeState["eligibility"] =
    (configuration?.eligibility ?? adapter.productionEligible) ===
    "production_eligible"
      ? "production_eligible"
      : "development_only";
  const current = runtimeState({
    providerKey,
    enabled: configuration?.enabled ?? false,
    eligibility,
    circuitState: circuitForAttempt({
      providerKey,
      enabled: configuration?.enabled ?? false,
      eligibility,
      circuitState: state.circuitState as CircuitState,
      consecutiveFailures: state.consecutiveFailures,
      cooldownUntil: state.cooldownUntil,
      remainingQuota: quota?.remaining ?? null,
      quotaLimit: quota?.quotaLimit ?? null,
      quotaResetAt: quota?.resetAt ?? null,
    }),
    consecutiveFailures: state.consecutiveFailures,
    cooldownUntil: state.cooldownUntil,
    remaining: quota?.remaining ?? null,
    limit: quota?.quotaLimit ?? null,
    resetAt: quota?.resetAt ?? null,
  });
  const skip = async (
    errorCode: string,
    errorMessage: string,
  ): Promise<ProviderCollectionResult> => {
    const [run] = await db
      .insert(providerCollectionRuns)
      .values({
        providerKey,
        status: "skipped",
        completedAt: now,
        errorCode,
        errorMessage,
      })
      .returning({ id: providerCollectionRuns.id });
    return {
      providerKey,
      status: "skipped",
      runId: run.id,
      ingestedArticles: 0,
      discovered: 0,
      accepted: 0,
      rejected: 0,
      duplicates: 0,
      relevanceCounts: emptyRelevance(),
      quota: null,
      nextPage: state.pageCursor,
      errorCode,
      errorMessage,
    };
  };

  if (!credential) {
    return skip(
      "CREDENTIAL_MISSING",
      "No replacement API credential is configured for this provider",
    );
  }
  if (!configuration?.enabled) {
    return skip("PROVIDER_DISABLED", "Provider is disabled in configuration");
  }
  const blockReason = providerBlockReason(current, now, {
    reservedQuotaPortion: 0.1,
    production: options.production,
  });
  if (blockReason) {
    return skip(blockReason.toUpperCase(), `Provider blocked: ${blockReason}`);
  }

  const hasCursor = Boolean(state.pageCursor);
  const delayedNow = new Date(
    now.getTime() - adapter.collectionDelayHours * 3_600_000,
  );
  // While a provider cursor is active, keep requesting the same window so
  // pagination is coherent. A stored cursor can be ahead of a delayed window
  // after a delay change; then fall back to one overlapping window rather than
  // getting stuck. Deduplication prevents repeated storage.
  const windowEnd =
    hasCursor && state.lastWindowEnd ? state.lastWindowEnd : delayedNow;
  const windowStart =
    hasCursor && state.lastWindowStart
      ? state.lastWindowStart
      : state.lastWindowEnd && !hasCursor && state.lastWindowEnd < windowEnd
        ? state.lastWindowEnd
        : new Date(
            windowEnd.getTime() - (options.windowHours ?? 24) * 3_600_000,
          );
  if (windowStart >= windowEnd) {
    return skip("WINDOW_EMPTY", "No new collection window is available");
  }

  const { endpointId } = await ensureProviderEndpoint(providerKey);
  const [ingestionRun] = await db
    .insert(ingestionRuns)
    .values({
      endpointId,
      extractionVersion: providerExtractionVersion,
    })
    .returning();
  const [providerRun] = await db
    .insert(providerCollectionRuns)
    .values({
      providerKey,
      ingestionRunId: ingestionRun.id,
      startedAt: now,
    })
    .returning({ id: providerCollectionRuns.id });

  const quotaSnapshot = async (value: ProviderQuota, headers?: Headers) => {
    await db.insert(providerQuotaSnapshots).values({
      providerKey,
      collectionRunId: providerRun.id,
      capturedAt: new Date(),
      dailyUsed: value.dailyUsed ?? null,
      monthlyUsed: value.monthlyUsed ?? null,
      creditsUsed: value.creditsUsed ?? null,
      remaining: value.remaining ?? null,
      quotaLimit: value.limit ?? null,
      resetAt: value.resetAt ?? null,
      rateLimited: value.rateLimited,
      rawHeaders: headers ? redactedQuotaHeaders(headers) : {},
    });
  };

  try {
    const request = (() => {
      try {
        return adapter.buildRequest(
          {
            from: windowStart,
            to: windowEnd,
            page: state.pageCursor ?? undefined,
            pageSize: options.pageSize ?? adapter.defaultPageSize,
            publisherDomains: options.publisherDomains,
          },
          { apiKey: credential },
        );
      } catch (error) {
        throw Object.assign(
          error instanceof Error
            ? error
            : new Error("Invalid provider request"),
          { code: "CONFIGURATION_REQUIRED" },
        );
      }
    })();
    const fetchImpl = options.fetchImpl ?? createProviderFetch(providerKey);
    const response = await fetchImpl(request.url, {
      headers: request.headers,
      signal: AbortSignal.timeout(20_000),
    });
    const responseQuota = adapter.parseQuotaHeaders(response.headers);

    if (response.status === 401 || response.status === 403) {
      throw Object.assign(new Error("Provider authentication failed"), {
        code: "AUTHENTICATION_FAILED",
        httpStatus: response.status,
      });
    }
    if (response.status === 429) {
      await quotaSnapshot(
        { ...responseQuota, rateLimited: true },
        response.headers,
      );
      throw Object.assign(new Error("Provider rate limit reached"), {
        code: "RATE_LIMITED",
        httpStatus: 429,
      });
    }
    if (response.status < 200 || response.status >= 300) {
      throw Object.assign(
        new Error(`Provider returned HTTP ${response.status}`),
        {
          code: "PROVIDER_HTTP_ERROR",
          httpStatus: response.status,
        },
      );
    }

    let payload: unknown;
    try {
      payload = parseJsonBody(response.body);
    } catch (error) {
      throw Object.assign(new Error("Provider returned invalid JSON"), {
        code: "INVALID_PROVIDER_RESPONSE",
        cause: error,
      });
    }
    const page = adapter.parseResponse(payload, {
      from: windowStart,
      to: windowEnd,
      page: state.pageCursor ?? undefined,
      pageSize: options.pageSize ?? adapter.defaultPageSize,
    });
    await quotaSnapshot(
      {
        ...page.quota,
        ...responseQuota,
        rateLimited: page.quota.rateLimited || responseQuota.rateLimited,
      },
      response.headers,
    );

    const rawRejected = page.rejected ?? [];
    const resolvedArticles: ProviderArticle[] = [];
    const resolvedIds = new Set<string>();
    if (adapter.resolveRejectedEntry && rawRejected.length > 0) {
      const signal = AbortSignal.timeout(15_000);
      for (const entry of rawRejected.slice(0, 3)) {
        try {
          const article = await adapter.resolveRejectedEntry(entry, {
            credentials: { apiKey: credential },
            fetchImpl,
            signal,
          });
          if (article) {
            resolvedArticles.push(article);
            resolvedIds.add(entry.providerArticleId);
          }
        } catch {
          // A failed detail lookup leaves the entry in the rejected provenance.
        }
      }
    }
    const providerRejected = rawRejected.filter(
      (entry) => !resolvedIds.has(entry.providerArticleId),
    );
    const providerArticles = [...page.articles, ...resolvedArticles];

    const relevanceCounts = emptyRelevance();
    const assessed = providerArticles.map((article) => {
      const assessment = assessPhilippineRelevance({
        title: article.title,
        description: article.description,
        url: article.url,
        publisherName: article.publisherName,
        publisherDomain: article.publisherDomain,
        language: article.language,
        providerCountry: "ph",
        now,
      });
      relevanceCounts[assessment.classification] += 1;
      return { article, assessment };
    });
    const accepted = assessed.filter(
      ({ assessment }) => assessment.classification !== "not_relevant",
    );
    const rejected = assessed.filter(
      ({ assessment }) => assessment.classification === "not_relevant",
    );

    const existingUrls = accepted.length
      ? await db
          .select({ canonicalUrl: contentItems.canonicalUrl })
          .from(contentItems)
          .where(
            inArray(
              contentItems.canonicalUrl,
              accepted.map(({ article }) => article.url),
            ),
          )
      : [];
    const existingUrlSet = new Set(existingUrls.map((row) => row.canonicalUrl));

    let persistence = {
      created: 0,
      updated: 0,
      duplicates: 0,
      nearDuplicates: 0,
      assignedAutomatically: 0,
      storiesCreated: 0,
      needsReview: 0,
      rejected: rejected.length + providerRejected.length,
    };
    if (accepted.length > 0) {
      persistence = await db.transaction(async (transaction) => {
        const result = await persistFeedItems(transaction, {
          endpointId,
          ingestionRunId: ingestionRun.id,
          feedUrl: request.url.toString(),
          items: accepted.map(({ article }) => ({
            title: article.title,
            link: article.url,
            guid: article.providerArticleId,
            author: article.author,
            publishedAt: article.publishedAt,
            updatedAt: article.providerTimestamp,
            permittedExcerpt: article.description,
            language: article.language,
            category: article.category,
            imageUrl: article.imageUrl,
          })),
          rejectedEntries: rejected.length,
          collectedAt: now,
          extractionVersion: providerExtractionVersion,
          policyReviewId: null,
          approvedMetadataFields: defaultApprovedFields,
          actorLabel: "provider_collection",
          actorUserId: null,
        });

        const stored = await transaction
          .select({
            id: contentItems.id,
            canonicalUrl: contentItems.canonicalUrl,
          })
          .from(contentItems)
          .where(
            inArray(
              contentItems.canonicalUrl,
              accepted.map(({ article }) => article.url),
            ),
          );
        const storedByUrl = new Map(
          stored.map((row) => [row.canonicalUrl, row.id]),
        );
        for (const { article, assessment } of accepted) {
          const contentItemId = storedByUrl.get(article.url) ?? null;
          await transaction
            .insert(providerArticleProvenance)
            .values({
              providerKey,
              providerArticleId: article.providerArticleId,
              collectionRunId: providerRun.id,
              contentItemId,
              articleUrl: article.url,
              publisherName: article.publisherName,
              publisherDomain: article.publisherDomain,
              disposition: existingUrlSet.has(article.url)
                ? "duplicate"
                : "accepted",
              relevanceClassification: assessment.classification,
              rawPayload: article.raw,
              fetchedAt: now,
            })
            .onConflictDoNothing();
          // Preserve the first recorded relevance assessment and its
          // evidence; later observations are duplicates, not corrections.
          if (contentItemId && !existingUrlSet.has(article.url)) {
            await transaction
              .update(contentItems)
              .set({
                relevanceClassification: assessment.classification,
                relevanceConfidence: Math.round(assessment.confidence * 100),
                relevanceClassifierVersion: assessment.classifierVersion,
                relevanceEvidence: assessment.evidence.map((item) => ({
                  ...item,
                })),
              })
              .where(eq(contentItems.id, contentItemId));
          }
        }
        for (const entry of providerRejected) {
          await transaction
            .insert(providerArticleProvenance)
            .values({
              providerKey,
              providerArticleId: entry.providerArticleId,
              collectionRunId: providerRun.id,
              contentItemId: null,
              articleUrl: `provider:${providerKey}:${entry.providerArticleId}`,
              publisherName: "Unknown",
              publisherDomain: null,
              disposition: "rejected_missing_url",
              rawPayload: entry.raw,
              fetchedAt: now,
            })
            .onConflictDoNothing();
        }
        for (const { article, assessment } of rejected) {
          await transaction
            .insert(providerArticleProvenance)
            .values({
              providerKey,
              providerArticleId: article.providerArticleId,
              collectionRunId: providerRun.id,
              contentItemId: null,
              articleUrl: article.url,
              publisherName: article.publisherName,
              publisherDomain: article.publisherDomain,
              disposition: "rejected_not_philippine",
              relevanceClassification: assessment.classification,
              rawPayload: article.raw,
              fetchedAt: now,
            })
            .onConflictDoNothing();
        }
        return result;
      });
    } else {
      await db.transaction(async (transaction) => {
        for (const entry of providerRejected) {
          await transaction
            .insert(providerArticleProvenance)
            .values({
              providerKey,
              providerArticleId: entry.providerArticleId,
              collectionRunId: providerRun.id,
              contentItemId: null,
              articleUrl: `provider:${providerKey}:${entry.providerArticleId}`,
              publisherName: "Unknown",
              publisherDomain: null,
              disposition: "rejected_missing_url",
              rawPayload: entry.raw,
              fetchedAt: now,
            })
            .onConflictDoNothing();
        }
        for (const { article, assessment } of rejected) {
          await transaction
            .insert(providerArticleProvenance)
            .values({
              providerKey,
              providerArticleId: article.providerArticleId,
              collectionRunId: providerRun.id,
              articleUrl: article.url,
              publisherName: article.publisherName,
              publisherDomain: article.publisherDomain,
              disposition: "rejected_not_philippine",
              relevanceClassification: assessment.classification,
              rawPayload: article.raw,
              fetchedAt: now,
            })
            .onConflictDoNothing();
        }
      });
    }

    const status: CollectionStatus =
      providerArticles.length === 0 || rejected.length > 0
        ? "partial"
        : "succeeded";
    await db
      .update(providerCollectionRuns)
      .set({
        completedAt: new Date(),
        status,
        httpStatus: response.status,
        articlesDiscovered: providerArticles.length,
        articlesAccepted: accepted.length,
        articlesRejected: rejected.length + providerRejected.length,
        duplicatesFound: persistence.duplicates,
        relevanceCounts,
      })
      .where(eq(providerCollectionRuns.id, providerRun.id));
    await db
      .update(ingestionRuns)
      .set({
        status: status === "succeeded" ? "succeeded" : "partial",
        completedAt: new Date(),
        httpStatus: response.status,
        itemsSeen: page.articles.length,
        itemsCreated: persistence.created,
        itemsUpdated: persistence.updated,
        itemsRejected: rejected.length,
        duplicatesFound: persistence.duplicates,
      })
      .where(eq(ingestionRuns.id, ingestionRun.id));
    const updatedCircuit = nextCircuit(current, "success", now);
    await db
      .update(providerCollectionState)
      .set({
        pageCursor: page.nextPage,
        lastWindowStart: windowStart,
        lastWindowEnd: windowEnd,
        lastSuccessfulAt: now,
        consecutiveFailures: updatedCircuit.consecutiveFailures,
        circuitState: updatedCircuit.circuitState,
        cooldownUntil: updatedCircuit.cooldownUntil,
        updatedAt: now,
      })
      .where(eq(providerCollectionState.providerKey, providerKey));

    return {
      providerKey,
      status,
      runId: providerRun.id,
      ingestedArticles: persistence.created,
      discovered: providerArticles.length,
      accepted: accepted.length,
      rejected: rejected.length + providerRejected.length,
      duplicates: persistence.duplicates,
      relevanceCounts,
      quota: page.quota,
      nextPage: page.nextPage,
    };
  } catch (error) {
    const failure = error as Error & { code?: string; httpStatus?: number };
    const message = failure.message.slice(0, 2000);
    const action = classifyProviderFailure({
      httpStatus: failure.httpStatus,
      errorCode: failure.code,
    });
    // Configuration and authentication errors require an operator fix; they
    // must not open the circuit as if the provider were unavailable.
    const updatedCircuit =
      action === "rotate" ? nextCircuit(current, "failure", now) : current;
    await db.transaction(async (transaction) => {
      await transaction
        .update(providerCollectionRuns)
        .set({
          completedAt: new Date(),
          status: "failed",
          httpStatus: failure.httpStatus ?? null,
          errorCode: failure.code ?? "PROVIDER_COLLECTION_FAILED",
          errorMessage: message,
        })
        .where(eq(providerCollectionRuns.id, providerRun.id));
      await transaction
        .update(ingestionRuns)
        .set({
          status: "failed",
          completedAt: new Date(),
          httpStatus: failure.httpStatus ?? null,
          errorCode: failure.code ?? "PROVIDER_COLLECTION_FAILED",
          errorMessage: message,
        })
        .where(eq(ingestionRuns.id, ingestionRun.id));
      await transaction
        .update(providerCollectionState)
        .set({
          consecutiveFailures: updatedCircuit.consecutiveFailures,
          circuitState: updatedCircuit.circuitState,
          circuitOpenedAt:
            updatedCircuit.circuitState === "open"
              ? (state.circuitOpenedAt ?? now)
              : null,
          cooldownUntil: updatedCircuit.cooldownUntil,
          updatedAt: now,
        })
        .where(eq(providerCollectionState.providerKey, providerKey));
    });
    return {
      providerKey,
      status: "failed",
      runId: providerRun.id,
      ingestedArticles: 0,
      discovered: 0,
      accepted: 0,
      rejected: 0,
      duplicates: 0,
      relevanceCounts: emptyRelevance(),
      quota: null,
      nextPage: state.pageCursor,
      errorCode: failure.code ?? "PROVIDER_COLLECTION_FAILED",
      errorMessage: `${message} (${action})`,
    };
  }
}
