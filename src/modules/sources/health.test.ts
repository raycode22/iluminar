import { describe, expect, it } from "vitest";
import { sourceHealthState } from "@/modules/sources/health";

const base = {
  endpointRegistered: true,
  feedVerificationStatus: "live_verified",
  active: true,
  latestRunStatus: "succeeded",
  latestRunErrorCode: null,
  lastSuccessfulAt: new Date("2026-12-19T07:00:00.000Z"),
  now: new Date("2026-12-19T08:00:00.000Z"),
};

describe("source health states", () => {
  it("distinguishes unavailable, unverified, inactive, failed, stale, and healthy", () => {
    expect(sourceHealthState({ ...base, endpointRegistered: false })).toBe(
      "unavailable",
    );
    expect(
      sourceHealthState({ ...base, feedVerificationStatus: "not_checked" }),
    ).toBe("unverified");
    expect(sourceHealthState({ ...base, active: false })).toBe("inactive");
    expect(
      sourceHealthState({
        ...base,
        latestRunStatus: "failed",
        latestRunErrorCode: "PROVIDER_HTTP_ERROR",
      }),
    ).toBe("failed");
    expect(sourceHealthState({ ...base, lastSuccessfulAt: null })).toBe(
      "stale",
    );
    expect(
      sourceHealthState({
        ...base,
        lastSuccessfulAt: new Date("2026-12-10T00:00:00.000Z"),
      }),
    ).toBe("stale");
    expect(sourceHealthState(base)).toBe("healthy");
  });
});
