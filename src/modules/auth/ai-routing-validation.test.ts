import { describe, expect, it } from "vitest";
import {
  validateAiRoutingAssignments,
  type AiRoutingState,
} from "@/modules/auth/ai-routing-validation";
import type { SubqCoreIntegration } from "@/modules/auth/subq-core";

const current: AiRoutingState = {
  defaultProvider: "google_ai_studio",
  defaultModel: "gemma-4-31b-it",
  tasks: {},
};

const approvingCore: SubqCoreIntegration = {
  evaluateAssignment: () => ({ valid: true }),
  checkConnectivity: async () => ({ ok: true }),
};

describe("AI routing validation", () => {
  it("rejects a SubQ assignment when Core is unavailable", () => {
    const error = validateAiRoutingAssignments(
      {
        current,
        next: {
          tasks: {
            article_framing: { provider: "subq", model: "subq-snap-1.3" },
          },
        },
      },
      { loadSubqCore: () => null },
    );
    expect(error).toMatchObject({ code: "SUBQ_CORE_UNAVAILABLE" });
    expect(error?.message).toContain("article_framing");
  });

  it("accepts article_framing -> subq/subq-snap-1.3 when Core approves", () => {
    const requests: unknown[] = [];
    const error = validateAiRoutingAssignments(
      {
        current,
        next: {
          tasks: {
            article_framing: { provider: "subq", model: "subq-snap-1.3" },
          },
        },
      },
      {
        loadSubqCore: () => ({
          ...approvingCore,
          evaluateAssignment: (request) => {
            requests.push(request);
            return { valid: true };
          },
        }),
      },
    );
    expect(error).toBeNull();
    expect(requests).toContainEqual({
      taskCategory: "article_framing",
      providerKey: "subq",
      modelIdentifier: "subq-snap-1.3",
    });
  });

  it("returns Core's reason when Core rejects the assignment", () => {
    const error = validateAiRoutingAssignments(
      {
        current,
        next: {
          tasks: {
            article_framing: { provider: "subq", model: "subq-snap-9" },
          },
        },
      },
      {
        loadSubqCore: () => ({
          ...approvingCore,
          evaluateAssignment: () => ({
            valid: false,
            reason: "SubQ Snap 1.3 is the only decision model",
          }),
        }),
      },
    );
    expect(error).toEqual({
      code: "SUBQ_ASSIGNMENT_UNSUPPORTED",
      message: "SubQ Snap 1.3 is the only decision model",
    });
  });

  it("degrades to a 400 reason when Core's registry throws", () => {
    const error = validateAiRoutingAssignments(
      {
        current,
        next: {
          tasks: {
            article_framing: { provider: "subq", model: "subq-snap-1.3" },
          },
        },
      },
      {
        loadSubqCore: () => ({
          ...approvingCore,
          evaluateAssignment: () => {
            throw new Error("registry exploded");
          },
        }),
      },
    );
    expect(error).toEqual({
      code: "SUBQ_CAPABILITY_CHECK_FAILED",
      message: expect.stringContaining("registry exploded"),
    });
  });

  it("does not consult Core for non-SubQ providers", () => {
    let loaded = false;
    const error = validateAiRoutingAssignments(
      {
        current,
        next: {
          tasks: {
            article_framing: {
              provider: "google_ai_studio",
              model: "gemma-4-31b-it",
            },
          },
        },
      },
      {
        loadSubqCore: () => {
          loaded = true;
          return null;
        },
      },
    );
    expect(error).toBeNull();
    expect(loaded).toBe(false);
  });

  it("never accepts an unimplemented provider", () => {
    for (const provider of ["openai", "anthropic"]) {
      expect(
        validateAiRoutingAssignments({
          current,
          next: {
            tasks: { article_framing: { provider, model: "some-model" } },
          },
        }),
      ).toMatchObject({ code: "PROVIDER_NOT_IMPLEMENTED" });
    }
  });

  it("validates the default assignment for every task when it becomes SubQ", () => {
    const error = validateAiRoutingAssignments(
      {
        current,
        next: { defaultProvider: "subq", defaultModel: "subq-snap-1.3" },
      },
      { loadSubqCore: () => null },
    );
    expect(error).toMatchObject({ code: "SUBQ_CORE_UNAVAILABLE" });
  });
});
