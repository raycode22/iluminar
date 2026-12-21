import type { AgentErrorCategory } from "@/modules/agents/task-states";

export type ModelUsage = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedTokens?: number;
};

export type ModelRequest = {
  systemInstruction: string;
  prompt: string;
  structuredInput?: Record<string, unknown>;
  maxOutputTokens: number;
  temperature?: number;
  signal?: AbortSignal;
};

export type ModelResult = {
  provider: string;
  modelIdentifier: string;
  text: string;
  responseId?: string;
  finishReason?: string;
  usage: ModelUsage;
  metadata: Record<string, unknown>;
};

export class ModelInvocationError extends Error {
  constructor(
    message: string,
    readonly category: AgentErrorCategory,
    readonly httpStatus?: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ModelInvocationError";
  }
}

export type ModelProvider = {
  provider: string;
  modelIdentifier: string;
  /** Optional capability declaration for adapters that can report it. */
  capabilities?: ModelCapabilities;
  generate(request: ModelRequest): Promise<ModelResult>;
};

/**
 * Provider-neutral capability declarations. An adapter reports what it can do
 * so routing can reject an assignment instead of silently degrading.
 */
export type ModelCapability =
  | "structured_output"
  | "system_instruction"
  | "streaming"
  | "decision_questions";

export type ModelCapabilities = {
  structuredOutput: boolean;
  systemInstruction: boolean;
  streaming: boolean;
  decisionQuestions: boolean;
  maxContextTokens: number;
  maxOutputTokens: number;
  capabilities: ModelCapability[];
};

export function defineModelCapabilities(input: {
  structuredOutput: boolean;
  systemInstruction: boolean;
  streaming: boolean;
  decisionQuestions: boolean;
  maxContextTokens: number;
  maxOutputTokens: number;
}): ModelCapabilities {
  const capabilities: ModelCapability[] = [];
  if (input.structuredOutput) capabilities.push("structured_output");
  if (input.systemInstruction) capabilities.push("system_instruction");
  if (input.streaming) capabilities.push("streaming");
  if (input.decisionQuestions) capabilities.push("decision_questions");
  return { ...input, capabilities };
}

/** Control Center task categories and the capabilities each one needs. */
export const taskCategories = [
  "article_framing",
  "article_summary",
  "headline_comparison",
  "claim_extraction",
  "evidence_evaluation",
  "source_research",
  "story_analysis",
] as const;

export type ModelTaskCategory = (typeof taskCategories)[number];

export type TaskCategoryDefinition = {
  category: ModelTaskCategory;
  description: string;
  requiredCapabilities: ModelCapability[];
  /**
   * Alternative capability sets. Each inner list requires at least one of its
   * capabilities, so a task can be served by different provider shapes
   * without weakening the capabilities every provider must have.
   */
  requiredCapabilityGroups?: ModelCapability[][];
};

export const taskCategoryDefinitions: Record<
  ModelTaskCategory,
  TaskCategoryDefinition
> = {
  article_framing: {
    category: "article_framing",
    description:
      "Assess one article's framing from stored headline and permitted excerpt.",
    requiredCapabilities: ["structured_output"],
    // A framing adapter may either generate structured text from a system
    // instruction or answer typed decision questions.
    requiredCapabilityGroups: [["system_instruction", "decision_questions"]],
  },
  article_summary: {
    category: "article_summary",
    description: "Produce a bounded structured summary of supplied text.",
    requiredCapabilities: ["structured_output", "system_instruction"],
  },
  headline_comparison: {
    category: "headline_comparison",
    description: "Compare headlines across publishers for one story.",
    requiredCapabilities: ["structured_output", "system_instruction"],
  },
  claim_extraction: {
    category: "claim_extraction",
    description: "Extract checkable claims from stored article material.",
    requiredCapabilities: ["structured_output"],
    // Claim extraction can either generate structured text from a system
    // instruction or answer typed decision questions.
    requiredCapabilityGroups: [["system_instruction", "decision_questions"]],
  },
  evidence_evaluation: {
    category: "evidence_evaluation",
    description: "Assess evidence quality and relation for a claim.",
    requiredCapabilities: ["structured_output", "system_instruction"],
  },
  source_research: {
    category: "source_research",
    description: "Research a source identity from supplied material.",
    requiredCapabilities: ["system_instruction"],
  },
  story_analysis: {
    category: "story_analysis",
    description: "Analyze a story cluster and its observed coverage.",
    requiredCapabilities: ["structured_output", "system_instruction"],
  },
};

