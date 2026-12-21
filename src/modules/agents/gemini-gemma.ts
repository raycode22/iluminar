import { GoogleGenAI } from "@google/genai";
import {
  googleAiStudioCapabilities,
  ModelInvocationError,
  type ModelCapabilities,
  type ModelProvider,
  type ModelRequest,
  type ModelResult,
} from "@/modules/agents/model";

type SdkResponse = {
  text?: string;
  responseId?: string;
  modelVersion?: string;
  candidates?: Array<{ finishReason?: string }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
    cachedContentTokenCount?: number;
  };
};

type GenerateContentClient = {
  models: {
    generateContent(input: Record<string, unknown>): Promise<SdkResponse>;
  };
};

function errorStatus(error: unknown): number | undefined {
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return undefined;
}

function retryAfter(error: unknown): number | undefined {
  if (error && typeof error === "object" && "retryAfterSeconds" in error) {
    const value = (error as { retryAfterSeconds?: unknown }).retryAfterSeconds;
    if (typeof value === "number") return value;
  }
  return undefined;
}

export function classifyGeminiError(error: unknown): ModelInvocationError {
  if (error instanceof ModelInvocationError) return error;
  const status = errorStatus(error);
  const message =
    error instanceof Error ? error.message : "Model invocation failed";
  if (status === 401 || status === 403) {
    return new ModelInvocationError(
      "Model authentication failed",
      "authentication",
      status,
    );
  }
  if (status === 429) {
    return new ModelInvocationError(
      "Model rate limit or quota reached",
      "rate_limited",
      status,
      retryAfter(error),
    );
  }
  if (status === 400 || status === 404) {
    return new ModelInvocationError(
      "Model request is invalid",
      "configuration",
      status,
    );
  }
  if (status !== undefined && status >= 500) {
    return new ModelInvocationError(
      "Model service is unavailable",
      "unavailable",
      status,
    );
  }
  if (error instanceof Error && error.name === "AbortError") {
    return new ModelInvocationError("Model request was aborted", "timeout");
  }
  return new ModelInvocationError(message.slice(0, 300), "unknown", status);
}

export class GemmaModelProvider implements ModelProvider {
  readonly provider = "google_ai_studio";
  readonly modelIdentifier: string;
  readonly capabilities: ModelCapabilities = googleAiStudioCapabilities;
  private readonly client: GenerateContentClient;

  constructor(options: {
    modelIdentifier: string;
    apiKey?: string;
    client?: GenerateContentClient;
  }) {
    this.modelIdentifier = options.modelIdentifier;
    this.client =
      options.client ??
      (new GoogleGenAI({
        apiKey: options.apiKey,
      }) as unknown as GenerateContentClient);
  }

  async generate(request: ModelRequest): Promise<ModelResult> {
    let response: SdkResponse;
    try {
      response = await this.client.models.generateContent({
        model: this.modelIdentifier,
        contents: request.prompt,
        config: {
          systemInstruction: request.systemInstruction,
          maxOutputTokens: request.maxOutputTokens,
          temperature: request.temperature ?? 0.2,
          responseMimeType: "application/json",
          abortSignal: request.signal,
          ...(request.structuredInput
            ? { responseSchema: request.structuredInput }
            : {}),
        },
      });
    } catch (error) {
      throw classifyGeminiError(error);
    }

    const text = response.text;
    if (typeof text !== "string" || text.trim().length === 0) {
      throw new ModelInvocationError(
        "Model returned no usable text",
        "invalid_response",
      );
    }
    return {
      provider: this.provider,
      modelIdentifier: this.modelIdentifier,
      text,
      responseId: response.responseId,
      finishReason: response.candidates?.[0]?.finishReason,
      usage: {
        inputTokens: response.usageMetadata?.promptTokenCount,
        outputTokens: response.usageMetadata?.candidatesTokenCount,
        totalTokens: response.usageMetadata?.totalTokenCount,
        cachedTokens: response.usageMetadata?.cachedContentTokenCount,
      },
      metadata: {
        responseId: response.responseId ?? null,
        modelVersion:
          typeof response.modelVersion === "string"
            ? response.modelVersion.slice(0, 200)
            : null,
        finishReason: response.candidates?.[0]?.finishReason ?? null,
      },
    };
  }
}
