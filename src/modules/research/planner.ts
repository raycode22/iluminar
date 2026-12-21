import { z } from "zod";
import {
  normalizePublisherDomain,
  normalizePublisherName,
} from "@/modules/sources/identity";
import { isOwnershipRelationship } from "@/modules/sources/independence";

/**
 * Deterministic evidence-research planner.
 *
 * The planner only turns observed registry gaps into an ordered research
 * queue. It never performs research, never writes findings, and never infers
 * ownership, identity, or editorial orientation. Every reason cites the field
 * or absence that produced it.
 */

export const researchReasonKinds = [
  "missing_canonical_domain",
  "unverified_identity",
  "unknown_ownership",
  "missing_orientation_assessment",
  "stale_verification",
  "unverified_parent_relationship",
  "conflicting_attribution_names",
] as const;

export type ResearchReasonKind = (typeof researchReasonKinds)[number];

export const requiredEvidenceKindValues = [
  "primary_ownership_filing",
  "corporate_registry",
  "publisher_disclosure",
  "reputable_secondary_report",
  "official_directory",
] as const;

export type RequiredEvidenceKind = (typeof requiredEvidenceKindValues)[number];

export const researchPriorityBands = ["high", "medium", "low"] as const;

export type ResearchPriorityBand = (typeof researchPriorityBands)[number];

/**
 * Fixed, documented weights. They express research urgency for this planner
 * only; they are not a credibility, quality, or orientation score.
 */
export const researchReasonWeights: Record<ResearchReasonKind, number> = {
  missing_canonical_domain: 25,
  unverified_identity: 20,
  unknown_ownership: 20,
  stale_verification: 15,
  unverified_parent_relationship: 15,
  conflicting_attribution_names: 15,
  missing_orientation_assessment: 10,
};

/** High starts at 60, medium at 30; anything below 30 is low. */
export const researchPriorityBandThresholds = {
  high: 60,
  medium: 30,
} as const;

export const maximumResearchPriorityScore = 100;

/** A verification/assessment older than this many days is stale. */
export const staleVerificationWindowDays = 180;

/**
 * Credit for existing research reduces priority so completed work is not
 * re-queued at full urgency. Verified findings earn the most.
 */
export const researchFindingStatusCredits: Record<string, number> = {
  verified: 10,
  escalated: 5,
  needs_more_evidence: 3,
  proposed: 2,
  rejected: 0,
};

export const maximumResearchFindingCredit = 30;

/** Evidence kind suggested for each reason, in canonical order. */
export const evidenceKindsByReason: Record<
  ResearchReasonKind,
  readonly RequiredEvidenceKind[]
> = {
  missing_canonical_domain: ["official_directory", "publisher_disclosure"],
  unverified_identity: ["official_directory", "reputable_secondary_report"],
  unknown_ownership: ["primary_ownership_filing", "corporate_registry"],
  missing_orientation_assessment: [
    "publisher_disclosure",
    "reputable_secondary_report",
  ],
  stale_verification: ["official_directory", "reputable_secondary_report"],
  unverified_parent_relationship: [
    "corporate_registry",
    "primary_ownership_filing",
  ],
  conflicting_attribution_names: ["official_directory", "publisher_disclosure"],
};

export const researchPlannerDisclosure =
  "The research queue is a deterministic planning heuristic built only from observed registry gaps. A reason records a missing or unverified field; it is not a finding about any publisher, and it does not assert ownership, identity, or editorial orientation. Priority bands order research attention only, and existing findings lower priority without resolving a gap.";

const publisherEntityTypes = new Set([
  "publisher",
  "newsroom",
  "program",
  "creator",
  "channel",
]);

const orientationAssessmentOpenStates = new Set([
  "category_assigned",
  "unclassified",
  "insufficient_evidence",
  "under_review",
]);

export type PlannerEntityRow = {
  id: string;
  name: string;
  aliases: string[];
  entityType: string;
  identityRole: string;
  status: string;
  canonicalDomain: string | null;
  updatedAt: Date;
  metadata: Record<string, unknown>;
};

export type PlannerEndpointRow = {
  id: string;
  ownerEntityId: string;
  platform: string;
  endpointType: string;
  feedVerificationStatus: string;
  status: string;
  deactivatedAt: Date | null;
  feedLastCheckedAt: Date | null;
  feedLastSuccessfulAt: Date | null;
};

export type PlannerDirectoryEntryRow = {
  entityId: string;
  displayName: string;
  websiteUrl: string | null;
  sourceType: string | null;
};

export type PlannerSourceRoleRow = {
  entityId: string;
  role: string;
  reviewStatus: string;
};

