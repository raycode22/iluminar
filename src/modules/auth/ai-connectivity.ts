/**
 * Connectivity probing for stored AI provider credentials.
 *
 * The Core `testModelConnectivity` / `checkSubqConnectivity` implementations
 * are not available in every workspace. Testers are injected so a route never
 * fakes success: without a tester the result is `unavailable`, never
 * `available`. Provider API keys are never returned or logged.
 */
import {
  findAiProvider,
  subqDecisionModel,
  subqProviderKey,
} from "@/modules/auth/ai-provider-registry";
import {
  loadSubqCoreIntegration,
  type SubqConnectivityChecker,
} from "@/modules/auth/subq-core";

export type { SubqConnectivityChecker } from "@/modules/auth/subq-core";

export type ConnectivityStatus = "available" | "unavailable" | "not_configured";

export type ConnectivityResult = {
  status: ConnectivityStatus;
  latencyMs: number | null;
  message: string | null;
};

export type ConnectivityTester = (input: {
  providerKey: string;
  modelIdentifier: string;
  apiKey: string;
  signal: AbortSignal;
}) => Promise<{ ok: boolean; latencyMs?: number; message?: string }>;

/**
 * Core integration point for text providers. Replace with a wrapper around
 * `testModelConnectivity` when it lands; keep it null until then.
 */
export const coreConnectivityTester: ConnectivityTester | null = null;

export const CONNECTIVITY_TIMEOUT_MS = 10_000;

/**
 * The model a connectivity probe should target. SubQ is a decision provider,
 * so a text default model would be meaningless; use the framing assignment
 * when it is SubQ, otherwise the documented SubQ Snap decision model.
 */
export function connectivityModelIdentifier(
  providerKey: string,
  routing: {
    defaultModel: string;
    tasks: Record<string, { provider: string; model: string }>;
  },
): string {
  if (providerKey === subqProviderKey) {
    const framing = routing.tasks.article_framing;
    if (framing?.provider === subqProviderKey && framing.model) {
      return framing.model;
    }
    return subqDecisionModel;
  }
  return routing.defaultModel;
}

/** Removes the credential from any provider-supplied message. */
function sanitizeMessage(
  message: string | undefined,
  apiKey: string,
): string | null {
  if (!message) return null;
  const sanitized = apiKey ? message.split(apiKey).join("[redacted]") : message;
  return sanitized.slice(0, 300);
}

async function runBoundedProbe(
  probe: (signal: AbortSignal) => Promise<{
    ok: boolean;
    latencyMs?: number;
    message?: string;
  }>,
  apiKey: string,
  timeoutMs: number,
): Promise<ConnectivityResult> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("Provider connectivity test timed out"));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([probe(controller.signal), timeout]);
    if (!result.ok) {
      return {
        status: "unavailable",
        latencyMs: result.latencyMs ?? null,
        message:
          sanitizeMessage(result.message, apiKey) ??
          "The provider did not accept the request",
      };
    }
    return {
      status: "available",
      latencyMs: result.latencyMs ?? null,
      message: null,
    };
  } catch (error) {
    return {
      status: "unavailable",
      latencyMs: null,
      message:
        error instanceof Error
          ? sanitizeMessage(error.message, apiKey)
          : "Provider connectivity test failed",
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function testProviderConnectivity(
  input: {
    providerKey: string;
    modelIdentifier: string;
    apiKey: string;
  },
  options: {
    tester?: ConnectivityTester | null;
    subqChecker?: SubqConnectivityChecker | null;
    loadSubqCore?: typeof loadSubqCoreIntegration;
    timeoutMs?: number;
  } = {},
): Promise<ConnectivityResult> {
  if (!input.apiKey.trim()) {
    return {
      status: "not_configured",
      latencyMs: null,
      message: "No provider credential is configured",
    };
  }

  const provider = findAiProvider(input.providerKey);
  if (!provider || !provider.adapterImplemented) {
    return {
      status: "unavailable",
      latencyMs: null,
      message: `${provider?.displayName ?? input.providerKey} is not implemented in this workspace`,
    };
  }

  const timeoutMs = options.timeoutMs ?? CONNECTIVITY_TIMEOUT_MS;

  if (input.providerKey === "subq") {
    const checker =
      options.subqChecker === undefined
        ? ((options.loadSubqCore ?? loadSubqCoreIntegration)()
            ?.checkConnectivity ?? null)
        : options.subqChecker;
    if (!checker) {
      return {
        status: "unavailable",
        latencyMs: null,
        message:
          "SubQ connectivity testing is unavailable: Core's checkSubqConnectivity is not installed in this workspace",
      };
    }
    return runBoundedProbe(
      (signal) =>
        checker({
          apiKey: input.apiKey,
          modelIdentifier: input.modelIdentifier,
          signal,
        }),
      input.apiKey,
      timeoutMs,
    );
  }

  const tester =
    options.tester === undefined ? coreConnectivityTester : options.tester;
  if (!tester) {
    return {
      status: "unavailable",
      latencyMs: null,
      message: "Provider connectivity testing is not implemented yet",
    };
  }

  return runBoundedProbe(
    (signal) =>
      tester({
        providerKey: input.providerKey,
        modelIdentifier: input.modelIdentifier,
        apiKey: input.apiKey,
        signal,
      }),
    input.apiKey,
    timeoutMs,
  );
}
