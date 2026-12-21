import { describe, expect, it } from "vitest";
import {
  evidenceKindsByReason,
  maximumResearchPriorityScore,
  planResearchQueue,
  researchPriorityBand,
  researchReasonWeights,
  requiredEvidenceKindValues,
  staleVerificationWindowDays,
  summarizeResearchQueue,
  type PlannerEntityRow,
  type PlannerEndpointRow,
  type PlannerOrientationAssessmentRow,
  type PlannerRelationshipRow,
  type PlannerResearchFindingRow,
  type ResearchPlannerRows,
  type ResearchQueueItem,
} from "@/modules/research/planner";

const now = new Date("2026-12-21T00:00:00.000Z");
const longAgo = new Date("2025-01-01T00:00:00.000Z");

function entity(
  overrides: Partial<PlannerEntityRow> & { id: string },
): PlannerEntityRow {
  return {
    name: `Publisher ${overrides.id}`,
    aliases: [],
    entityType: "publisher",
    identityRole: "publisher",
    status: "active",
    canonicalDomain: null,
    updatedAt: now,
    metadata: {},
    ...overrides,
  };
}

function rows(
  overrides: Partial<ResearchPlannerRows> = {},
): ResearchPlannerRows {
  return {
    entities: [],
    endpoints: [],
    directoryEntries: [],
    sourceRoles: [],
    relationships: [],
    orientationAssessments: [],
    researchFindings: [],
    ...overrides,
  };
}

function endpoint(
  overrides: Partial<PlannerEndpointRow> & { ownerEntityId: string },
): PlannerEndpointRow {
  return {
    id: `endpoint-${overrides.ownerEntityId}`,
    platform: "web",
    endpointType: "rss_atom",
    feedVerificationStatus: "live_verified",
    status: "active",
    deactivatedAt: null,
    feedLastCheckedAt: now,
    feedLastSuccessfulAt: now,
    ...overrides,
  };
}

function relationship(
  overrides: Partial<PlannerRelationshipRow> & {
    id: string;
    subjectEntityId: string;
    relatedEntityId: string;
  },
): PlannerRelationshipRow {
  return {
    relatedEntityName: null,
    relationshipType: "parent_organization",
    status: "verified",
    evidenceStatus: "resolved",
    reviewStatus: "reviewed",
    createdAt: longAgo,
    ...overrides,
  };
}

function assessment(
  overrides: Partial<PlannerOrientationAssessmentRow> & {
    subjectEntityId: string;
  },
): PlannerOrientationAssessmentRow {
  return {
    id: `assessment-${overrides.subjectEntityId}`,
    category: "mixed_issue_dependent",
    state: "category_assigned",
    reviewStatus: "reviewed",
    assessedAt: now,
    ...overrides,
  };
}

function finding(
  overrides: Partial<PlannerResearchFindingRow> & {
    id: string;
    subjectEntityId: string;
  },
): PlannerResearchFindingRow {
  return {
    findingType: "ownership",
    status: "verified",
    supersedesId: null,
    ...overrides,
  };
}

function kinds(item: ResearchQueueItem): string[] {
  return item.reasons.map((reason) => reason.kind);
}

function completeEntity(
  id: string,
  name: string,
): {
  entity: PlannerEntityRow;
  settings: Partial<ResearchPlannerRows>;
} {
  return {
    entity: entity({ id, name, canonicalDomain: `${id}.example` }),
    settings: {
      directoryEntries: [
        { entityId: id, displayName: name, websiteUrl: null, sourceType: null },
      ],
      relationships: [
        relationship({
          id: `relationship-${id}`,
          subjectEntityId: id,
          relatedEntityId: `related-${id}`,
          status: "verified",
        }),
      ],
      orientationAssessments: [assessment({ subjectEntityId: id })],
    },
  };
}

