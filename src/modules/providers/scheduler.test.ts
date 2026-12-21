import { describe, expect, it } from "vitest";
import {
  backoffWithJitter,
  circuitForAttempt,
  classifyProviderFailure,
  nextCircuit,
  providerBlockReason,
  type ProviderRuntimeState,
} from "@/modules/providers/scheduler";

const base: ProviderRuntimeState = {
  providerKey: "newsapi_org",
  enabled: true,
  eligibility: "development_only",
  circuitState: "closed",
  consecutiveFailures: 0,
  cooldownUntil: null,
  remainingQuota: 50,
  quotaLimit: 100,
};

describe("provider rotation and circuit breakers", () => {
  it("rotates on rate limits, quota exhaustion, outages, and open circuits", () => {
    expect(classifyProviderFailure({ httpStatus: 429 })).toBe("rotate");
    expect(classifyProviderFailure({ errorCode: "QUOTA_EXHAUSTED" })).toBe(
      "rotate",
    );
    expect(classifyProviderFailure({ httpStatus: 503 })).toBe("rotate");
    expect(classifyProviderFailure({ errorCode: "CIRCUIT_OPEN" })).toBe(
      "rotate",
    );
    expect(classifyProviderFailure({ httpStatus: 408 })).toBe("rotate");
  });

  it("does not rotate on authentication, malformed requests, or invalid responses", () => {
    expect(classifyProviderFailure({ httpStatus: 401 })).toBe("fatal");
    expect(classifyProviderFailure({ httpStatus: 403 })).toBe("fatal");
    expect(classifyProviderFailure({ httpStatus: 400 })).toBe("fatal");
    expect(
      classifyProviderFailure({ errorCode: "INVALID_PROVIDER_RESPONSE" }),
    ).toBe("fatal");
  });

  it("blocks disabled, non-production-eligible, open, and exhausted providers", () => {
    expect(providerBlockReason({ ...base, enabled: false })).toBe("disabled");
    expect(providerBlockReason(base, new Date(), { production: true })).toBe(
      "disabled",
    );
    expect(providerBlockReason({ ...base, circuitState: "open" })).toBe(
      "circuit_open",
    );
    expect(providerBlockReason({ ...base, remainingQuota: 0 })).toBe(
      "quota_exhausted",
    );
    expect(providerBlockReason({ ...base, remainingQuota: 5 })).toBe(
      "quota_reserved",
    );
    expect(providerBlockReason(base)).toBeNull();
  });

  it("does not keep blocking after the reported quota reset", () => {
    const now = new Date("2026-12-19T10:00:00Z");
    expect(
      providerBlockReason(
        {
          ...base,
          remainingQuota: 0,
          quotaResetAt: new Date("2026-12-19T09:00:00Z"),
        },
        now,
      ),
    ).toBeNull();
    expect(
      providerBlockReason(
        {
          ...base,
          remainingQuota: 0,
          quotaResetAt: new Date("2026-12-19T11:00:00Z"),
        },
        now,
      ),
    ).toBe("quota_exhausted");
  });

  it("opens at the threshold and recovers through half-open", () => {
    let state = base;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      state = nextCircuit(state, "failure", new Date("2026-12-19T00:00:00Z"));
    }
    expect(state.circuitState).toBe("open");
    expect(state.cooldownUntil).not.toBeNull();
    expect(circuitForAttempt(state, new Date("2026-12-19T00:02:00Z"))).toBe(
      "half_open",
    );
    expect(
      nextCircuit(state, "success", new Date("2026-12-19T00:02:00Z"))
        .circuitState,
    ).toBe("closed");
  });

  it("backs off exponentially with jitter and a cap", () => {
    expect(backoffWithJitter(1, 1, { baseMs: 1000 })).toBe(1000);
    expect(backoffWithJitter(3, 1, { baseMs: 1000 })).toBe(4000);
    expect(backoffWithJitter(20, 1, { baseMs: 1000, maxMs: 60_000 })).toBe(
      60_000,
    );
    expect(backoffWithJitter(2, 0, { baseMs: 1000 })).toBe(1000);
  });
});
