import { count, desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItems,
  ingestionProviders,
  ingestionRuns,
  providerCollectionRuns,
  providerCollectionState,
  providerQuotaSnapshots,
  sourceEndpoints,
} from "@/server/db/schema";
import { handleApiError, requirePermission } from "@/server/api";
import {
  providerAdapters,
  providerCredentialVariable,
  providerIsCredentialConfigured,
} from "@/modules/providers/registry";
import { providerKeys } from "@/modules/providers/types";

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "content.read");
  if (!authorization.ok) return authorization.response;
  try {
    const [
      configurations,
      quotas,
      states,
      runs,
      feedRuns,
      feedCount,
      articleCount,
    ] = await Promise.all([
      db.select().from(ingestionProviders),
      db
        .select()
        .from(providerQuotaSnapshots)
        .orderBy(desc(providerQuotaSnapshots.capturedAt))
        .limit(100),
      db.select().from(providerCollectionState),
      db
        .select()
        .from(providerCollectionRuns)
        .orderBy(desc(providerCollectionRuns.startedAt))
        .limit(40),
      db
        .select({
          id: ingestionRuns.id,
          endpointId: ingestionRuns.endpointId,
          status: ingestionRuns.status,
          startedAt: ingestionRuns.startedAt,
          itemsSeen: ingestionRuns.itemsSeen,
          itemsCreated: ingestionRuns.itemsCreated,
          duplicatesFound: ingestionRuns.duplicatesFound,
          errorCode: ingestionRuns.errorCode,
        })
        .from(ingestionRuns)
        .innerJoin(
          sourceEndpoints,
          eq(ingestionRuns.endpointId, sourceEndpoints.id),
        )
        .where(eq(sourceEndpoints.endpointType, "rss_atom"))
        .orderBy(desc(ingestionRuns.startedAt))
        .limit(20),
      db
        .select({ value: count() })
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.endpointType, "rss_atom")),
      db.select({ value: count() }).from(contentItems),
    ]);

    const latestQuota = new Map<string, (typeof quotas)[number]>();
    for (const quota of quotas) {
      if (!latestQuota.has(quota.providerKey))
        latestQuota.set(quota.providerKey, quota);
    }
    const stateByKey = new Map(
      states.map((state) => [state.providerKey, state]),
    );
    const configByKey = new Map(
      configurations.map((configuration) => [
        configuration.providerKey,
        configuration,
      ]),
    );

    return Response.json({
      data: {
        providers: providerKeys.map((providerKey) => {
          const adapter = providerAdapters[providerKey];
          const configuration = configByKey.get(providerKey);
          const quota = latestQuota.get(providerKey);
          const state = stateByKey.get(providerKey);
          const providerRuns = runs.filter(
            (run) => run.providerKey === providerKey,
          );
          return {
            providerKey,
            displayName: adapter.displayName,
            docsUrl: adapter.docsUrl,
            freeTierNotes: adapter.freeTierNotes,
            credentialConfigured: providerIsCredentialConfigured(providerKey),
            credentialVariable: providerCredentialVariable(providerKey),
            enabled: configuration?.enabled ?? false,
            eligibility:
              providerKey === "newsapi_org"
                ? "development_only"
                : (configuration?.eligibility ?? "development_only"),
            quota: quota
              ? {
                  capturedAt: quota.capturedAt,
                  dailyUsed: quota.dailyUsed,
                  monthlyUsed: quota.monthlyUsed,
                  creditsUsed: quota.creditsUsed,
                  remaining: quota.remaining,
                  limit: quota.quotaLimit,
                  resetAt: quota.resetAt,
                  rateLimited: quota.rateLimited,
                }
              : null,
            circuit: {
              state: state?.circuitState ?? "closed",
              consecutiveFailures: state?.consecutiveFailures ?? 0,
              cooldownUntil: state?.cooldownUntil ?? null,
            },
            lastSuccessfulAt: state?.lastSuccessfulAt ?? null,
            lastRun: providerRuns[0] ?? null,
            recentRunCount: providerRuns.length,
            recentRuns: providerRuns.slice(0, 5),
          };
        }),
        rss: {
          registeredFeedEndpoints: Number(feedCount[0]?.value ?? 0),
          persistedArticles: Number(articleCount[0]?.value ?? 0),
          recentRuns: feedRuns,
        },
        disclosure: {
          note: "Provider API keys are read only from the environment and are never returned. Development-only providers are not production eligible. Relevance classifications are rule-based and versioned.",
        },
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
