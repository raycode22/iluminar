import { z } from "zod";
import { desc } from "drizzle-orm";
import { db } from "@/server/db";
import {
  ingestionProviders,
  providerCollectionState,
  providerQuotaSnapshots,
} from "@/server/db/schema";
import {
  SecretUnavailableError,
  listProviderCredentials,
  storeProviderCredential,
  type ProviderCredentialSummary,
} from "@/modules/configuration/secrets";
import {
  providerAdapters,
  providerIsCredentialConfigured,
} from "@/modules/providers/registry";
import { providerKeys } from "@/modules/providers/types";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";
import { recordCredentialAuditEvent } from "@/modules/auth/credential-audit";

const createProviderSchema = z
  .object({
    providerKey: z.enum(providerKeys),
    label: z.string().trim().min(1).max(200),
    apiKey: z.string().trim().min(8).max(4000),
  })
  .strict();

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    // Core's getNewsProviderConfigurationSummary is not available in this
    // workspace; this composes the operational tables directly. The
    // ingestion_providers row remains the single configuration source.
    const [credentials, configurations, states, quotas] = await Promise.all([
      listProviderCredentials(),
      db.select().from(ingestionProviders),
      db.select().from(providerCollectionState),
      db
        .select()
        .from(providerQuotaSnapshots)
        .orderBy(desc(providerQuotaSnapshots.capturedAt))
        .limit(100),
    ]);

    const configurationByKey = new Map(
      configurations.map((configuration) => [
        configuration.providerKey,
        configuration,
      ]),
    );
    const stateByKey = new Map(
      states.map((state) => [state.providerKey, state]),
    );
    const latestQuota = new Map<string, (typeof quotas)[number]>();
    for (const quota of quotas) {
      if (!latestQuota.has(quota.providerKey)) {
        latestQuota.set(quota.providerKey, quota);
      }
    }

    return Response.json({
      data: {
        // Masked summaries only: no ciphertext, nonce, auth tag, or plaintext.
        credentials: credentials
          .filter((credential) => credential.providerType === "news_api")
          .map((credential) => ({
            id: credential.id,
            providerKey: credential.providerKey,
            label: credential.label,
            maskedHint: credential.maskedHint,
            status: credential.status,
            keyVersion: credential.keyVersion,
            createdAt: credential.createdAt,
            rotatedAt: credential.rotatedAt,
            disabledAt: credential.disabledAt,
          })),
        providers: providerKeys.map((providerKey) => {
          const adapter = providerAdapters[providerKey];
          const configuration = configurationByKey.get(providerKey);
          const state = stateByKey.get(providerKey);
          const quota = latestQuota.get(providerKey);
          return {
            providerKey,
            displayName: adapter.displayName,
            docsUrl: adapter.docsUrl,
            productionEligible: adapter.productionEligible,
            credentialConfigured: providerIsCredentialConfigured(providerKey),
            configuration: configuration
              ? {
                  enabled: configuration.enabled,
                  eligibility: configuration.eligibility,
                  lastConfiguredAt: configuration.lastConfiguredAt,
                }
              : null,
            collection: {
              circuitState: state?.circuitState ?? "closed",
              consecutiveFailures: state?.consecutiveFailures ?? 0,
              cooldownUntil: state?.cooldownUntil ?? null,
              lastSuccessfulAt: state?.lastSuccessfulAt ?? null,
            },
            quota: quota
              ? {
                  capturedAt: quota.capturedAt,
                  remaining: quota.remaining,
                  quotaLimit: quota.quotaLimit,
                  rateLimited: quota.rateLimited,
                  resetAt: quota.resetAt,
                }
              : null,
          };
        }),
        summarySource: "local_operational_tables",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const body = createProviderSchema.parse(await request.json());

    let summary: ProviderCredentialSummary;
    try {
      summary = await storeProviderCredential({
        providerType: "news_api",
        providerKey: body.providerKey,
        label: body.label,
        secret: body.apiKey,
        createdByUserId: authorization.user.id,
      });
    } catch (error) {
      if (error instanceof SecretUnavailableError) {
        return apiError(
          503,
          "SECRET_STORAGE_UNAVAILABLE",
          "Credential storage is not configured on this server",
        );
      }
      throw error;
    }

    await recordCredentialAuditEvent(request, {
      actorUserId: authorization.user.id,
      action: "secrets.created",
      providerKey: summary.providerKey,
      label: summary.label,
      maskedHint: summary.maskedHint,
      targetId: summary.id,
      metadata: { providerType: "news_api" },
    });

    return Response.json(
      {
        data: {
          id: summary.id,
          providerKey: summary.providerKey,
          label: summary.label,
          maskedHint: summary.maskedHint,
          status: summary.status,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
