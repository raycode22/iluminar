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
  generate(request: ModelRequest): Promise<ModelResult>;
};
