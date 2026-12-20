import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  ingestionProviders,
  providerCollectionState,
  providerCredentials,
  providerQuotaSnapshots,
} from "@/server/db/schema";
import { getConfigurationValue } from "@/modules/configuration/settings";
import {
  decryptProviderCredentialSecret,
  maskProviderSecret,
  SecretUnavailableError,
} from "@/modules/configuration/secrets";
import {
  providerAdapters,
  providerCredentialVariable,
} from "@/modules/providers/registry";
import { providerKeys, type ProviderKey } from "@/modules/providers/types";

export const newsProviderPrecedence =
  "Operational truth is the ingestion_providers row (enabled and eligibility). The news.providers configuration entry supplies validated defaults only for providers without a row; any disagreement is reported in the summary and never overrides the row.";

export type NewsProviderEligibility =
  "development_only" | "production_eligible";

export type NewsProviderCredentialOrigin =
  "encrypted_credential" | "environment" | "missing";

export type NewsProviderCredentialResolution = {
  providerKey: ProviderKey;
  available: boolean;
  origin: NewsProviderCredentialOrigin;
  maskedHint?: string;
  credentialId?: string;
};

export class NewsProviderConfigurationError extends Error {
  constructor(
    message: string,
    readonly code: "unknown_provider" | "production_eligibility_unsupported",
  ) {
    super(message);
    this.name = "NewsProviderConfigurationError";
  }
}

function environmentCredential(providerKey: ProviderKey): string | undefined {
  const value = process.env[providerCredentialVariable(providerKey)]?.trim();
  return value ? value : undefined;
}

async function newestActiveCredential(providerKey: ProviderKey) {
  const [credential] = await db
    .select({
      id: providerCredentials.id,
      maskedHint: providerCredentials.maskedHint,
    })
    .from(providerCredentials)
    .where(
      and(
        eq(providerCredentials.providerType, "news_api"),
        eq(providerCredentials.providerKey, providerKey),
        eq(providerCredentials.status, "active"),
      ),
    )
    .orderBy(desc(providerCredentials.createdAt), desc(providerCredentials.id))
    .limit(1);
  return credential ?? null;
}

/** Never returns the key: only availability, origin, and a masked hint. */
export async function resolveNewsProviderCredential(
  providerKey: ProviderKey,
): Promise<NewsProviderCredentialResolution> {
  const credential = await newestActiveCredential(providerKey);
  if (credential) {
    return {
      providerKey,
      available: true,
      origin: "encrypted_credential",
      maskedHint: credential.maskedHint,
      credentialId: credential.id,
    };
  }
  const environment = environmentCredential(providerKey);
  if (environment) {
    return {
      providerKey,
      available: true,
      origin: "environment",
      maskedHint: maskProviderSecret(environment),
    };
  }
  return { providerKey, available: false, origin: "missing" };
}

/**
 * Server-only secret getter for collection. The value must never be returned
 * through an API, logged, or stored in a summary.
 */
export async function getNewsProviderCredentialSecret(
  providerKey: ProviderKey,
): Promise<string | null> {
  const credential = await newestActiveCredential(providerKey);
  if (credential) {
    return (await decryptProviderCredentialSecret(credential.id)).secret;
  }
  return environmentCredential(providerKey) ?? null;
}

export type NewsProviderCredentialCheck = {
  providerKey: ProviderKey;
  checkScope: "presence_and_format_only";
  liveRequest: false;
  origin: NewsProviderCredentialOrigin;
  available: boolean;
  readable: boolean;
  formatValid: boolean;
  maskedHint?: string;
  notes: string[];
};

/**
 * Presence and format check only. This never contacts the provider and
 * consumes no quota; it is not a connectivity or validity test.
 */
