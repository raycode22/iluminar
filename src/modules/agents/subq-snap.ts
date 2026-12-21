import { z } from "zod";
import {
  ModelInvocationError,
  subqSnapCapabilities,
  type ModelCapabilities,
  type ModelUsage,
} from "@/modules/agents/model";

/**
 * SubQ Decisions API adapter (SubQ Snap).
 *
 * Only the Decisions API is used: it returns typed answers and probabilities,
 * never free text. Publisher content is sent with `store: false` by default so
 * inputs and outputs stay out of provider storage.
 */

export const subqDefaultBaseUrl = "https://api.subq.ai";
export const subqDefaultModel = "subq-snap-1.3";
export const subqDecisionsPath = "/v1/systemone";
export const subqModelsPath = "/v1/models";
export const subqMaxQuestions = 256;
export const subqDefaultTimeoutMs = 30_000;

const boundedText = z.string().trim().min(1).max(2_000);
const questionName = z.string().trim().min(1).max(100);

export const subqNoulQuestionSchema = z.object({
  type: z.literal("noul"),
  instructions: boundedText,
  criteria: z
    .object({
      true: boundedText.optional(),
      false: boundedText.optional(),
    })
    .optional(),
});

export const subqChoiceQuestionSchema = z.object({
  type: z.literal("choice"),
  instructions: boundedText,
  criteria: z.record(questionName, z.string().max(2_000).nullable()),
});

export const subqScoreQuestionSchema = z.object({
  type: z.literal("score"),
  instructions: boundedText,
  criteria: z.array(boundedText).min(2).max(10),
});

export const subqQuestionSchema = z.discriminatedUnion("type", [
  subqNoulQuestionSchema,
  subqChoiceQuestionSchema,
  subqScoreQuestionSchema,
]);

export const subqQuestionsSchema = z
  .record(questionName, subqQuestionSchema)
  .refine(
    (questions) => {
      const entries = Object.entries(questions);
      if (entries.length < 1 || entries.length > subqMaxQuestions) return false;
      return entries.every(([, question]) => {
        if (question.type === "choice") {
          const options = Object.keys(question.criteria).length;
          return options >= 2 && options <= 2_500;
        }
        return true;
      });
    },
    {
      message: `questions must contain 1-${subqMaxQuestions} questions and every choice question needs 2-2500 options`,
    },
  );

// Publisher material is untrusted: bound every dimension so a hostile feed
// cannot force an unbounded prompt or response allocation.
export const subqMaxStateCharacters = 200_000;
export const subqMaxAnswerOptions = 2_500;

const boundedStateValue = z.record(z.string().max(100), z.unknown());

export const subqStateSchema = z.union([
  z.string().min(1).max(subqMaxStateCharacters),
  boundedStateValue,
  z.array(z.unknown()).max(subqMaxQuestions),
]);

export const subqNoulAnswerSchema = z.object({
  type: z.literal("noul"),
  noul: z.number().min(0).max(1),
});

export const subqChoiceAnswerSchema = z.object({
  type: z.literal("choice"),
  choice: z.string().min(1).max(2_000),
  probabilities: z
    .record(z.string().max(2_000), z.number().min(0).max(1))
    .refine(
      (value) => Object.keys(value).length <= subqMaxAnswerOptions,
      "Too many probability entries",
    ),
  confidence: z.number().min(0).max(1),
});

export const subqScoreAnswerSchema = z.object({
  type: z.literal("score"),
  score: z.number().finite().nonnegative(),
  legend: z.record(z.string().max(100), z.string().max(2_000)),
  probabilities: z
    .record(z.string().max(100), z.number().min(0).max(1))
    .refine(
      (value) => Object.keys(value).length <= 10,
      "A score has at most ten levels",
    ),
  confidence: z.number().min(0).max(1),
});

export const subqAnswerSchema = z.discriminatedUnion("type", [
  subqNoulAnswerSchema,
  subqChoiceAnswerSchema,
  subqScoreAnswerSchema,
]);

export const subqAnswersSchema = z
  .record(z.string().max(100), subqAnswerSchema)
  .refine(
    (value) => Object.keys(value).length <= subqMaxQuestions,
    "Too many answers",
  );