export type PlannerRelationshipRow = {
  id: string;
  subjectEntityId: string;
  relatedEntityId: string;
  relatedEntityName: string | null;
  relationshipType: string;
  status: string;
  evidenceStatus: string;
  reviewStatus: string;
  createdAt: Date;
};

export type PlannerOrientationAssessmentRow = {
  id: string;
  subjectEntityId: string;
  category: string | null;
  state: string;
  reviewStatus: string;
  assessedAt: Date;
};

export type PlannerResearchFindingRow = {
  id: string;
  subjectEntityId: string;
  findingType: string;
  status: string;
  supersedesId: string | null;
};

export type ResearchPlannerRows = {
  entities: PlannerEntityRow[];
  endpoints: PlannerEndpointRow[];
  directoryEntries: PlannerDirectoryEntryRow[];
  sourceRoles: PlannerSourceRoleRow[];
  relationships: PlannerRelationshipRow[];
  orientationAssessments: PlannerOrientationAssessmentRow[];
  researchFindings: PlannerResearchFindingRow[];
};

export type ResearchReason = {
  kind: ResearchReasonKind;
  weight: number;
  /** The exact observed value or absence that produced this reason. */
  observed: string;
  evidenceKinds: RequiredEvidenceKind[];
};

export type ResearchFindingCounts = {
  total: number;
  open: number;
  verified: number;
  rejected: number;
  byType: Record<string, number>;
  byStatus: Record<string, number>;
  creditApplied: number;
};

export type ResearchQueueItem = {
  subjectEntityId: string;
  subjectName: string;
  priorityScore: number;
  priorityBand: ResearchPriorityBand;
  reasons: ResearchReason[];
  requiredEvidenceKinds: RequiredEvidenceKind[];
  existingFindings: ResearchFindingCounts;
};

export type ResearchQueueSummary = {
  heuristic: true;
  totalItems: number;
  byPriorityBand: Record<ResearchPriorityBand, number>;
  byReason: Record<ResearchReasonKind, number>;
  byRequiredEvidenceKind: Record<RequiredEvidenceKind, number>;
  itemsWithExistingFindings: number;
  disclosure: string;
};

const plannerInputSchema = z.object({
  limit: z.number().int().min(1).max(200).default(50),
  subjectEntityId: z.string().uuid().optional(),
  now: z.date().default(() => new Date()),
});

export type BuildResearchQueueOptions = z.input<typeof plannerInputSchema>;

const dayMilliseconds = 24 * 60 * 60 * 1000;

export function researchPriorityBand(score: number): ResearchPriorityBand {
  if (score >= researchPriorityBandThresholds.high) return "high";
  if (score >= researchPriorityBandThresholds.medium) return "medium";
  return "low";
}

function isRegisteredPublisher(
  entity: PlannerEntityRow,
  rows: ResearchPlannerRows,
): boolean {
  if (entity.metadata.apiProvider === true) return false;
  if (publisherEntityTypes.has(entity.entityType)) return true;
  if (entity.identityRole !== "publisher") return false;
  return (
    rows.endpoints.some((endpoint) => endpoint.ownerEntityId === entity.id) ||
    rows.directoryEntries.some((entry) => entry.entityId === entity.id) ||
    rows.sourceRoles.some((role) => role.entityId === entity.id)
  );
}