export async function checkNewsProviderCredential(
  providerKey: ProviderKey,
): Promise<NewsProviderCredentialCheck> {
  const resolution = await resolveNewsProviderCredential(providerKey);
  const notes = [
    "This check does not contact the provider, validates no account, and consumes no quota.",
  ];
  let readable = false;
  let formatValid = false;
  if (!resolution.available) {
    notes.push("No encrypted or environment credential is configured.");
  } else {
    try {
      const secret = await getNewsProviderCredentialSecret(providerKey);
      readable = Boolean(secret);
      formatValid = Boolean(secret && /^\S{8,}$/.test(secret));
      if (!formatValid) {
        notes.push(
          "The credential is present but does not look like a usable key (empty, contains whitespace, or shorter than 8 characters).",
        );
      }
    } catch (error) {
      if (!(error instanceof SecretUnavailableError)) throw error;
      notes.push(
        `The credential could not be read: ${error.message}. No secret was returned.`,
      );
    }
    notes.push(
      resolution.origin === "encrypted_credential"
        ? "An encrypted credential is preferred over the environment variable."
        : "The environment variable is in use because no active encrypted credential is configured.",
    );
  }
  return {
    providerKey,
    checkScope: "presence_and_format_only",
    liveRequest: false,
    origin: resolution.origin,
    available: resolution.available,
    readable,
    formatValid,
    maskedHint: resolution.maskedHint,
    notes,
  };
}

export type NewsProviderConfigurationSummary = {
  providerKey: ProviderKey;
  displayName: string;
  docsUrl: string;
  enabled: boolean;
  eligibility: NewsProviderEligibility;
  eligibilitySource:
    "ingestion_providers" | "configuration_default" | "adapter_default";
  operationalRowPresent: boolean;
  configurationDefault: {
    enabled: boolean;
    eligibility: "development_only" | "production_allowed" | "blocked";
  } | null;
  configurationDefaultDiffers: boolean;
  circuitState: string;
  circuitOpenedAt: Date | null;
  cooldownUntil: Date | null;
  lastSuccessfulAt: Date | null;
  consecutiveFailures: number;
  latestQuota: {
    remaining: number | null;
    limit: number | null;
    resetAt: Date | null;
    capturedAt: Date;
    rateLimited: boolean;
  } | null;
  credential: NewsProviderCredentialResolution;
  productionEligibilityNotes: string[];
};

export type NewsProviderConfigurationOverview = {
  generatedAt: Date;
  precedence: string;
  providers: NewsProviderConfigurationSummary[];
};

function operationalEligibility(
  value: string | null | undefined,
): NewsProviderEligibility {
  return value === "production_eligible"
    ? "production_eligible"
    : "development_only";
}

/**
 * Per-provider operational summary. ingestion_providers is authoritative;
 * news.providers defaults are shown and any disagreement is flagged.
 */