export const subqDecisionResponseSchema = z.object({
  model: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z0-9._:-]+$/, "Unexpected model identifier"),
  answers: subqAnswersSchema,
  usage: z
    .object({
      input_tokens: z.number().int().nonnegative().optional(),
      output_tokens: z.number().int().nonnegative().optional(),
      input_tokens_details: z.unknown().optional(),
    })
    .optional(),
});

export type SubqQuestion = z.infer<typeof subqQuestionSchema>;
export type SubqQuestions = z.infer<typeof subqQuestionsSchema>;
export type SubqAnswer = z.infer<typeof subqAnswerSchema>;
export type SubqAnswers = z.infer<typeof subqAnswersSchema>;
export type SubqDecisionResponse = z.infer<typeof subqDecisionResponseSchema>;
export type SubqState = string | Record<string, unknown> | unknown[];

export type SubqDecisionRequest = {
  state: SubqState;
  questions: SubqQuestions;
  /** Defaults to the provider's configured model. */
  model?: string;
  /** Defaults to false: keep publisher content out of provider storage. */
  store?: boolean;
  signal?: AbortSignal;
};

export type SubqDecisionResult = {
  provider: "subq";
  modelIdentifier: string;
  answers: SubqAnswers;
  usage: ModelUsage;
  metadata: Record<string, unknown>;
};

export type SubqDecisionProvider = {
  readonly provider: string;
  readonly modelIdentifier: string;
  decide(request: SubqDecisionRequest): Promise<SubqDecisionResult>;
};

export type SubqHttpRequest = {
  method: "GET" | "POST";
  path: string;
  body?: unknown;
  signal?: AbortSignal;
};

export type SubqHttpResponse = {
  status: number;
  body: unknown;
  retryAfterSeconds?: number;
};

export type SubqHttpClient = {
  request(input: SubqHttpRequest): Promise<SubqHttpResponse>;
};

export type SubqFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

/**
 * Minimal fetch client. The API key is held only in this closure and is never
 * included in an error message, log line, or returned value.
 */
export function createSubqHttpClient(options: {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: SubqFetch;
}): SubqHttpClient {
  const apiKey = options.apiKey.trim();
  if (!apiKey) {
    throw new ModelInvocationError(
      "SubQ API key is not configured",
      "configuration",
    );
  }
  const baseUrl = (
    options.baseUrl ??
    process.env.SUBQ_BASE_URL ??
    subqDefaultBaseUrl
  ).replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    async request(input) {
      const response = await fetchImpl(`${baseUrl}${input.path}`, {
        method: input.method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(input.body === undefined
            ? {}
            : { "Content-Type": "application/json" }),
        },
        body: input.body === undefined ? undefined : JSON.stringify(input.body),
        signal: input.signal,
      });
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      const retryAfter = response.headers.get("retry-after");
      const retryAfterSeconds =
        retryAfter !== null && Number.isFinite(Number(retryAfter))
          ? Number(retryAfter)
          : undefined;
      return { status: response.status, body, retryAfterSeconds };
    },
  };
}

function subqErrorDetail(body: unknown): string {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail?: unknown }).detail;
    if (typeof detail === "string")
      return detail.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 300);
    if (detail && typeof detail === "object") {
      const errorType = (detail as { error_type?: unknown }).error_type;
      const message = (detail as { message?: unknown }).message;
      if (typeof message === "string") {
        const prefix = typeof errorType === "string" ? `${errorType}: ` : "";
        return `${prefix}${message}`
          .replace(/[\u0000-\u001f\u007f]/g, " ")
          .slice(0, 300);
      }
    }
  }
  return "the provider did not return an error detail";
}

/**
 * Normalizes HTTP, timeout, cancellation, and network failures into the
 * shared invocation error categories. Messages never include request headers,
 * the API key, or the evaluated state.
 */
