import { describe, expect, it } from "vitest";
import {
  nearDuplicateScore,
  normalizeGroupingTitle,
} from "@/modules/stories/grouping";

describe("story grouping helpers", () => {
  it("normalizes editorial stop words and punctuation", () => {
    expect(normalizeGroupingTitle("The Metro: Fare policy!")).toBe(
      "metro fare policy",
    );
  });

  it("returns a bounded similarity score", () => {
    expect(
      nearDuplicateScore(
        "Metro transport fare policy under review",
        "Metro transport fare policy approved for review",
      ),
    ).toBeGreaterThan(0);
  });
});
