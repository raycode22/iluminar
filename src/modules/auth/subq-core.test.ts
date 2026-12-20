import { describe, expect, it } from "vitest";
import {
  evaluateSubqAssignment,
  loadSubqCoreIntegration,
} from "@/modules/auth/subq-core";

describe("SubQ Core integration", () => {
  it("accepts a supported text provider and task", () => {
    expect(
      evaluateSubqAssignment({
        taskCategory: "article_summary",
        providerKey: "google_ai_studio",
        modelIdentifier: "gemma-4-31b-it",
      }),
    ).toEqual({ valid: true });
  });

  it("rejects unimplemented providers and unsupported tasks", () => {
    const openai = evaluateSubqAssignment({
      taskCategory: "article_framing",
      providerKey: "openai",
      modelIdentifier: "gpt-test",
    });
    expect(openai.valid).toBe(false);
    const unsupported = evaluateSubqAssignment({
      taskCategory: "article_summary",
      providerKey: "subq",
      modelIdentifier: "subq-snap-1.3",
    });
    expect(unsupported.valid).toBe(false);
  });

  it("maps connectivity results without exposing credentials", async () => {
    const integration = loadSubqCoreIntegration({
      checkConnectivity: async () => ({
        providerKey: "subq",
        status: "ok",
        latencyMs: 12,
        detail: "Models API reachable",
        models: ["subq-snap-1.3"],
        modelAvailable: true,
      }),
    });
    expect(integration).not.toBeNull();
    const result = await integration!.checkConnectivity({
      apiKey: "test-key-never-logged",
      modelIdentifier: "subq-snap-1.3",
      signal: new AbortController().signal,
    });
    expect(result).toEqual({
      ok: true,
      latencyMs: 12,
      message: "Models API reachable",
    });
  });
});