export function classifySubqFailure(input: {
  status?: number;
  body?: unknown;
  retryAfterSeconds?: number;
  timedOut?: boolean;
  aborted?: boolean;
}): ModelInvocationError {
  const status = input.status;
  const detail = subqErrorDetail(input.body);
  if (input.timedOut) {
    return new ModelInvocationError("SubQ request timed out", "timeout");
  }
  if (input.aborted) {
    return new ModelInvocationError("SubQ request was cancelled", "cancelled");
  }
  if (status === 401 || status === 403) {
    return new ModelInvocationError(
      `SubQ authentication failed: ${detail}`,
      "authentication",
      status,
    );
  }
  if (status === 402) {
    return new ModelInvocationError(
      `SubQ credits are insufficient: ${detail}`,
      "quota_exhausted",
      status,
    );
  }
  if (status === 429) {
    return new ModelInvocationError(
      `SubQ rate limit reached: ${detail}`,
      "rate_limited",
      status,
      input.retryAfterSeconds,
    );
  }
  if (status === 400 || status === 404 || status === 413 || status === 422) {
    return new ModelInvocationError(
      `SubQ rejected the request: ${detail}`,
      "configuration",
      status,
    );
  }
  if (status !== undefined && status >= 500) {
    return new ModelInvocationError(
      `SubQ is unavailable: ${detail}`,
      "unavailable",
      status,
    );
  }
  if (status !== undefined) {
    return new ModelInvocationError(
      `SubQ request failed (${status}): ${detail}`,
      "unknown",
      status,
    );
  }
  return new ModelInvocationError("SubQ could not be reached", "unavailable");
}

export class SubqSnapProvider implements SubqDecisionProvider {
  readonly provider = "subq";
  readonly modelIdentifier: string;
  readonly capabilities: ModelCapabilities = subqSnapCapabilities;
  private readonly client: SubqHttpClient;
  private readonly timeoutMs: number;

  constructor(options: {
    client: SubqHttpClient;
    modelIdentifier?: string;
    timeoutMs?: number;
  }) {
    this.client = options.client;
    this.modelIdentifier =
      options.modelIdentifier?.trim() ||
      process.env.SUBQ_SNAP_MODEL?.trim() ||
      subqDefaultModel;
    this.timeoutMs = Math.min(
      Math.max(options.timeoutMs ?? subqDefaultTimeoutMs, 1_000),
      120_000,
    );
  }

  async decide(input: SubqDecisionRequest): Promise<SubqDecisionResult> {
    const state = subqStateSchema.safeParse(input.state);
    if (!state.success) {
      throw new ModelInvocationError(
        "SubQ state must be non-empty text, an object, or an array",
        "configuration",
      );
    }
    const questions = subqQuestionsSchema.safeParse(input.questions);
    if (!questions.success) {
      throw new ModelInvocationError(
        "SubQ questions do not match the Decisions API contract",
        "configuration",
      );
    }
    const model = (input.model ?? this.modelIdentifier).trim();
    if (!model) {
      throw new ModelInvocationError(
        "A SubQ decision model identifier is required",
        "configuration",
      );
    }
    const store = input.store ?? false;
    const body = {
      model,
      state: input.state,
      questions: questions.data,
      store,
    };
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const signal = input.signal
      ? AbortSignal.any([input.signal, timeoutSignal])
      : timeoutSignal;

    let response: SubqHttpResponse;
    try {
      response = await this.client.request({
        method: "POST",
        path: subqDecisionsPath,
        body,
        signal,
      });
    } catch (error) {
      if (error instanceof ModelInvocationError) throw error;
      throw classifySubqFailure({
        timedOut: timeoutSignal.aborted && !input.signal?.aborted,
        aborted: input.signal?.aborted ?? false,
      });
    }
    if (response.status < 200 || response.status >= 300) {
      throw classifySubqFailure(response);
    }
    const parsed = subqDecisionResponseSchema.safeParse(response.body);
    if (!parsed.success) {
      throw new ModelInvocationError(
        "SubQ returned an invalid decision response",
        "invalid_response",
      );
    }
    for (const [name, question] of Object.entries(questions.data)) {
      const answer = parsed.data.answers[name];
      if (!answer || answer.type !== question.type) {
        throw new ModelInvocationError(
          `SubQ did not return a valid answer for question ${name}`,
          "invalid_response",
        );
      }
      if (
        question.type === "choice" &&
        answer.type === "choice" &&
        !(answer.choice in question.criteria)
      ) {
        throw new ModelInvocationError(
          `SubQ chose an option that was not offered for question ${name}`,
          "invalid_response",
        );
      }
    }
    const inputTokens = parsed.data.usage?.input_tokens;
    const outputTokens = parsed.data.usage?.output_tokens;
    return {
      provider: "subq",
      modelIdentifier: parsed.data.model,
      answers: parsed.data.answers,
      usage: {
        inputTokens,
        outputTokens,
        totalTokens:
          inputTokens === undefined && outputTokens === undefined
            ? undefined
            : (inputTokens ?? 0) + (outputTokens ?? 0),
      },
      metadata: {
        requestedModel: model,
        store,
        questionNames: Object.keys(questions.data),
      },
    };
  }
}

