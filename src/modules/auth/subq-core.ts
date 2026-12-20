/**
 * Bridge from the administrator surface to Core's SubQ decision provider.
 * The provider API key is only passed to Core in memory; it is never logged,
 * returned, or embedded in a reason message.
 */
import { checkSubqConnectivity } from "@/modules/agents/subq-snap";
import {
  getModelProviderAdapter,
  missingTaskCapabilities,
  type ModelTaskCategory,
} from "@/modules/agents/model";

export type SubqAssignmentRequest = {
  taskCategory: string;
  providerKey: string;
  modelIdentifier: string;
};

export type SubqCapabilityVerdict =
  { valid: true } | { valid: false; reason: string };

export type SubqConnectivityChecker = (input: {
  apiKey: string;
  modelIdentifier: string;
  signal: AbortSignal;
}) => Promise<{ ok: boolean; latencyMs?: number; message?: string }>;

export type SubqCoreIntegration = {
  /** Core's capability registry verdict for one routing assignment. */
  evaluateAssignment(request: SubqAssignmentRequest): SubqCapabilityVerdict;
  /** Core's bounded connectivity probe (`checkSubqConnectivity`). */
  checkConnectivity: SubqConnectivityChecker;
};

export function evaluateSubqAssignment(
  request: SubqAssignmentRequest,
): SubqCapabilityVerdict {
  const adapter = getModelProviderAdapter(request.providerKey);
  if (!adapter) {
    return { valid: false, reason: `Unknown provider ${request.providerKey}.` };
  }
  if (!adapter.implemented || !adapter.capabilities) {
    return {
      valid: false,
      reason: adapter.reason ?? `${request.providerKey} is not implemented.`,
    };
  }
  if (!adapter.available) {
    return {
      valid: false,
      reason: adapter.reason ?? `${request.providerKey} is not available.`,
    };
  }
  const missing = missingTaskCapabilities(
    adapter.capabilities,
    request.taskCategory as ModelTaskCategory,
  );
  return missing.length === 0
    ? { valid: true }
    : {
        valid: false,
        reason: `Provider does not support this task (missing ${missing.join(", ")}).`,
      };
}

/**
 * Resolves Core at runtime. Dependencies are injectable so tests can exercise
 * connectivity mapping without network access.
 */
export function loadSubqCoreIntegration(
  dependencies: { checkConnectivity?: typeof checkSubqConnectivity } = {},
): SubqCoreIntegration | null {
  const check = dependencies.checkConnectivity ?? checkSubqConnectivity;
  return {
    evaluateAssignment: evaluateSubqAssignment,
    checkConnectivity: async ({ apiKey, modelIdentifier }) => {
      const result = await check({ apiKey, model: modelIdentifier });
      return {
        ok: result.status === "ok",
        latencyMs: result.latencyMs ?? undefined,
        message: result.detail,
      };
    },
  };
}