export type ModelProviderKind = "text_generation" | "decision";

export type ModelProviderAdapterStatus = {
  providerKey: string;
  displayName: string;
  providerKind: ModelProviderKind | null;
  implemented: boolean;
  /** Only an implemented adapter with a working credential may be available. */
  available: boolean;
  capabilities: ModelCapabilities | null;
  reason: string | null;
};

/**
 * Implemented adapters. OpenAI and Anthropic are declared but NOT implemented:
 * they must never be reported as available until an adapter exists.
 */
export const googleAiStudioCapabilities = defineModelCapabilities({
  structuredOutput: true,
  systemInstruction: true,
  streaming: false,
  decisionQuestions: false,
  maxContextTokens: 32_768,
  maxOutputTokens: 2048,
});

/**
 * SubQ Snap answers typed decision questions. It cannot generate free text,
 * so it must never be selected for a text-generation task.
 */
export const subqSnapCapabilities = defineModelCapabilities({
  structuredOutput: true,
  systemInstruction: false,
  streaming: false,
  decisionQuestions: true,
  // Documented Decisions API context window for subq-snap-1.3.
  maxContextTokens: 393_216,
  // Decision answers are small; this is an operational bound, not a vendor limit.
  maxOutputTokens: 2048,
});

export const modelProviderRegistry = {
  google_ai_studio: {
    providerKey: "google_ai_studio",
    displayName: "Google AI Studio (Gemma)",
    providerKind: "text_generation",
    implemented: true,
    available: true,
    capabilities: googleAiStudioCapabilities,
    reason: null,
  },
  subq: {
    providerKey: "subq",
    displayName: "SubQ Snap",
    providerKind: "decision",
    implemented: true,
    available: true,
    capabilities: subqSnapCapabilities,
    reason: null,
  },
  openai: {
    providerKey: "openai",
    displayName: "OpenAI",
    providerKind: null,
    implemented: false,
    available: false,
    capabilities: null,
    reason: "The OpenAI adapter is not implemented.",
  },
  anthropic: {
    providerKey: "anthropic",
    displayName: "Anthropic",
    providerKind: null,
    implemented: false,
    available: false,
    capabilities: null,
    reason: "The Anthropic adapter is not implemented.",
  },
} satisfies Record<string, ModelProviderAdapterStatus>;

export type ModelProviderKey = keyof typeof modelProviderRegistry;

export function getModelProviderAdapter(
  providerKey: string,
): ModelProviderAdapterStatus | undefined {
  return (modelProviderRegistry as Record<string, ModelProviderAdapterStatus>)[
    providerKey
  ];
}

export function missingTaskCapabilities(
  capabilities: ModelCapabilities,
  taskCategory: ModelTaskCategory,
): ModelCapability[] {
  const required = taskCategoryDefinitions[taskCategory]?.requiredCapabilities;
  if (!required) {
    throw new ModelConfigurationError(
      `Unknown task category: ${taskCategory}`,
      "unknown_task_category",
    );
  }
  const missing = required.filter(
    (capability) => !capabilities.capabilities.includes(capability),
  );
  const definition = taskCategoryDefinitions[taskCategory];
  for (const group of definition.requiredCapabilityGroups ?? []) {
    if (
      !group.some((capability) =>
        capabilities.capabilities.includes(capability),
      )
    ) {
      missing.push(...group);
    }
  }
  return missing;
}

export type ModelConfigurationErrorCode =
  | "unknown_task_category"
  | "unknown_provider"
  | "provider_not_implemented"
  | "provider_unavailable"
  | "unsupported_capability"
  | "invalid_assignment";

export class ModelConfigurationError extends Error {
  constructor(
    message: string,
    readonly code: ModelConfigurationErrorCode,
  ) {
    super(message);
    this.name = "ModelConfigurationError";
  }
}

export type ModelAssignment = {
  taskCategory: ModelTaskCategory;
  providerKey: string;
  modelIdentifier: string;
  capabilities: ModelCapabilities;
};
