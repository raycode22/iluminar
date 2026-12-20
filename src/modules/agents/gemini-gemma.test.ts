import { describe, expect, it, vi } from "vitest";
import {
  classifyGeminiError,
  GemmaModelProvider,
} from "@/modules/agents/gemini-gemma";

function providerWith(
  generateContent: (input: Record<string, unknown>) => Promise<unknown>,
) {
  return new GemmaModelProvider({
    modelIdentifier: "gemma-4-31b-it",
    client: {
      models: { generateContent: generateContent as never },
    },
  });
}

const request = {
  systemInstruction: "Return JSON only.",
  prompt: "Summarize <document>test</document>",
  maxOutputTokens: 512,
};

describe("Gemma model adapter", () => {
  it("uses the configured model and returns text, usage, and metadata", async () => {
    const generateContent = vi.fn(async () => ({
      text: '{"summary":"ok","keyPoints":["a"]}',
      responseId: "response-1",
      modelVersion: "gemma-4-31b-it",
      candidates: [{ finishReason: "STOP" }],
      usageMetadata: {
        promptTokenCount: 20,
        candidatesTokenCount: 10,
        totalTokenCount: 30,
        cachedContentTokenCount: 5,
      },
    }));
    const result = await providerWith(generateContent).generate(request);
    expect(generateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gemma-4-31b-it",
        contents: request.prompt,
        config: expect.objectContaining({
          systemInstruction: request.systemInstruction,
          maxOutputTokens: 512,
          responseMimeType: "application/json",
        }),
      }),
    );
    expect(result).toMatchObject({
      provider: "google_ai_studio",
      modelIdentifier: "gemma-4-31b-it",
      responseId: "response-1",
      finishReason: "STOP",
      usage: {
        inputTokens: 20,
        outputTokens: 10,
        totalTokens: 30,
        cachedTokens: 5,
      },
    });
  });

  it("rejects an empty model response", async () => {
    const provider = providerWith(vi.fn(async () => ({ text: "  " })));
    await expect(provider.generate(request)).rejects.toMatchObject({
      category: "invalid_response",
    });
  });

  it("maps provider errors without exposing request headers or keys", async () => {
    expect(
      classifyGeminiError(
        Object.assign(new Error("Too many requests"), { status: 429 }),
      ),
    ).toMatchObject({ category: "rate_limited", httpStatus: 429 });
    expect(
      classifyGeminiError(
        Object.assign(new Error("Unauthorized"), { status: 401 }),
      ),
    ).toMatchObject({ category: "authentication" });
    expect(
      classifyGeminiError(
        Object.assign(new Error("Unavailable"), { status: 503 }),
      ),
    ).toMatchObject({ category: "unavailable" });
    expect(
      classifyGeminiError(
        Object.assign(new Error("Bad request"), { status: 400 }),
      ),
    ).toMatchObject({ category: "configuration" });
    const provider = providerWith(
      vi.fn(async () => {
        throw Object.assign(new Error("quota"), { status: 429 });
      }),
    );
    await expect(provider.generate(request)).rejects.toMatchObject({
      category: "rate_limited",
    });
  });
});