/**
 * Builds a provider from the environment. Tests inject a fake HTTP client, so
 * no network call or API key is needed in that case.
 */
export function createSubqSnapProviderFromEnvironment(
  options: {
    modelIdentifier?: string;
    client?: SubqHttpClient;
    timeoutMs?: number;
  } = {},
): SubqSnapProvider {
  let client = options.client;
  if (!client) {
    const apiKey = process.env.SUBQ_API_KEY?.trim();
    if (!apiKey) {
      throw new ModelInvocationError(
        "SubQ API key is not configured",
        "configuration",
      );
    }
    client = createSubqHttpClient({ apiKey });
  }
  return new SubqSnapProvider({
    client,
    modelIdentifier: options.modelIdentifier,
    timeoutMs: options.timeoutMs,
  });
}

export type SubqConnectivityStatus =
  | "ok"
  | "not_configured"
  | "authentication_failed"
  | "rate_limited"
  | "unavailable";

export type SubqConnectivityResult = {
  providerKey: "subq";
  status: SubqConnectivityStatus;
  latencyMs: number | null;
  detail: string;
  models: string[];
  modelAvailable: boolean | null;
};

function extractSubqModelIds(body: unknown): string[] {
  const entries = Array.isArray(body)
    ? body
    : body && typeof body === "object"
      ? ((body as { data?: unknown; models?: unknown }).data ??
        (body as { models?: unknown }).models)
      : undefined;
  if (!Array.isArray(entries)) return [];
  return entries
    .map((entry) => {
      if (typeof entry === "string") return entry;
      if (entry && typeof entry === "object" && "id" in entry) {
        const id = (entry as { id?: unknown }).id;
        return typeof id === "string" ? id : null;
      }
      return null;
    })
    .filter((id): id is string => Boolean(id));
}

/**
 * Quota-free connectivity probe using GET /v1/models. It never sends a
 * decision request and never records usage.
 */
export async function checkSubqConnectivity(
  options: {
    apiKey?: string;
    baseUrl?: string;
    client?: SubqHttpClient;
    model?: string;
    timeoutMs?: number;
  } = {},
): Promise<SubqConnectivityResult> {
  let client = options.client;
  if (!client) {
    const apiKey = (options.apiKey ?? process.env.SUBQ_API_KEY)?.trim();
    if (!apiKey) {
      return {
        providerKey: "subq",
        status: "not_configured",
        latencyMs: null,
        detail: "SUBQ_API_KEY is not configured.",
        models: [],
        modelAvailable: null,
      };
    }
    client = createSubqHttpClient({ apiKey, baseUrl: options.baseUrl });
  }
  const timeoutSignal = AbortSignal.timeout(
    Math.min(Math.max(options.timeoutMs ?? 10_000, 1_000), 30_000),
  );
  const startedAt = Date.now();
  try {
    const response = await client.request({
      method: "GET",
      path: subqModelsPath,
      signal: timeoutSignal,
    });
    const latencyMs = Date.now() - startedAt;
    if (response.status === 401 || response.status === 403) {
      return {
        providerKey: "subq",
        status: "authentication_failed",
        latencyMs,
        detail: "SubQ rejected the API key.",
        models: [],
        modelAvailable: null,
      };
    }
    if (response.status === 429) {
      return {
        providerKey: "subq",
        status: "rate_limited",
        latencyMs,
        detail: "SubQ rate-limited the model listing request.",
        models: [],
        modelAvailable: null,
      };
    }
    if (response.status < 200 || response.status >= 300) {
      return {
        providerKey: "subq",
        status: "unavailable",
        latencyMs,
        detail: `SubQ model listing failed with status ${response.status}.`,
        models: [],
        modelAvailable: null,
      };
    }
    const models = extractSubqModelIds(response.body);
    return {
      providerKey: "subq",
      status: "ok",
      latencyMs,
      detail: "SubQ answered the model listing request.",
      models,
      modelAvailable: options.model ? models.includes(options.model) : null,
    };
  } catch {
    return {
      providerKey: "subq",
      status: "unavailable",
      latencyMs: Date.now() - startedAt,
      detail: timeoutSignal.aborted
        ? "SubQ connectivity check timed out."
        : "SubQ could not be reached.",
      models: [],
      modelAvailable: null,
    };
  }
}