describe("research planner priority", () => {
  it("orders by the documented deterministic weights", () => {
    const partialEntity = entity({
      id: "partial",
      name: "Partial Publisher",
      canonicalDomain: "partial.example",
    });
    const complete = completeEntity("complete", "Complete Publisher");
    const items = planResearchQueue(
      rows({
        entities: [
          entity({ id: "bare", name: "Bare Publisher" }),
          partialEntity,
          complete.entity,
        ],
        directoryEntries: [
          {
            entityId: "partial",
            displayName: "Partial Publisher",
            websiteUrl: null,
            sourceType: null,
          },
          ...(complete.settings.directoryEntries ?? []),
        ],
        relationships: [...(complete.settings.relationships ?? [])],
        orientationAssessments: [
          ...(complete.settings.orientationAssessments ?? []),
        ],
      }),
      { now },
    );
    expect(items.map((item) => item.subjectName)).toEqual([
      "Bare Publisher",
      "Partial Publisher",
      "Complete Publisher",
    ]);
    expect(items.map((item) => item.priorityScore)).toEqual([
      researchReasonWeights.missing_canonical_domain +
        researchReasonWeights.unverified_identity +
        researchReasonWeights.unknown_ownership +
        researchReasonWeights.missing_orientation_assessment,
      researchReasonWeights.unknown_ownership +
        researchReasonWeights.missing_orientation_assessment,
      0,
    ]);
    expect(items.map((item) => item.priorityBand)).toEqual([
      "high",
      "medium",
      "low",
    ]);
  });

  it("maps scores to the documented bands", () => {
    expect(researchPriorityBand(60)).toBe("high");
    expect(researchPriorityBand(59)).toBe("medium");
    expect(researchPriorityBand(30)).toBe("medium");
    expect(researchPriorityBand(29)).toBe("low");
  });

  it("caps the priority score at the documented maximum", () => {
    const item = planResearchQueue(
      rows({
        entities: [entity({ id: "gaps", name: "Gap Publisher" })],
        endpoints: [
          endpoint({
            ownerEntityId: "gaps",
            feedLastCheckedAt: longAgo,
            feedLastSuccessfulAt: longAgo,
          }),
        ],
        directoryEntries: [
          {
            entityId: "gaps",
            displayName: "Different Attribution Name",
            websiteUrl: null,
            sourceType: null,
          },
        ],
        relationships: [
          relationship({
            id: "relationship-gaps",
            subjectEntityId: "gaps",
            relatedEntityId: "parent-gaps",
            status: "attributed",
            evidenceStatus: "unresolved",
          }),
        ],
      }),
      { now },
    )[0];
    expect(item.priorityScore).toBe(maximumResearchPriorityScore);
  });
});

describe("research planner findings", () => {
  it("lowers priority from existing findings and counts only head revisions", () => {
    const items = planResearchQueue(
      rows({
        entities: [
          entity({ id: "none", name: "No Findings Publisher" }),
          entity({ id: "verified", name: "Verified Findings Publisher" }),
          entity({ id: "superseded", name: "Superseded Findings Publisher" }),
        ],
        researchFindings: [
          finding({ id: "finding-verified", subjectEntityId: "verified" }),
          finding({
            id: "finding-old",
            subjectEntityId: "superseded",
            status: "verified",
          }),
          finding({
            id: "finding-new",
            subjectEntityId: "superseded",
            status: "proposed",
            supersedesId: "finding-old",
          }),
        ],
      }),
      { now },
    );
    const byName = new Map(items.map((item) => [item.subjectName, item]));
    const none = byName.get("No Findings Publisher")!;
    const verified = byName.get("Verified Findings Publisher")!;
    const superseded = byName.get("Superseded Findings Publisher")!;
    expect(verified.priorityScore).toBe(none.priorityScore - 10);
    expect(superseded.priorityScore).toBe(none.priorityScore - 2);
    expect(verified.existingFindings).toMatchObject({
      total: 1,
      verified: 1,
      open: 0,
      rejected: 0,
      creditApplied: 10,
      byType: { ownership: 1 },
      byStatus: { verified: 1 },
    });
    expect(superseded.existingFindings).toMatchObject({
      total: 1,
      verified: 0,
      open: 1,
      creditApplied: 2,
    });
  });

  it("caps finding credit at the documented maximum", () => {
    const item = planResearchQueue(
      rows({
        entities: [entity({ id: "many", name: "Many Findings Publisher" })],
        researchFindings: ["a", "b", "c", "d"].map((suffix) =>
          finding({
            id: `finding-${suffix}`,
            subjectEntityId: "many",
          }),
        ),
      }),
      { now },
    )[0];
    expect(item.existingFindings.creditApplied).toBe(30);
  });
});

