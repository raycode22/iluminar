import { describe, expect, it } from "vitest";
import {
  canTransition,
  classifyAgentError,
  isRetryable,
  isTerminal,
  retryDelayMs,
} from "@/modules/agents/task-states";
import { authorizeToolInvocation } from "@/modules/agents/tool-authorization";
import { evaluateUsageLimits } from "@/modules/agents/usage-limits";

describe("agent task lifecycle", () => {
  it("permits only documented transitions", () => {
    expect(canTransition("queued", "running")).toBe(true);
    expect(canTransition("running", "succeeded")).toBe(true);
    expect(canTransition("running", "retry_wait")).toBe(true);
    expect(canTransition("succeeded", "running")).toBe(false);
    expect(canTransition("cancelled", "queued")).toBe(false);
    expect(canTransition("retry_wait", "queued")).toBe(true);
  });

  it("treats failed and quota-exhausted tasks as terminal until requeued", () => {
    expect(isTerminal("succeeded")).toBe(true);
    expect(isTerminal("cancelled")).toBe(true);
    expect(isTerminal("failed")).toBe(true);
    expect(isTerminal("quota_exhausted")).toBe(true);
    expect(isTerminal("pending")).toBe(false);
    expect(isTerminal("queued")).toBe(false);
    expect(isTerminal("running")).toBe(false);
    expect(isTerminal("retry_wait")).toBe(false);
  });

  it("classifies errors and retries only recoverable ones", () => {
    expect(classifyAgentError({ httpStatus: 429 })).toBe("rate_limited");
    expect(classifyAgentError({ httpStatus: 401 })).toBe("authentication");
    expect(classifyAgentError({ httpStatus: 503 })).toBe("unavailable");
    expect(classifyAgentError({ httpStatus: 400 })).toBe("configuration");
    expect(isRetryable("rate_limited")).toBe(true);
    expect(isRetryable("unavailable")).toBe(true);
    expect(isRetryable("authentication")).toBe(false);
    expect(isRetryable("configuration")).toBe(false);
  });

  it("honors retry-after and caps exponential jitter", () => {
    expect(retryDelayMs(1, 1, { retryAfterSeconds: 7 })).toBe(7000);
    expect(retryDelayMs(3, 1, { baseMs: 1000 })).toBe(4000);
    expect(retryDelayMs(20, 1, { baseMs: 1000, maxMs: 60_000 })).toBe(60_000);
    expect(retryDelayMs(1, 0, { baseMs: 1000 })).toBe(500);
  });
});

describe("tool authorization", () => {
  const grants = [
    {
      tool: "evidence_ledger",
      capabilities: ["evidence.read"],
      autonomyLevel: "act_with_audit" as const,
      resourceScope: ["evidence:philippines"],
      allowedOperations: ["read"],
    },
  ];

  it("defaults to deny", () => {
    expect(
      authorizeToolInvocation(grants, {
        tool: "shell",
        capability: "execute",
        operation: "run",
        resource: "system:any",
        autonomyLevel: "act_with_audit",
      }),
    ).toMatchObject({ allowed: false });
  });

  it("requires every dimension to match", () => {
    const base = {
      tool: "evidence_ledger",
      capability: "evidence.read",
      operation: "read",
      resource: "evidence:philippines",
      autonomyLevel: "act_with_audit" as const,
    };
    expect(authorizeToolInvocation(grants, base)).toEqual({ allowed: true });
    expect(
      authorizeToolInvocation(grants, { ...base, resource: "evidence:other" }),
    ).toMatchObject({ allowed: false });
    expect(
      authorizeToolInvocation(grants, { ...base, operation: "write" }),
    ).toMatchObject({ allowed: false });
    expect(
      authorizeToolInvocation(grants, {
        ...base,
        autonomyLevel: "act_and_self_correct",
      }),
    ).toMatchObject({ allowed: false });
    expect(
      authorizeToolInvocation([{ ...grants[0], autonomyLevel: "restricted" }], {
        ...base,
        autonomyLevel: "restricted",
      }),
    ).toMatchObject({ allowed: false });
  });
});

describe("usage limits", () => {
  const limits = {
    maxTokensPerRequest: 4096,
    maxOutputTokens: 2048,
    maxRequestsPerTask: 3,
    maxRequestsPerDay: 100,
    maxTokensPerDay: 200_000,
    maxConcurrentCalls: 1,
  };
  const usage = {
    requestsForTask: 0,
    requestsToday: 0,
    tokensToday: 0,
    concurrentCalls: 0,
  };

  it("allows work below every ceiling", () => {
    expect(
      evaluateUsageLimits(limits, usage, { tokens: 3000, outputTokens: 1000 }),
    ).toEqual({ allowed: true });
  });

  it("stops at each configured ceiling", () => {
    expect(
      evaluateUsageLimits(
        limits,
        { ...usage, concurrentCalls: 1 },
        { tokens: 10 },
      ),
    ).toMatchObject({ allowed: false });
    expect(
      evaluateUsageLimits(
        limits,
        { ...usage, requestsForTask: 3 },
        { tokens: 10 },
      ),
    ).toMatchObject({ allowed: false });
    expect(
      evaluateUsageLimits(
        limits,
        { ...usage, requestsToday: 100 },
        { tokens: 10 },
      ),
    ).toMatchObject({ allowed: false });
    expect(
      evaluateUsageLimits(
        limits,
        { ...usage, tokensToday: 199_000 },
        { tokens: 2000 },
      ),
    ).toMatchObject({ allowed: false });
    expect(evaluateUsageLimits(limits, usage, { tokens: 5000 })).toMatchObject({
      allowed: false,
    });
    expect(
      evaluateUsageLimits(limits, usage, { tokens: 10, outputTokens: 3000 }),
    ).toMatchObject({ allowed: false });
  });
});
