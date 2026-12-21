import { describe, expect, it } from "vitest";
import {
  classifySourceCoverage,
  summarizeSourceCoverage,
  type SourceCoverageEntry,
} from "@/modules/source-operations/coverage-rules";

const now = new Date("2026-12-21T00:00:00.000Z");

function entry(
  overrides: Partial<SourceCoverageEntry> & { endpointId: string },
): SourceCoverageEntry {
  return {
    publisherName: `Publisher ${overrides.endpointId}`,
    feedUrl: `https://${overrides.endpointId}.example/feed.xml`,
    feedVerificationStatus: "live_verified",
    authorizationStatus: "authorized_metadata",
    approvalStatus: "approved",
    authorizationExpiresAt: null,
    activationStatus: "active",
    recordsInWindow: 1,
    attributionConflicts: 0,
    lastFeedCheckedAt: now,
    lastFeedSuccessAt: now,
    feedError: null,
    lastRun: {
      startedAt: now,
      status: "succeeded",
      errorCode: null,
      errorMessage: null,
    },
    now,
    ...overrides,
  };
}

describe("source coverage denominators", () => {
  it("keeps eligible sources with no records in the operational denominator", () => {
    const summary = summarizeSourceCoverage([
      entry({ endpointId: "with-records" }),
      entry({ endpointId: "no-records", recordsInWindow: 0 }),
      entry({
        endpointId: "not-verified",
        feedVerificationStatus: "invalid_feed",
        recordsInWindow: 5,
      }),
    ]);
    expect(summary.totals).toMatchObject({
      registeredSources: 3,
      eligibleSources: 2,
      operationalSources: 1,
      eligibleNotOperational: 1,
      notEligible: 1,
      operationalRate: 0.5,
    });
  });

  it("does not drop a failed eligible source from the denominator", () => {
    const source = classifySourceCoverage(
      entry({
        endpointId: "failed",
        recordsInWindow: 0,
        lastRun: {
          startedAt: now,
          status: "failed",
          errorCode: "PROVIDER_HTTP_ERROR",
          errorMessage: "Provider returned HTTP 503",
        },
      }),
    );
    expect(source.eligible).toBe(true);
    expect(source.operational).toBe(false);
    expect(source.blockers).toContain("ingestion_failed:PROVIDER_HTTP_ERROR");
    const summary = summarizeSourceCoverage([
      entry({ endpointId: "healthy" }),
      entry({ endpointId: "failed", recordsInWindow: 0 }),
    ]);
    expect(summary.totals.eligibleSources).toBe(2);
    expect(summary.totals.operationalRate).toBe(0.5);
  });

  it("reports attribution conflicts and exact blockers for unavailable sources", () => {
    const summary = summarizeSourceCoverage([
      entry({
        endpointId: "conflicted",
        recordsInWindow: 0,
        attributionConflicts: 2,
      }),
      entry({
        endpointId: "unauthorized",
        authorizationStatus: "restricted",
        approvalStatus: "rejected",
        activationStatus: "inactive",
        recordsInWindow: 0,
      }),
    ]);
    expect(summary.totals.operationalSources).toBe(0);
    expect(summary.unavailable).toHaveLength(2);
    const conflicted = summary.unavailable.find(
      (source) => source.endpointId === "conflicted",
    );
    expect(conflicted?.blockers).toContain("attribution_conflicts:2");
    const unauthorized = summary.unavailable.find(
      (source) => source.endpointId === "unauthorized",
    );
    expect(unauthorized?.blockers).toEqual(
      expect.arrayContaining([
        "authorization:restricted",
        "activation:inactive",
        "no_records_in_window",
      ]),
    );
  });
});