describe("research planner reasons", () => {
  it("cites each observed gap and its evidence kinds", () => {
    const item = planResearchQueue(
      rows({
        entities: [entity({ id: "gaps", name: "Gap Publisher" })],
        endpoints: [
          endpoint({
            ownerEntityId: "gaps",
            feedLastCheckedAt: longAgo,
            feedLastSuccessfulAt: longAgo,
          }),
        ],
        directoryEntries: [
          {
            entityId: "gaps",
            displayName: "Different Attribution Name",
            websiteUrl: null,
            sourceType: null,
          },
        ],
        relationships: [
          relationship({
            id: "relationship-gaps",
            subjectEntityId: "gaps",
            relatedEntityId: "parent-gaps",
            status: "attributed",
            evidenceStatus: "unresolved",
          }),
        ],
      }),
      { now },
    )[0];
    expect(kinds(item)).toEqual([
      "missing_canonical_domain",
      "unverified_identity",
      "unknown_ownership",
      "missing_orientation_assessment",
      "stale_verification",
      "unverified_parent_relationship",
      "conflicting_attribution_names",
    ]);
    for (const current of item.reasons) {
      expect(current.observed.length).toBeGreaterThan(0);
      expect(current.evidenceKinds).toEqual(
        evidenceKindsByReason[current.kind],
      );
    }
    expect(item.requiredEvidenceKinds).toEqual(
      requiredEvidenceKindValues.filter((kind) =>
        item.reasons.some((current) => current.evidenceKinds.includes(kind)),
      ),
    );
    expect(
      item.reasons.find((current) => current.kind === "stale_verification")
        ?.observed,
    ).toContain(`${staleVerificationWindowDays} days`);
  });

  it("does not infer ownership from non-ownership relationships", () => {
    const item = planResearchQueue(
      rows({
        entities: [entity({ id: "source", name: "Source Publisher" })],
        relationships: [
          relationship({
            id: "syndication",
            subjectEntityId: "source",
            relatedEntityId: "wire",
            relationshipType: "syndication_relationship",
            status: "verified",
          }),
        ],
      }),
      { now },
    )[0];
    expect(kinds(item)).toContain("unknown_ownership");
    expect(
      item.reasons.find((current) => current.kind === "unknown_ownership")
        ?.observed,
    ).toBe(
      "no entity_relationships row with an ownership/control type references this entity",
    );
    expect(kinds(item)).not.toContain("unverified_parent_relationship");
  });

  it("keeps attributed parent relationships unverified, never confirmed", () => {
    const item = planResearchQueue(
      rows({
        entities: [entity({ id: "source", name: "Source Publisher" })],
        relationships: [
          relationship({
            id: "attributed-parent",
            subjectEntityId: "source",
            relatedEntityId: "parent",
            status: "attributed",
            evidenceStatus: "unresolved",
          }),
        ],
      }),
      { now },
    )[0];
    const observed = item.reasons.find(
      (current) => current.kind === "unverified_parent_relationship",
    )?.observed;
    expect(observed).toContain("status 'attributed'");
    expect(observed).toContain("evidence 'unresolved'");
    expect(observed).not.toContain("status 'verified'");
  });

  it("flags a directory name that conflicts with the registered names", () => {
    const item = planResearchQueue(
      rows({
        entities: [
          entity({
            id: "source",
            name: "Registered Publisher",
            canonicalDomain: "registered.example",
          }),
        ],
        directoryEntries: [
          {
            entityId: "source",
            displayName: "Other Attribution",
            websiteUrl: null,
            sourceType: null,
          },
        ],
      }),
      { now },
    )[0];
    const conflict = item.reasons.find(
      (current) => current.kind === "conflicting_attribution_names",
    );
    expect(conflict?.observed).toContain("Registered Publisher");
    expect(conflict?.observed).toContain("Other Attribution");
  });

  it("treats an open orientation assessment as present", () => {
    const item = planResearchQueue(
      rows({
        entities: [entity({ id: "source", name: "Source Publisher" })],
        orientationAssessments: [
          assessment({
            subjectEntityId: "source",
            state: "unclassified",
            category: null,
          }),
        ],
      }),
      { now },
    )[0];
    expect(kinds(item)).not.toContain("missing_orientation_assessment");
  });

  it("does not count a superseded orientation assessment", () => {
    const item = planResearchQueue(
      rows({
        entities: [entity({ id: "source", name: "Source Publisher" })],
        orientationAssessments: [
          assessment({
            subjectEntityId: "source",
            reviewStatus: "superseded",
          }),
        ],
      }),
      { now },
    )[0];
    expect(kinds(item)).toContain("missing_orientation_assessment");
  });
});

