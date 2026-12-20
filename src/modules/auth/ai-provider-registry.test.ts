import { describe, expect, it } from "vitest";
import {
  aiProviderRegistry,
  findAiProvider,
  providerSupportsTaskKind,
} from "@/modules/auth/ai-provider-registry";

describe("AI provider registry", () => {
  it("registers SubQ as an implemented decision-only provider", () => {
    const subq = findAiProvider("subq");
    expect(subq).toMatchObject({
      providerKey: "subq",
      displayName: "SubQ",
      adapterImplemented: true,
      supportedTaskKinds: ["decision"],
    });
    expect(subq?.capabilityDescription).toMatch(/structured decisions/i);
    expect(subq?.capabilityDescription).toMatch(/does not generate free text/i);
    expect(providerSupportsTaskKind("subq", "decision")).toBe(true);
    expect(providerSupportsTaskKind("subq", "text")).toBe(false);
  });

  it("keeps Google AI Studio implemented for text", () => {
    const google = findAiProvider("google_ai_studio");
    expect(google).toMatchObject({
      displayName: "Google AI Studio (Gemma)",
      adapterImplemented: true,
      supportedTaskKinds: ["text"],
    });
    expect(providerSupportsTaskKind("google_ai_studio", "text")).toBe(true);
  });

  it("never marks OpenAI or Anthropic implemented or available", () => {
    for (const providerKey of ["openai", "anthropic"]) {
      const provider = findAiProvider(providerKey);
      expect(provider?.adapterImplemented, providerKey).toBe(false);
      expect(provider?.supportedTaskKinds, providerKey).toEqual([]);
      expect(providerSupportsTaskKind(providerKey, "decision")).toBe(false);
      expect(providerSupportsTaskKind(providerKey, "text")).toBe(false);
      expect(provider, providerKey).not.toHaveProperty("available", true);
    }
  });

  it("lists every registered provider exactly once", () => {
    const keys = aiProviderRegistry.map((provider) => provider.providerKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
