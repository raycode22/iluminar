import { describe, expect, it } from "vitest";
import { calculateObservedCoverage } from "@/domain/coverage";

describe("calculateObservedCoverage", () => {
  it("keeps unclassified items separate", () => {
    const result = calculateObservedCoverage([
      { category: "institutional_corporate" },
      { category: "institutional_corporate" },
      { category: "unclassified" },
    ]);

    expect(result.denominator).toBe(3);
    expect(result.counts.unclassified).toBe(1);
    expect(result.percentages?.institutional_corporate).toBeCloseTo(66.666, 2);
  });

  it("does not divide an empty sample", () => {
    const result = calculateObservedCoverage([]);

    expect(result.denominator).toBe(0);
    expect(result.percentages).toBeNull();
    expect(result.lowSample).toBeNull();
  });
});