describe("research planner scope and bounds", () => {
  const entities = [
    entity({ id: "a", name: "Alpha Publisher" }),
    entity({ id: "b", name: "Beta Publisher" }),
    entity({ id: "c", name: "Gamma Publisher" }),
  ];

  it("applies the limit and defaults to 50", () => {
    expect(planResearchQueue(rows({ entities }), { now })).toHaveLength(3);
    expect(
      planResearchQueue(rows({ entities }), { now, limit: 1 }),
    ).toHaveLength(1);
    expect(
      planResearchQueue(rows({ entities }), { now, limit: 2 }),
    ).toHaveLength(2);
    expect(() =>
      planResearchQueue(rows({ entities }), { now, limit: 0 }),
    ).toThrow();
    expect(() =>
      planResearchQueue(rows({ entities }), { now, limit: 201 }),
    ).toThrow();
  });

  it("filters explicitly by subject entity", () => {
    const subjectEntityId = "00000000-0000-4000-8000-00000000000b";
    const scoped = planResearchQueue(
      rows({
        entities: entities.map((current) =>
          current.id === "b" ? { ...current, id: subjectEntityId } : current,
        ),
      }),
      { now, subjectEntityId },
    );
    expect(scoped.map((item) => item.subjectEntityId)).toEqual([
      subjectEntityId,
    ]);
    expect(
      planResearchQueue(rows({ entities }), {
        now,
        subjectEntityId: "00000000-0000-4000-8000-0000000000ff",
      }),
    ).toEqual([]);
  });

  it("excludes API provider channels and bare organizations", () => {
    const items = planResearchQueue(
      rows({
        entities: [
          entity({
            id: "provider",
            name: "API provider: Example",
            entityType: "company",
            metadata: { apiProvider: true },
          }),
          entity({
            id: "related",
            name: "Bare Related Organization",
            entityType: "organization",
          }),
          entity({
            id: "directory",
            name: "Directory Publisher",
            entityType: "organization",
          }),
        ],
        directoryEntries: [
          {
            entityId: "directory",
            displayName: "Directory Publisher",
            websiteUrl: "https://directory.example",
            sourceType: "news",
          },
        ],
      }),
      { now },
    );
    expect(items.map((item) => item.subjectName)).toEqual([
      "Directory Publisher",
    ]);
  });

  it("returns an honest empty queue for an empty registry", () => {
    const items = planResearchQueue(rows(), { now });
    expect(items).toEqual([]);
    const summary = summarizeResearchQueue(items);
    expect(summary.heuristic).toBe(true);
    expect(summary.totalItems).toBe(0);
    expect(summary.byPriorityBand).toEqual({ high: 0, medium: 0, low: 0 });
    expect(Object.values(summary.byReason).every((count) => count === 0)).toBe(
      true,
    );
    expect(summary.disclosure).toContain(
      "does not show that no research is needed",
    );
    expect(summary.disclosure).toContain("planning heuristic");
  });

  it("summarizes counts by reason and band", () => {
    const items = planResearchQueue(
      rows({
        entities: [
          entity({ id: "a", name: "Alpha Publisher" }),
          completeEntity("complete", "Complete Publisher").entity,
        ],
        directoryEntries: [
          {
            entityId: "complete",
            displayName: "Complete Publisher",
            websiteUrl: null,
            sourceType: null,
          },
        ],
        relationships: [
          relationship({
            id: "ownership-complete",
            subjectEntityId: "complete",
            relatedEntityId: "related-complete",
          }),
        ],
        orientationAssessments: [assessment({ subjectEntityId: "complete" })],
        researchFindings: [finding({ id: "finding-a", subjectEntityId: "a" })],
      }),
      { now },
    );
    const summary = summarizeResearchQueue(items);
    expect(summary.totalItems).toBe(2);
    expect(summary.byPriorityBand.high).toBe(1);
    expect(summary.byPriorityBand.low).toBe(1);
    expect(summary.byReason.missing_canonical_domain).toBe(1);
    expect(summary.itemsWithExistingFindings).toBe(1);
    expect(summary.heuristic).toBe(true);
  });
});
