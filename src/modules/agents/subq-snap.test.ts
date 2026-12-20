import { describe, expect, it, vi } from "vitest";
import {
  checkSubqConnectivity,
  classifySubqFailure,
  createSubqHttpClient,
  SubqSnapProvider,
  subqDecisionsPath,
  subqModelsPath,
  type SubqFetch,
  type SubqHttpClient,
  type SubqHttpRequest,
  type SubqQuestions,
} from "@/modules/agents/subq-snap";

const questions: SubqQuestions = {
  insufficient_information: {
    type: "noul",
    instructions: "Is the material too thin?",
    criteria: { true: "Too thin", false: "Enough material" },
  },
  tone: {
    type: "choice",
    instructions: "What tone?",
    criteria: { neutral: "Plain", critical: "Negative evaluation" },
  },
  confidence: {
    type: "score",
    instructions: "How confident?",
    criteria: ["Low", "Medium", "High"],
  },
};

const validAnswers = {
  insufficient_information: { type: "noul", noul: 0.2 },
  tone: {
    type: "choice",
    choice: "critical",
    probabilities: { neutral: 0.2, critical: 0.8 },
    confidence: 0.8,
  },
  confidence: {
    type: "score",
    score: 1.6,
    legend: { "0": "Low", "1": "Medium", "2": "High" },
    probabilities: { "0": 0.1, "1": 0.2, "2": 0.7 },
    confidence: 0.7,
  },
};

const validResponse = {
  model: "subq-snap-1.3",
  answers: validAnswers,
  usage: { input_tokens: 120, output_tokens: 0 },
};

function providerWith(
  handler: (input: SubqHttpRequest) => Promise<{
    status: number;
    body: unknown;
    retryAfterSeconds?: number;
  }>,
) {
  const requests: SubqHttpRequest[] = [];
  const client: SubqHttpClient = {
    async request(input) {
      requests.push(input);
      return handler(input);
    },
  };
  return {
    provider: new SubqSnapProvider({
      client,
      modelIdentifier: "subq-snap-1.3",
    }),
    requests,
  };
}

