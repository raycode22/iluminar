import { describe, expect, it } from "vitest";
import {
  isOwnershipRelationship,
  resolvePublisherGroups,
  summarizePublisherIndependence,
  type PublisherRelationship,
} from "@/modules/sources/independence";

const now = new Date("2026-12-19T00:00:00.000Z");
const publishers = [
  { entityId: "a", name: "Outlet A" },
  { entityId: "b", name: "Outlet B" },
  { entityId: "c", name: "Outlet C" },
  { entityId: "d", name: "Outlet D" },
];

function relationship(
  overrides: Partial<PublisherRelationship>,
): PublisherRelationship {
  return {
    id: crypto.randomUUID(),
    subjectEntityId: "a",
    relatedEntityId: "b",
    relationshipType: "parent_organization",
    status: "verified",
    validFrom: null,
    validTo: null,
    ...overrides,
  };
}

describe("publisher independence", () => {
  it("collapses outlets with a verified shared owner into one group", () => {
    const summary = summarizePublisherIndependence(
      publishers,
      [
        relationship({ subjectEntityId: "a", relatedEntityId: "b" }),
        relationship({ subjectEntityId: "b", relatedEntityId: "c" }),
      ],
      now,
    );
    expect(summary.uniquePublishers).toBe(4);
    expect(summary.parentGroups).toBe(2);
    expect(summary.documentedOwnershipGroups).toBe(1);
    expect(summary.confirmedIndependentPublishers).toBe(0);
    expect(summary.unknownOwnershipPublishers).toBe(1);
    expect(summary.multiOutletGroups).toHaveLength(1);
    expect(summary.multiOutletGroups[0].members.sort()).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("does not collapse syndication or licensing relationships", () => {
    expect(isOwnershipRelationship("syndication_relationship")).toBe(false);
    expect(isOwnershipRelationship("licensing_relationship")).toBe(false);
    const summary = summarizePublisherIndependence(
      publishers,
      [
        relationship({ relationshipType: "syndication_relationship" }),
        relationship({ relationshipType: "broadcast_affiliation" }),
      ],
      now,
    );
    expect(summary.parentGroups).toBe(4);
    expect(summary.confirmedIndependentPublishers).toBe(0);
    expect(summary.unknownOwnershipPublishers).toBe(4);
  });

  it("ignores unverified, expired, or future relationships", () => {
    const summary = summarizePublisherIndependence(
      publishers,
      [
        relationship({ status: "alleged" }),
        relationship({
          validTo: new Date("2025-01-01T00:00:00.000Z"),
        }),
        relationship({
          validFrom: new Date("2027-01-01T00:00:00.000Z"),
        }),
      ],
      now,
    );
    expect(summary.parentGroups).toBe(4);
    expect(summary.unknownOwnershipPublishers).toBe(4);
  });

  it("counts independence only when it is explicitly asserted", () => {
    const summary = summarizePublisherIndependence(
      publishers,
      [
        relationship({
          subjectEntityId: "d",
          relatedEntityId: "d",
          relationshipType: "independent_organization",
        }),
      ],
      now,
    );
    expect(summary.confirmedIndependentPublishers).toBe(1);
    expect(summary.unknownOwnershipPublishers).toBe(3);
  });

  it("is stable under relationship direction and cycles", () => {
    const { groupByEntity } = resolvePublisherGroups(
      publishers,
      [
        relationship({ subjectEntityId: "b", relatedEntityId: "a" }),
        relationship({ subjectEntityId: "c", relatedEntityId: "b" }),
        relationship({ subjectEntityId: "a", relatedEntityId: "c" }),
      ],
      now,
    );
    expect(
      new Set([
        groupByEntity.get("a"),
        groupByEntity.get("b"),
        groupByEntity.get("c"),
      ]).size,
    ).toBe(1);
    expect(groupByEntity.get("d")).toBe("d");
  });
});