function uniqueSorted<T extends string>(values: T[]): T[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

function canonicalEvidenceKinds(
  kinds: Iterable<RequiredEvidenceKind>,
): RequiredEvidenceKind[] {
  const present = new Set(kinds);
  return requiredEvidenceKindValues.filter((kind) => present.has(kind));
}

function reason(kind: ResearchReasonKind, observed: string): ResearchReason {
  return {
    kind,
    weight: researchReasonWeights[kind],
    observed,
    evidenceKinds: [...evidenceKindsByReason[kind]],
  };
}

function entityNames(entity: PlannerEntityRow): string[] {
  return [entity.name, ...entity.aliases];
}

function findHeadFindings(
  findings: PlannerResearchFindingRow[],
): PlannerResearchFindingRow[] {
  const superseded = new Set(
    findings
      .map((finding) => finding.supersedesId)
      .filter((id): id is string => id !== null),
  );
  return findings.filter((finding) => !superseded.has(finding.id));
}

function findingCounts(
  headFindings: PlannerResearchFindingRow[],
): ResearchFindingCounts {
  const byType: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  let credit = 0;
  for (const finding of headFindings) {
    byType[finding.findingType] = (byType[finding.findingType] ?? 0) + 1;
    byStatus[finding.status] = (byStatus[finding.status] ?? 0) + 1;
    credit += researchFindingStatusCredits[finding.status] ?? 0;
  }
  return {
    total: headFindings.length,
    open: headFindings.filter(
      (finding) =>
        finding.status !== "verified" && finding.status !== "rejected",
    ).length,
    verified: headFindings.filter((finding) => finding.status === "verified")
      .length,
    rejected: headFindings.filter((finding) => finding.status === "rejected")
      .length,
    byType,
    byStatus,
    creditApplied: Math.min(maximumResearchFindingCredit, credit),
  };
}

function entityReasons(input: {
  entity: PlannerEntityRow;
  rows: ResearchPlannerRows;
  now: Date;
}): ResearchReason[] {
  const { entity, rows, now } = input;
  const reasons: ResearchReason[] = [];
  const endpoints = rows.endpoints.filter(
    (endpoint) => endpoint.ownerEntityId === entity.id,
  );
  const directory = rows.directoryEntries.find(
    (entry) => entry.entityId === entity.id,
  );
  const domain = normalizePublisherDomain(entity.canonicalDomain);
  const names = entityNames(entity)
    .map(normalizePublisherName)
    .filter((name) => name.length > 0);

  if (!domain) {
    reasons.push(
      reason(
        "missing_canonical_domain",
        entity.canonicalDomain === null
          ? "entities.canonical_domain is NULL"
          : `entities.canonical_domain "${entity.canonicalDomain}" is not a usable domain`,
      ),
    );
  }

  const directoryNameMatches =
    directory !== undefined &&
    names.includes(normalizePublisherName(directory.displayName));
  if (!domain && !directoryNameMatches) {
    reasons.push(
      reason(
        "unverified_identity",
        directory
          ? `no usable canonical domain and source_directory_entries.display_name "${directory.displayName}" does not exactly match the canonical name or an alias`
          : `no usable canonical domain and no source_directory_entries row records a name for this entity`,
      ),
    );
  }

  const ownershipRelationships = rows.relationships.filter(
    (relationship) =>
      (relationship.subjectEntityId === entity.id ||
        relationship.relatedEntityId === entity.id) &&
      isOwnershipRelationship(relationship.relationshipType),
  );
  const verifiedOwnership = ownershipRelationships.filter(
    (relationship) => relationship.status === "verified",
  );
  if (verifiedOwnership.length === 0) {
    reasons.push(
      reason(
        "unknown_ownership",
        ownershipRelationships.length === 0
          ? "no entity_relationships row with an ownership/control type references this entity"
          : `${ownershipRelationships.length} ownership/control relationship(s) exist but none has entity_relationships.status = 'verified'`,
      ),
    );
  }

  const assessments = rows.orientationAssessments.filter(
    (assessment) =>
      assessment.subjectEntityId === entity.id &&
      assessment.reviewStatus !== "superseded",
  );
  const openAssessments = assessments.filter((assessment) =>
    orientationAssessmentOpenStates.has(assessment.state),
  );
  if (openAssessments.length === 0) {
    reasons.push(
      reason(
        "missing_orientation_assessment",
        assessments.length === 0
          ? "no current orientation_assessments row for subject_entity_id"
          : `all ${assessments.length} current orientation_assessments row(s) are in a closed state (${uniqueSorted(
              assessments.map((assessment) => assessment.state),
            ).join(", ")})`,
      ),
    );
  }

  const verificationTimestamps = [
    ...endpoints.flatMap((endpoint) =>
      [endpoint.feedLastCheckedAt, endpoint.feedLastSuccessfulAt]
        .filter((value): value is Date => value !== null)
        .map((value) => ({
          at: value,
          field:
            "source_endpoints.feed_last_checked_at / feed_last_successful_at",
        })),
    ),
    ...assessments.map((assessment) => ({
      at: assessment.assessedAt,
      field: "orientation_assessments.assessed_at",
    })),
  ].sort((left, right) => right.at.getTime() - left.at.getTime());
  const latestVerification = verificationTimestamps[0];
  if (latestVerification) {
    const ageDays = Math.floor(
      (now.getTime() - latestVerification.at.getTime()) / dayMilliseconds,
    );
    if (ageDays > staleVerificationWindowDays) {
      reasons.push(
        reason(
          "stale_verification",
          `latest ${latestVerification.field} value ${latestVerification.at.toISOString()} is ${ageDays} days old (window ${staleVerificationWindowDays} days)`,
        ),
      );
    }
  }

  const unverifiedRelationships = rows.relationships.filter(
    (relationship) =>
      (relationship.subjectEntityId === entity.id ||
        relationship.relatedEntityId === entity.id) &&
      isOwnershipRelationship(relationship.relationshipType) &&
      (relationship.status !== "verified" ||
        relationship.evidenceStatus !== "resolved"),
  );
  if (unverifiedRelationships.length > 0) {
    const cited = [...unverifiedRelationships]
      .sort((left, right) => left.id.localeCompare(right.id))
      .slice(0, 3)
      .map(
        (relationship) =>
          `relationship ${relationship.id} (${relationship.relationshipType} with ${relationship.relatedEntityName ?? relationship.relatedEntityId}, status '${relationship.status}', evidence '${relationship.evidenceStatus}')`,
      );
    reasons.push(
      reason(
        "unverified_parent_relationship",
        `${unverifiedRelationships.length} ownership/control relationship(s) lack verified status and resolved evidence: ${cited.join("; ")}${unverifiedRelationships.length > cited.length ? "; …" : ""}`,
      ),
    );
  }

  const attributionConflicts = new Map<string, string[]>();
  if (directory && !directoryNameMatches) {
    attributionConflicts.set(normalizePublisherName(directory.displayName), [
      `source_directory_entries.display_name "${directory.displayName}"`,
    ]);
  }
  const ownNames = new Set(names);
  for (const other of rows.entities) {
    if (other.id === entity.id) continue;
    const otherNames = new Set(
      entityNames(other).map(normalizePublisherName).filter(Boolean),
    );
    for (const shared of otherNames) {
      if (!ownNames.has(shared)) continue;
      const existing = attributionConflicts.get(shared) ?? [];
      attributionConflicts.set(shared, [
        ...existing,
        `entity ${other.id} ("${other.name}")`,
      ]);
    }
  }
  if (attributionConflicts.size > 0) {
    const cited = [...attributionConflicts.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(
        ([normalizedName, observedBy]) =>
          `"${normalizedName}" is also recorded as ${observedBy.join(", ")}`,
      );
    reasons.push(
      reason(
        "conflicting_attribution_names",
        `entities.canonical_name "${entity.name}" and its aliases conflict with other attribution records: ${cited.join("; ")}`,
      ),
    );
  }

  return reasons;
}

export function planResearchQueue(
  rows: ResearchPlannerRows,
  options: BuildResearchQueueOptions = {},
): ResearchQueueItem[] {
  const { limit, subjectEntityId, now } = plannerInputSchema.parse(options);
  const allFindings = findHeadFindings(rows.researchFindings);
  const publishers = rows.entities
    .filter((entity) => isRegisteredPublisher(entity, rows))
    .filter((entity) => !subjectEntityId || entity.id === subjectEntityId)
    .sort(
      (left, right) =>
        left.name.localeCompare(right.name, "en") ||
        left.id.localeCompare(right.id),
    );

  const items = publishers.map((entity): ResearchQueueItem => {
    const reasons = entityReasons({ entity, rows, now });
    const findings = findingCounts(
      allFindings.filter((finding) => finding.subjectEntityId === entity.id),
    );
    const rawScore = reasons.reduce(
      (total, current) => total + current.weight,
      0,
    );
    const priorityScore = Math.max(
      0,
      Math.min(maximumResearchPriorityScore, rawScore - findings.creditApplied),
    );
    return {
      subjectEntityId: entity.id,
      subjectName: entity.name,
      priorityScore,
      priorityBand: researchPriorityBand(priorityScore),
      reasons,
      requiredEvidenceKinds: canonicalEvidenceKinds(
        reasons.flatMap((current) => current.evidenceKinds),
      ),
      existingFindings: findings,
    };
  });

  return items
    .sort(
      (left, right) =>
        right.priorityScore - left.priorityScore ||
        left.subjectName.localeCompare(right.subjectName, "en") ||
        left.subjectEntityId.localeCompare(right.subjectEntityId),
    )
    .slice(0, limit);
}

export function summarizeResearchQueue(
  items: ResearchQueueItem[],
): ResearchQueueSummary {
  const byPriorityBand: Record<ResearchPriorityBand, number> = {
    high: 0,
    medium: 0,
    low: 0,
  };
  const byReason = Object.fromEntries(
    researchReasonKinds.map((kind) => [kind, 0]),
  ) as Record<ResearchReasonKind, number>;
  const byRequiredEvidenceKind = Object.fromEntries(
    requiredEvidenceKindValues.map((kind) => [kind, 0]),
  ) as Record<RequiredEvidenceKind, number>;
  for (const item of items) {
    byPriorityBand[item.priorityBand] += 1;
    for (const current of item.reasons) byReason[current.kind] += 1;
    for (const kind of item.requiredEvidenceKinds)
      byRequiredEvidenceKind[kind] += 1;
  }
  return {
    heuristic: true,
    totalItems: items.length,
    byPriorityBand,
    byReason,
    byRequiredEvidenceKind,
    itemsWithExistingFindings: items.filter(
      (item) => item.existingFindings.total > 0,
    ).length,
    disclosure:
      items.length === 0
        ? `${researchPlannerDisclosure} The queue is empty because no registered publisher entity matched the requested scope; this does not show that no research is needed.`
        : researchPlannerDisclosure,
  };
}

async function loadPlannerRows(): Promise<ResearchPlannerRows> {
  const { db } = await import("@/server/db");
  const { eq } = await import("drizzle-orm");
  const { alias } = await import("drizzle-orm/pg-core");
  const {
    entities,
    sourceEndpoints,
    sourceDirectoryEntries,
    entitySourceRoles,
    entityRelationships,
    orientationAssessments,
    researchFindings,
  } = await import("@/server/db/schema");
  const relatedEntities = alias(entities, "related_entities");
  const [
    entityRows,
    endpointRows,
    directoryRows,
    sourceRoleRows,
    relationshipRows,
    orientationRows,
    findingRows,
  ] = await Promise.all([
    db
      .select({
        id: entities.id,
        name: entities.canonicalName,
        aliases: entities.aliases,
        entityType: entities.entityType,
        identityRole: entities.identityRole,
        status: entities.status,
        canonicalDomain: entities.canonicalDomain,
        updatedAt: entities.updatedAt,
        metadata: entities.metadata,
      })
      .from(entities),
    db
      .select({
        id: sourceEndpoints.id,
        ownerEntityId: sourceEndpoints.ownerEntityId,
        platform: sourceEndpoints.platform,
        endpointType: sourceEndpoints.endpointType,
        feedVerificationStatus: sourceEndpoints.feedVerificationStatus,
        status: sourceEndpoints.status,
        deactivatedAt: sourceEndpoints.deactivatedAt,
        feedLastCheckedAt: sourceEndpoints.feedLastCheckedAt,
        feedLastSuccessfulAt: sourceEndpoints.feedLastSuccessfulAt,
      })
      .from(sourceEndpoints),
    db
      .select({
        entityId: sourceDirectoryEntries.entityId,
        displayName: sourceDirectoryEntries.displayName,
        websiteUrl: sourceDirectoryEntries.websiteUrl,
        sourceType: sourceDirectoryEntries.sourceType,
      })
      .from(sourceDirectoryEntries),
    db
      .select({
        entityId: entitySourceRoles.entityId,
        role: entitySourceRoles.role,
        reviewStatus: entitySourceRoles.reviewStatus,
      })
      .from(entitySourceRoles),
    db
      .select({
        id: entityRelationships.id,
        subjectEntityId: entityRelationships.subjectEntityId,
        relatedEntityId: entityRelationships.relatedEntityId,
        relatedEntityName: relatedEntities.canonicalName,
        relationshipType: entityRelationships.relationshipType,
        status: entityRelationships.status,
        evidenceStatus: entityRelationships.evidenceStatus,
        reviewStatus: entityRelationships.reviewStatus,
        createdAt: entityRelationships.createdAt,
      })
      .from(entityRelationships)
      .leftJoin(
        relatedEntities,
        eq(entityRelationships.relatedEntityId, relatedEntities.id),
      ),
    db
      .select({
        id: orientationAssessments.id,
        subjectEntityId: orientationAssessments.subjectEntityId,
        category: orientationAssessments.category,
        state: orientationAssessments.state,
        reviewStatus: orientationAssessments.reviewStatus,
        assessedAt: orientationAssessments.assessedAt,
      })
      .from(orientationAssessments),
    db
      .select({
        id: researchFindings.id,
        subjectEntityId: researchFindings.subjectEntityId,
        findingType: researchFindings.findingType,
        status: researchFindings.status,
        supersedesId: researchFindings.supersedesId,
      })
      .from(researchFindings),
  ]);
  return {
    entities: entityRows,
    endpoints: endpointRows,
    directoryEntries: directoryRows,
    sourceRoles: sourceRoleRows,
    relationships: relationshipRows,
    orientationAssessments: orientationRows,
    researchFindings: findingRows,
  };
}

export async function buildResearchQueue(
  options: BuildResearchQueueOptions = {},
): Promise<ResearchQueueItem[]> {
  return planResearchQueue(await loadPlannerRows(), options);
}