export async function getNewsProviderConfigurationSummary(
  now = new Date(),
): Promise<NewsProviderConfigurationOverview> {
  const defaults = await getConfigurationValue("news.providers");
  const providerRows = await db.select().from(ingestionProviders);
  const providers: NewsProviderConfigurationSummary[] = [];
  for (const providerKey of providerKeys) {
    const adapter = providerAdapters[providerKey];
    const row = providerRows.find((entry) => entry.providerKey === providerKey);
    const [state] = await db
      .select()
      .from(providerCollectionState)
      .where(eq(providerCollectionState.providerKey, providerKey))
      .limit(1);
    const [quota] = await db
      .select()
      .from(providerQuotaSnapshots)
      .where(eq(providerQuotaSnapshots.providerKey, providerKey))
      .orderBy(desc(providerQuotaSnapshots.capturedAt))
      .limit(1);
    const configurationDefault = defaults.providers[providerKey] ?? null;
    const mappedDefaultEligibility =
      configurationDefault === null
        ? null
        : configurationDefault.eligibility === "production_allowed"
          ? "production_eligible"
          : "development_only";
    const eligibility = row
      ? operationalEligibility(row.eligibility)
      : configurationDefault
        ? (mappedDefaultEligibility as NewsProviderEligibility)
        : adapter.productionEligible
          ? "production_eligible"
          : "development_only";
    const enabled = row?.enabled ?? configurationDefault?.enabled ?? false;
    const configurationDefaultDiffers = Boolean(
      row &&
      configurationDefault &&
      (configurationDefault.enabled !== row.enabled ||
        (configurationDefault.eligibility !== "blocked" &&
          mappedDefaultEligibility !==
            operationalEligibility(row.eligibility))),
    );
    const productionEligibilityNotes: string[] = [
      adapter.productionEligible
        ? "The adapter declares production eligibility for an approved plan."
        : "The adapter does not declare production eligibility; production eligibility settings are refused.",
    ];
    if (configurationDefaultDiffers) {
      productionEligibilityNotes.push(
        "The news.providers configuration default disagrees with the operational ingestion_providers row; the operational row is authoritative.",
      );
    }
    if (!(await resolveNewsProviderCredential(providerKey)).available) {
      productionEligibilityNotes.push(
        "No credential is configured; collection will be skipped.",
      );
    }
    providers.push({
      providerKey,
      displayName: adapter.displayName,
      docsUrl: adapter.docsUrl,
      enabled,
      eligibility,
      eligibilitySource: row
        ? "ingestion_providers"
        : configurationDefault
          ? "configuration_default"
          : "adapter_default",
      operationalRowPresent: Boolean(row),
      configurationDefault,
      configurationDefaultDiffers,
      circuitState: state?.circuitState ?? "closed",
      circuitOpenedAt: state?.circuitOpenedAt ?? null,
      cooldownUntil: state?.cooldownUntil ?? null,
      lastSuccessfulAt: state?.lastSuccessfulAt ?? null,
      consecutiveFailures: state?.consecutiveFailures ?? 0,
      latestQuota: quota
        ? {
            remaining: quota.remaining,
            limit: quota.quotaLimit,
            resetAt: quota.resetAt,
            capturedAt: quota.capturedAt,
            rateLimited: quota.rateLimited,
          }
        : null,
      credential: await resolveNewsProviderCredential(providerKey),
      productionEligibilityNotes,
    });
  }
  return {
    generatedAt: now,
    precedence: newsProviderPrecedence,
    providers,
  };
}

export type NewsProviderSettingsInput = {
  providerKey: ProviderKey;
  enabled: boolean;
  eligibility: NewsProviderEligibility;
  actorUserId?: string | null;
};

export type NewsProviderSettingsResult = {
  providerKey: ProviderKey;
  enabled: boolean;
  eligibility: NewsProviderEligibility;
  lastConfiguredAt: Date;
};

/**
 * Writes the operational ingestion_providers row. Production eligibility is
 * refused when the adapter does not declare it, and every change is audited.
 */
export async function applyNewsProviderSettings(
  input: NewsProviderSettingsInput,
): Promise<NewsProviderSettingsResult> {
  const providerKey = z.enum(providerKeys).parse(input.providerKey);
  const enabled = z.boolean().parse(input.enabled);
  const eligibility = z
    .enum(["development_only", "production_eligible"])
    .parse(input.eligibility);
  const actorUserId = z
    .string()
    .uuid()
    .nullish()
    .parse(input.actorUserId ?? null);
  const adapter = providerAdapters[providerKey];
  if (eligibility === "production_eligible" && !adapter.productionEligible) {
    throw new NewsProviderConfigurationError(
      `Provider ${providerKey} does not declare production eligibility; the setting was refused.`,
      "production_eligibility_unsupported",
    );
  }
  const now = new Date();
  return db.transaction(async (transaction) => {
    const [row] = await transaction
      .insert(ingestionProviders)
      .values({
        providerKey,
        displayName: adapter.displayName,
        enabled,
        eligibility,
        docsUrl: adapter.docsUrl,
        lastConfiguredAt: now,
      })
      .onConflictDoUpdate({
        target: ingestionProviders.providerKey,
        set: {
          enabled,
          eligibility,
          lastConfiguredAt: now,
        },
      })
      .returning();
    if (!row) throw new Error("Provider settings could not be stored");
    await transaction.insert(auditEvents).values({
      actorUserId,
      action: "news_provider.settings_updated",
      targetType: "ingestion_provider",
      targetId: providerKey,
      metadata: {
        enabled,
        eligibility,
        adapterProductionEligible: adapter.productionEligible,
      },
    });
    return {
      providerKey,
      enabled: row.enabled,
      eligibility: operationalEligibility(row.eligibility),
      lastConfiguredAt: row.lastConfiguredAt,
    };
  });
}
