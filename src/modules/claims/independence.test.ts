import { describe, expect, it } from "vitest";
import {
  classifyEvidenceIndependence,
  deriveClaimUncertainty,
  type EvidenceIndependenceItem,
} from "@/modules/claims/independence";

function item(
  overrides: Partial<EvidenceIndependenceItem> & { id: string },
): EvidenceIndependenceItem {
  return {
    sourceUrl: `https://${overrides.id}.example/story`,
    ...overrides,
  };
}

describe("evidence independence classification", () => {
  it("groups references by shared source entity and URL host", () => {
    const result = classifyEvidenceIndependence({
      evidenceItems: [
        item({
          id: "a",
          sourceUrl: "https://news.example.com/one",
          sourceEntityId: "entity-1",
        }),
        item({
          id: "b",
          sourceUrl: "https://other.example.org/two",
          sourceEntityId: "entity-1",
        }),
        item({ id: "c", sourceUrl: "https://news.example.com/three" }),
      ],
    });

    expect(
      Object.fromEntries(
        result.entries.map((entry) => [entry.evidenceItemId, entry.label]),
      ),
    ).toEqual({
      a: "same_publisher",
      b: "same_publisher",
      c: "same_domain",
    });
    expect(result.summary.counts).toMatchObject({
      independent: 0,
      same_publisher: 2,
      same_domain: 1,
      likely_syndicated: 0,
      unknown: 0,
    });
    // a-b share an entity and a-c share a host, so all three are one group.
    expect(result.summary.distinctOriginGroups).toBe(1);
    expect(result.note).toContain("not verification");
  });

  it("treats different entities and hosts as independent origin groups", () => {
    const result = classifyEvidenceIndependence({
      evidenceItems: [
        item({
          id: "a",
          sourceUrl: "https://publisher-a.example/one",
          sourceEntityId: "entity-a",
        }),
        item({
          id: "b",
          sourceUrl: "https://publisher-b.example/two",
          sourceEntityId: "entity-b",
        }),
      ],
    });

    expect(result.entries.every((entry) => entry.label === "independent")).toBe(
      true,
    );
    expect(result.summary.distinctOriginGroups).toBe(2);
    expect(result.summary.unknownOriginCount).toBe(0);
  });

  it("detects a shared syndicated content fingerprint before entity or host", () => {
    const result = classifyEvidenceIndependence({
      evidenceItems: [
        item({
          id: "a",
          sourceUrl: "https://publisher-a.example/one",
          sourceEntityId: "entity-a",
          provenance: { contentFingerprint: "shared-fingerprint" },
        }),
        item({
          id: "b",
          sourceUrl: "https://publisher-b.example/two",
          sourceEntityId: "entity-b",
          syndicationFingerprint: "shared-fingerprint",
        }),
      ],
    });

    expect(result.entries.map((entry) => entry.label)).toEqual([
      "likely_syndicated",
      "likely_syndicated",
    ]);
    expect(result.summary.counts.likely_syndicated).toBe(2);
    expect(result.summary.distinctOriginGroups).toBe(1);
  });

  it("labels references without any origin identifier as unknown", () => {
    const result = classifyEvidenceIndependence({
      evidenceItems: [
        item({ id: "a", sourceUrl: "not a url" }),
        item({
          id: "b",
          sourceUrl: "https://known.example/story",
          sourceEntityId: "entity-b",
          independence: "primary_source",
          directness: "direct",
        }),
      ],
    });

    expect(result.entries[0]).toMatchObject({
      label: "unknown",
      urlHost: null,
      sourceEntityId: null,
    });
    expect(result.entries[1]).toMatchObject({
      label: "independent",
      recordedIndependence: "primary_source",
      recordedDirectness: "direct",
    });
    expect(result.summary.unknownOriginCount).toBe(1);
    expect(result.summary.distinctOriginGroups).toBe(1);
  });

  it("normalizes host case, www prefixes, and trailing dots", () => {
    const result = classifyEvidenceIndependence({
      evidenceItems: [
        item({ id: "a", sourceUrl: "https://WWW.Example.com/one" }),
        item({ id: "b", sourceUrl: "https://example.com./two" }),
      ],
    });

    expect(result.entries.map((entry) => entry.label)).toEqual([
      "same_domain",
      "same_domain",
    ]);
    expect(result.entries[0]?.urlHost).toBe("example.com");
  });

  it("handles an empty reference set", () => {
    const result = classifyEvidenceIndependence({ evidenceItems: [] });
    expect(result.entries).toEqual([]);
    expect(result.summary.total).toBe(0);
    expect(result.summary.distinctOriginGroups).toBe(0);
  });
});

describe("claim uncertainty rules", () => {
  const base = {
    evidenceCount: 3,
    distinctOriginGroups: 3,
    unknownOriginCount: 0,
    supportingCount: 2,
    contradictingCount: 0,
    qualifyingCount: 1,
    inconclusiveCount: 0,
    latestAssessmentOutcome: "supported" as const,
    latestAssessmentReviewStatus: "reviewed" as const,
  };

  it("is low only for multiple origins without contradiction or unresolved state", () => {
    expect(deriveClaimUncertainty(base)).toEqual({
      level: "low",
      reasons: [expect.stringContaining("Multiple origin groups")],
    });
  });

  it("never reports low for a single-origin set", () => {
    const result = deriveClaimUncertainty({
      ...base,
      distinctOriginGroups: 1,
    });
    expect(result.level).toBe("medium");
    expect(result.reasons.join(" ")).toContain("single origin");
  });

  it("reports high when supporting and contradicting evidence coexist", () => {
    const result = deriveClaimUncertainty({
      ...base,
      supportingCount: 2,
      contradictingCount: 1,
      latestAssessmentOutcome: "mixed",
    });
    expect(result.level).toBe("high");
    expect(result.reasons.join(" ")).toContain("contested");
  });

  it("reports high for no evidence and for all-unknown origins", () => {
    expect(
      deriveClaimUncertainty({
        ...base,
        evidenceCount: 0,
        distinctOriginGroups: 0,
        unknownOriginCount: 0,
        supportingCount: 0,
        qualifyingCount: 0,
        latestAssessmentOutcome: null,
        latestAssessmentReviewStatus: null,
      }).level,
    ).toBe("high");
    expect(
      deriveClaimUncertainty({
        ...base,
        unknownOriginCount: 3,
      }).level,
    ).toBe("high");
  });

  it("raises to medium for partial unknown origins, missing or unreviewed assessments, and unresolved outcomes", () => {
    expect(
      deriveClaimUncertainty({ ...base, unknownOriginCount: 1 }).level,
    ).toBe("medium");
    expect(
      deriveClaimUncertainty({
        ...base,
        latestAssessmentOutcome: null,
        latestAssessmentReviewStatus: null,
      }).level,
    ).toBe("medium");
    expect(
      deriveClaimUncertainty({
        ...base,
        latestAssessmentReviewStatus: "under_review",
      }).level,
    ).toBe("medium");
    expect(
      deriveClaimUncertainty({
        ...base,
        latestAssessmentOutcome: "insufficient_evidence",
      }).level,
    ).toBe("medium");
    expect(
      deriveClaimUncertainty({
        ...base,
        supportingCount: 0,
        contradictingCount: 2,
        latestAssessmentOutcome: "contradicted",
      }).level,
    ).toBe("medium");
  });

  it("reports high for a mixed latest outcome even without both relations", () => {
    const result = deriveClaimUncertainty({
      ...base,
      latestAssessmentOutcome: "mixed",
    });
    expect(result.level).toBe("high");
    expect(result.reasons.join(" ")).toContain("mixed");
  });
});
