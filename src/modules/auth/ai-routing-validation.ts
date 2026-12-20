/**
 * Routing validation for the administrator AI surface.
 *
 * A provider assignment is accepted only when the provider is implemented and
 * SubQ assignments are confirmed by Core's capability registry. There is no
 * silent fallback: an unverifiable assignment is a 400 with a reason.
 */
import { taskCategories } from "@/modules/agents/model";
import {
  findAiProvider,
  subqProviderKey,
} from "@/modules/auth/ai-provider-registry";
import {
  loadSubqCoreIntegration,
  type SubqCoreIntegration,
} from "@/modules/auth/subq-core";

export type AiRoutingValidationError = {
  code: string;
  message: string;
};

export type AiRoutingState = {
  defaultProvider: string;
  defaultModel: string;
  tasks: Record<string, { provider: string; model: string }>;
};

export type AiRoutingUpdate = {
  defaultProvider?: string;
  defaultModel?: string;
  tasks?: Record<string, { provider: string; model: string }>;
};

export type AiRoutingCandidate = {
  taskCategory: string;
  provider: string;
  model: string;
};

/** Effective assignments for the next routing state, one per known task. */
export function collectAiRoutingCandidates(input: {
  current: AiRoutingState;
  next: AiRoutingUpdate;
}): AiRoutingCandidate[] {
  const defaultProvider =
    input.next.defaultProvider ?? input.current.defaultProvider;
  const defaultModel = input.next.defaultModel ?? input.current.defaultModel;
  const tasks = input.next.tasks
    ? { ...input.current.tasks, ...input.next.tasks }
    : input.current.tasks;

  const candidates: AiRoutingCandidate[] = [];
  for (const taskCategory of taskCategories) {
    const assignment = tasks[taskCategory] ?? {
      provider: defaultProvider,
      model: defaultModel,
    };
    candidates.push({ taskCategory, ...assignment });
  }
  for (const [taskCategory, assignment] of Object.entries(tasks)) {
    if ((taskCategories as readonly string[]).includes(taskCategory)) continue;
    candidates.push({ taskCategory, ...assignment });
  }
  return candidates;
}

export function validateAiRoutingAssignments(
  input: { current: AiRoutingState; next: AiRoutingUpdate },
  options: {
    loadSubqCore?: () => SubqCoreIntegration | null;
  } = {},
): AiRoutingValidationError | null {
  const loadSubqCore = options.loadSubqCore ?? loadSubqCoreIntegration;
  let subqCoreLoaded = false;
  let subqCore: SubqCoreIntegration | null = null;

  for (const candidate of collectAiRoutingCandidates(input)) {
    const provider = findAiProvider(candidate.provider);
    if (!provider) {
      return {
        code: "UNKNOWN_PROVIDER",
        message: `Provider ${candidate.provider} is not registered for AI routing.`,
      };
    }
    if (!provider.adapterImplemented) {
      return {
        code: "PROVIDER_NOT_IMPLEMENTED",
        message: `${provider.displayName} is not implemented and cannot be assigned to ${candidate.taskCategory}.`,
      };
    }
    if (candidate.provider !== subqProviderKey) continue;

    if (
      !(taskCategories as readonly string[]).includes(candidate.taskCategory)
    ) {
      return {
        code: "UNKNOWN_TASK_CATEGORY",
        message: `SubQ cannot be assigned to unknown task ${candidate.taskCategory}.`,
      };
    }
    if (!candidate.model.trim()) {
      return {
        code: "MODEL_REQUIRED",
        message: `A model identifier is required for SubQ on ${candidate.taskCategory}.`,
      };
    }
    if (!subqCoreLoaded) {
      subqCore = loadSubqCore();
      subqCoreLoaded = true;
    }
    if (!subqCore) {
      return {
        code: "SUBQ_CORE_UNAVAILABLE",
        message: `SubQ routing for ${candidate.taskCategory} cannot be verified: Core's capability registry is not available in this workspace.`,
      };
    }
    let verdict: ReturnType<SubqCoreIntegration["evaluateAssignment"]>;
    try {
      verdict = subqCore.evaluateAssignment({
        taskCategory: candidate.taskCategory,
        providerKey: candidate.provider,
        modelIdentifier: candidate.model,
      });
    } catch (error) {
      return {
        code: "SUBQ_CAPABILITY_CHECK_FAILED",
        message: `Core's capability registry could not evaluate ${candidate.taskCategory}: ${
          error instanceof Error ? error.message.slice(0, 300) : "unknown error"
        }`,
      };
    }
    if (!verdict.valid) {
      return {
        code: "SUBQ_ASSIGNMENT_UNSUPPORTED",
        message: verdict.reason,
      };
    }
  }
  return null;
}
