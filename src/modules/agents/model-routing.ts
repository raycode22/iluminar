import { and, desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { agentUsageRecords, providerCredentials } from "@/server/db/schema";
import {
  getModelProviderAdapter,
  missingTaskCapabilities,
  ModelConfigurationError,
  taskCategories,
  type ModelAssignment,
  type ModelCapabilities,
  type ModelTaskCategory,
  type ModelProviderAdapterStatus,
} from "@/modules/agents/model";
import { GemmaModelProvider } from "@/modules/agents/gemini-gemma";
import type { ModelProvider } from "@/modules/agents/model";
import { getConfigurationValue } from "@/modules/configuration/settings";
import {
  decryptProviderCredentialSecret,
  SecretUnavailableError,
} from "@/modules/configuration/secrets";

export const googleAiStudioProviderKey = "google_ai_studio";

export class ModelCredentialUnavailableError extends Error {
  constructor(
    readonly providerKey: string,
    readonly reason:
      "no_credential" | "encryption_unavailable" | "decryption_failed",
    message: string,
  ) {
    super(message);
    this.name = "ModelCredentialUnavailableError";
  }
}

export type ResolvedModelCredential = {
  providerKey: string;
  apiKey: string;
  source: "encrypted_credential" | "environment";
  credentialId: string | null;
};

/**
 * Explicit credential precedence for the Gemma adapter: the newest active
 * encrypted provider credential, then GEMINI_API_KEY, then a typed error.
 * The key is for server-side adapter construction only and must never be
 * returned through an API, logged, or stored in a summary.
 */
export async function resolveGoogleAiStudioCredential(): Promise<ResolvedModelCredential> {
  const [credential] = await db
    .select({ id: providerCredentials.id })
    .from(providerCredentials)
    .where(
      and(
        eq(providerCredentials.providerKey, googleAiStudioProviderKey),
        eq(providerCredentials.status, "active"),
      ),
    )
    .orderBy(desc(providerCredentials.createdAt), desc(providerCredentials.id))
    .limit(1);
  if (credential) {
    try {
      const decrypted = await decryptProviderCredentialSecret(credential.id);
      return {
        providerKey: googleAiStudioProviderKey,
        apiKey: decrypted.secret,
        source: "encrypted_credential",
        credentialId: credential.id,
      };
    } catch (error) {
      if (error instanceof SecretUnavailableError) {
        const keyProblem = /CONFIG_ENCRYPTION_KEY/.test(error.message);
        throw new ModelCredentialUnavailableError(
          googleAiStudioProviderKey,
          keyProblem ? "encryption_unavailable" : "decryption_failed",
          error.message,
        );
      }
      throw error;
    }
  }
  const environmentKey = process.env.GEMINI_API_KEY?.trim();
  if (environmentKey) {
    return {
      providerKey: googleAiStudioProviderKey,
      apiKey: environmentKey,
      source: "environment",
      credentialId: null,
    };
  }
  throw new ModelCredentialUnavailableError(
    googleAiStudioProviderKey,
    "no_credential",
    "No active encrypted credential and no GEMINI_API_KEY is configured",
  );
}

/**
 * Resolves the configured assignment for a task category. An unsupported
 * assignment is an error: this function never falls back to another provider
 * or model.
 */
export async function resolveModelAssignment(
  taskCategory: ModelTaskCategory,
): Promise<ModelAssignment> {
  if (!(taskCategories as readonly string[]).includes(taskCategory)) {
    throw new ModelConfigurationError(
      `Unknown task category: ${taskCategory}`,
      "unknown_task_category",
    );
  }
  const routing = await getConfigurationValue("ai.routing");
  const assigned = routing.tasks[taskCategory];
  const providerKey = assigned?.provider ?? routing.defaultProvider;
  const modelIdentifier = assigned?.model ?? routing.defaultModel;
  const adapter = getModelProviderAdapter(providerKey);
  if (!adapter) {
    throw new ModelConfigurationError(
      `Unknown model provider: ${providerKey}`,
      "unknown_provider",
    );
  }
  if (!adapter.implemented || !adapter.capabilities) {
    throw new ModelConfigurationError(
      adapter.reason ?? `Model provider ${providerKey} is not implemented`,
      "provider_not_implemented",
    );
  }
  if (!adapter.available) {
    throw new ModelConfigurationError(
      adapter.reason ?? `Model provider ${providerKey} is not available`,
      "provider_unavailable",
    );
  }
  const missing = missingTaskCapabilities(adapter.capabilities, taskCategory);
  if (missing.length > 0) {
    throw new ModelConfigurationError(
      `Model provider ${providerKey} does not support required capabilities for ${taskCategory}: ${missing.join(", ")}`,
      "unsupported_capability",
    );
  }
  return {
    taskCategory,
    providerKey,
    modelIdentifier,
    capabilities: adapter.capabilities,
  };
}

export type ModelConnectivityStatus =
  "ok" | "unavailable" | "not_configured" | "unsupported_provider";

export type ModelConnectivityResult = {
  providerKey: string;
  modelIdentifier: string | null;
  status: ModelConnectivityStatus;
  latencyMs: number | null;
  detail: string;
  usageRecorded: boolean;
};

export type ModelProviderFactory = (input: {
  providerKey: string;
  modelIdentifier: string;
  apiKey: string;
}) => ModelProvider;

const defaultProviderFactory: ModelProviderFactory = (input) =>
  new GemmaModelProvider({
    apiKey: input.apiKey,
    modelIdentifier: input.modelIdentifier,
  });

function normalizeConnectivityError(error: unknown): {
  status: Exclude<ModelConnectivityStatus, "ok">;
  detail: string;
} {
  if (error instanceof ModelCredentialUnavailableError) {
    return {
      status: "not_configured",
      detail: error.message,
    };
  }
  const category =
    error && typeof error === "object" && "category" in error
      ? String((error as { category?: unknown }).category)
      : "unknown";
  if (category === "authentication" || category === "configuration") {
    return {
      status: "not_configured",
      detail: `Provider rejected the connectivity request as a credential or configuration problem (${category}).`,
    };
  }
  return {
    status: "unavailable",
    detail: `Provider connectivity check failed (${category}).`,
  };
}

/**
 * Bounded connectivity probe: one minimal request to the requested provider
 * only, with a tight timeout. Usage is recorded only when a request was
 * actually attempted. The provider is never substituted.
 */
export async function testModelConnectivity(input: {
  providerKey: string;
  model: string;
  providerFactory?: ModelProviderFactory;
  timeoutSeconds?: number;
  now?: Date;
}): Promise<ModelConnectivityResult> {
  const adapter: ModelProviderAdapterStatus | undefined =
    getModelProviderAdapter(input.providerKey);
  if (!adapter || !adapter.implemented || !adapter.capabilities) {
    return {
      providerKey: input.providerKey,
      modelIdentifier: null,
      status: "unsupported_provider",
      latencyMs: null,
      detail:
        adapter?.reason ??
        `Model provider ${input.providerKey} is not implemented`,
      usageRecorded: false,
    };
  }
  let credential: ResolvedModelCredential;
  try {
    credential = await resolveGoogleAiStudioCredential();
  } catch (error) {
    const normalized = normalizeConnectivityError(error);
    return {
      providerKey: input.providerKey,
      modelIdentifier: null,
      status: normalized.status,
      latencyMs: null,
      detail: normalized.detail,
      usageRecorded: false,
    };
  }
  const modelIdentifier = input.model.trim();
  if (!modelIdentifier) {
    return {
      providerKey: input.providerKey,
      modelIdentifier: null,
      status: "not_configured",
      latencyMs: null,
      detail: "A model identifier is required for a connectivity check.",
      usageRecorded: false,
    };
  }
  const provider = (input.providerFactory ?? defaultProviderFactory)({
    providerKey: input.providerKey,
    modelIdentifier,
    apiKey: credential.apiKey,
  });
  const timeoutMs = Math.min(input.timeoutSeconds ?? 10, 30) * 1000;
  const startedAt = Date.now();
  try {
    const result = await provider.generate({
      systemInstruction:
        "You are a connectivity check. Reply with a single short acknowledgement.",
      prompt: "Connectivity check. Reply with OK.",
      maxOutputTokens: Math.min(8, adapter.capabilities.maxOutputTokens),
      temperature: 0,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - startedAt;
    await db.insert(agentUsageRecords).values({
      provider: result.provider,
      modelIdentifier: result.modelIdentifier,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      totalTokens: result.usage.totalTokens,
      cachedTokens: result.usage.cachedTokens,
      requestCount: 1,
      durationMs: latencyMs,
      estimatedCostMicros: 0,
    });
    return {
      providerKey: input.providerKey,
      modelIdentifier: result.modelIdentifier,
      status: "ok",
      latencyMs,
      detail: "The provider returned a bounded response.",
      usageRecorded: true,
    };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    await db.insert(agentUsageRecords).values({
      provider: input.providerKey,
      modelIdentifier,
      requestCount: 1,
      durationMs: latencyMs,
      estimatedCostMicros: 0,
    });
    const normalized = normalizeConnectivityError(error);
    return {
      providerKey: input.providerKey,
      modelIdentifier,
      status: normalized.status,
      latencyMs,
      detail: normalized.detail,
      usageRecorded: true,
    };
  }
}

export type { ModelCapabilities };