describe("SubQ Snap decision adapter", () => {
  it("posts named questions with store false by default", async () => {
    const { provider, requests } = providerWith(async () => ({
      status: 200,
      body: validResponse,
    }));
    await provider.decide({ state: "Article text", questions });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      method: "POST",
      path: subqDecisionsPath,
      body: {
        model: "subq-snap-1.3",
        state: "Article text",
        questions,
        store: false,
      },
    });
  });

  it("allows an explicit store true but never adds fields the API did not ask for", async () => {
    const { provider, requests } = providerWith(async () => ({
      status: 200,
      body: validResponse,
    }));
    await provider.decide({
      state: { headline: "Test" },
      questions,
      store: true,
    });
    expect(requests[0]?.body).toMatchObject({ store: true });
    expect(requests[0]?.body).not.toHaveProperty("system_instruction");
  });

  it("parses typed answers and usage", async () => {
    const { provider } = providerWith(async () => ({
      status: 200,
      body: validResponse,
    }));
    const result = await provider.decide({ state: "Article text", questions });
    expect(result).toMatchObject({
      provider: "subq",
      modelIdentifier: "subq-snap-1.3",
      answers: {
        insufficient_information: { type: "noul", noul: 0.2 },
        tone: {
          type: "choice",
          choice: "critical",
          probabilities: { neutral: 0.2, critical: 0.8 },
          confidence: 0.8,
        },
        confidence: { type: "score", score: 1.6, confidence: 0.7 },
      },
      usage: { inputTokens: 120, outputTokens: 0, totalTokens: 120 },
      metadata: {
        requestedModel: "subq-snap-1.3",
        store: false,
        questionNames: ["insufficient_information", "tone", "confidence"],
      },
    });
  });

  it("rejects a response that omits a requested answer or invents a choice", async () => {
    const missing = providerWith(async () => ({
      status: 200,
      body: {
        ...validResponse,
        answers: {
          insufficient_information: validAnswers.insufficient_information,
        },
      },
    }));
    await expect(
      missing.provider.decide({ state: "Article text", questions }),
    ).rejects.toMatchObject({ category: "invalid_response" });

    const invented = providerWith(async () => ({
      status: 200,
      body: {
        ...validResponse,
        answers: {
          ...validAnswers,
          tone: { ...validAnswers.tone, choice: "sarcastic" },
        },
      },
    }));
    await expect(
      invented.provider.decide({ state: "Article text", questions }),
    ).rejects.toMatchObject({ category: "invalid_response" });

    const malformed = providerWith(async () => ({
      status: 200,
      body: { model: "subq-snap-1.3", answers: { tone: "critical" } },
    }));
    await expect(
      malformed.provider.decide({ state: "Article text", questions }),
    ).rejects.toMatchObject({ category: "invalid_response" });
  });

  it("normalizes provider errors without exposing the request", async () => {
    expect(
      classifySubqFailure({
        status: 401,
        body: {
          detail: { error_type: "authentication_error", message: "bad key" },
        },
      }),
    ).toMatchObject({ category: "authentication", httpStatus: 401 });
    expect(
      classifySubqFailure({
        status: 429,
        retryAfterSeconds: 7,
        body: { detail: { message: "slow down" } },
      }),
    ).toMatchObject({
      category: "rate_limited",
      httpStatus: 429,
      retryAfterSeconds: 7,
    });
    expect(classifySubqFailure({ status: 402 })).toMatchObject({
      category: "quota_exhausted",
    });
    expect(classifySubqFailure({ status: 503 })).toMatchObject({
      category: "unavailable",
    });
    expect(classifySubqFailure({ status: 529 })).toMatchObject({
      category: "unavailable",
    });
    expect(classifySubqFailure({ status: 400 })).toMatchObject({
      category: "configuration",
    });
    expect(classifySubqFailure({ status: 422 })).toMatchObject({
      category: "configuration",
    });
    expect(classifySubqFailure({ timedOut: true })).toMatchObject({
      category: "timeout",
    });
  });

  it("times out a request that outlives the bounded timeout", async () => {
    const provider = new SubqSnapProvider({
      timeoutMs: 1_000,
      client: {
        request({ signal }) {
          return new Promise((_, reject) => {
            signal?.addEventListener("abort", () =>
              reject(new Error("aborted")),
            );
          });
        },
      },
    });
    await expect(
      provider.decide({ state: "Article text", questions }),
    ).rejects.toMatchObject({ category: "timeout" });
  }, 5_000);

  it("sends the bearer key only in the request header and keeps it out of errors", async () => {
    const apiKey = "sentinel-subq-key";
    const fetchImpl = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          detail: { error_type: "authentication_error", message: "invalid" },
        }),
        { status: 401, headers: { "retry-after": "3" } },
      );
    });
    const client = createSubqHttpClient({
      apiKey,
      baseUrl: "https://subq.example",
      fetchImpl: fetchImpl as unknown as SubqFetch,
    });
    const provider = new SubqSnapProvider({ client });
    const error = await provider
      .decide({ state: "Article text", questions })
      .catch((caught: unknown) => caught);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]! as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://subq.example/v1/systemone");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${apiKey}`,
    );
    expect(String((error as Error).message)).not.toContain(apiKey);
    expect(JSON.stringify(init.body)).not.toContain(apiKey);
  });

  it("checks connectivity through the quota-free model listing", async () => {
    const paths: string[] = [];
    const client: SubqHttpClient = {
      async request(input) {
        paths.push(`${input.method} ${input.path}`);
        return {
          status: 200,
          body: { data: [{ id: "subq-snap-1.3" }, { id: "subq-savant" }] },
        };
      },
    };
    expect(
      await checkSubqConnectivity({ client, model: "subq-snap-1.3" }),
    ).toMatchObject({
      providerKey: "subq",
      status: "ok",
      models: ["subq-snap-1.3", "subq-savant"],
      modelAvailable: true,
    });
    expect(paths).toEqual([`GET ${subqModelsPath}`]);

    const rejecting: SubqHttpClient = {
      async request() {
        return { status: 401, body: { detail: { message: "invalid" } } };
      },
    };
    expect(await checkSubqConnectivity({ client: rejecting })).toMatchObject({
      status: "authentication_failed",
    });
  });

  it("reports a missing environment key without making a request", async () => {
    const original = process.env.SUBQ_API_KEY;
    delete process.env.SUBQ_API_KEY;
    try {
      expect(await checkSubqConnectivity()).toMatchObject({
        status: "not_configured",
        latencyMs: null,
        models: [],
      });
    } finally {
      if (original === undefined) delete process.env.SUBQ_API_KEY;
      else process.env.SUBQ_API_KEY = original;
    }
  });
});
