import { describe, expect, it } from "vitest";
import {
  isIndependentNewsroomCoverage,
  suggestSourceRoles,
  type SourceRoleAssignment,
} from "@/modules/sources/taxonomy";

describe("suggestSourceRoles", () => {
  it("supports multiple overlapping roles without making editorial assessments", () => {
    expect(suggestSourceRoles("Regional / investigative")).toEqual([
      "regional_local_publisher",
      "investigative_organization",
    ]);
    expect(suggestSourceRoles("Investigative / fact-check")).toEqual([
      "investigative_organization",
      "fact_checking_organization",
    ]);
    expect(suggestSourceRoles("Unknown source type")).toEqual([
      "other_unclassified",
    ]);
  });
});

describe("isIndependentNewsroomCoverage", () => {
  const reviewedPublisher: SourceRoleAssignment[] = [
    { role: "news_publisher", reviewStatus: "reviewed" },
  ];

  it("requires a reviewed newsroom role and journalistic reporting", () => {
    expect(
      isIndependentNewsroomCoverage({
        sourceRoles: reviewedPublisher,
        contentRole: "journalism_reporting",
      }),
    ).toBe(true);
    expect(
      isIndependentNewsroomCoverage({
        sourceRoles: [{ role: "news_publisher", reviewStatus: "suggested" }],
        contentRole: "journalism_reporting",
      }),
    ).toBe(false);
  });

  it("counts synthetic fixture roles without labeling them human-reviewed", () => {
    expect(
      isIndependentNewsroomCoverage({
        sourceRoles: [
          { role: "news_publisher", reviewStatus: "synthetic_fixture" },
        ],
        contentRole: "journalism_reporting",
      }),
    ).toBe(true);
    expect(
      isIndependentNewsroomCoverage({
        sourceRoles: [
          { role: "news_publisher", reviewStatus: "synthetic_fixture" },
        ],
        contentRole: "commentary_opinion",
      }),
    ).toBe(false);
  });

  it("excludes government primary information and aggregator content", () => {
    expect(
      isIndependentNewsroomCoverage({
        sourceRoles: [
          {
            role: "official_data_public_information_agency",
            reviewStatus: "reviewed",
          },
        ],
        contentRole: "official_statistical_release",
      }),
    ).toBe(false);
    expect(
      isIndependentNewsroomCoverage({
        sourceRoles: [
          {
            role: "government_communications_agency",
            reviewStatus: "reviewed",
          },
          { role: "news_publisher", reviewStatus: "reviewed" },
        ],
        contentRole: "journalism_reporting",
      }),
    ).toBe(false);
    expect(
      isIndependentNewsroomCoverage({
        sourceRoles: [{ role: "news_aggregator", reviewStatus: "reviewed" }],
        contentRole: "aggregated_republished_content",
      }),
    ).toBe(false);
  });
});
