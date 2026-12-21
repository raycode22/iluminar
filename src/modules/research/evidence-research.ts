import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  inArray,
  isNotNull,
  notExists,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  entities,
  evidenceItems,
  researchFindingDependencies,
  researchFindings,
} from "@/server/db/schema";
import {
  editorialOrientationCategorySchema,
  orientationStateSchema,
  type EditorialOrientationCategory,
  type OrientationState,
} from "@/domain/media-intelligence";
import {
  getPublisherOrientationView,
  recordOrientationAssessment,
  type OrientationAssessmentSummary,
  type PublisherOrientationView,
} from "@/modules/orientation/assessment";

export const researchFindingTypes = [
  "ownership",
  "affiliation",
  "funding",
  "syndication",
  "conflict_disclosure",
  "identity",
  "other",
] as const;

export type ResearchFindingType = (typeof researchFindingTypes)[number];

export const researchFindingStatuses = [
  "proposed",
  "needs_more_evidence",
  "escalated",
  "verified",
  "rejected",
] as const;

export type ResearchFindingStatus = (typeof researchFindingStatuses)[number];

export const researchSourceKinds = [
  "primary",
  "secondary",
  "self_published",
  "directory",
  "unknown",
] as const;

export type ResearchSourceKind = (typeof researchSourceKinds)[number];

export const researchDependencyReasons = [
  "shared_evidence_url",
  "shared_related_entity",
  "declared_dependency",
] as const;

export type ResearchDependencyReason =
  (typeof researchDependencyReasons)[number];

export const researchProposalDisclosure =
  "A research finding is a proposal, not a confirmed relationship. No ownership, affiliation, funding, syndication, conflict, or identity relationship is asserted until a human verifies the finding. A documented relationship is not evidence of misconduct or editorial interference.";

const researchEvidenceType = "research_finding_reference";

export const researchEvidenceReferenceSchema = z.object({
  sourceUrl: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .superRefine(credentialFreeHttpUrl),
  sourceTitle: z.string().trim().min(1).max(300).optional(),
  publishedAt: z.coerce.date().optional(),
  sourceKind: z.enum(researchSourceKinds),
  note: z.string().trim().min(3).max(500),
});

export type ResearchEvidenceReference = z.infer<
  typeof researchEvidenceReferenceSchema
>;

export const recordResearchFindingInputSchema = z.object({
  subjectEntityId: z.string().uuid(),
  findingType: z.enum(researchFindingTypes),
  proposedRelationshipType: z.string().trim().min(1).max(100).optional(),
  proposedRelatedEntityId: z.string().uuid().optional(),
  summary: z.string().trim().min(10).max(4000),
  evidenceReferences: z.array(researchEvidenceReferenceSchema).min(1).max(30),
  methodologyVersion: z.string().trim().min(1).max(80),
  researcherLabel: z.string().trim().min(2).max(200),
  researcherUserId: z.string().uuid().optional(),
  dependencies: z.array(z.string().uuid()).max(100).optional(),
});

export type RecordResearchFindingInput = z.input<
  typeof recordResearchFindingInputSchema
>;

export const escalateResearchFindingInputSchema = z.object({
  findingId: z.string().uuid(),
  reason: z.string().trim().min(10).max(2000),
  reviewerLabel: z.string().trim().min(2).max(200),
});

export type EscalateResearchFindingInput = z.input<
  typeof escalateResearchFindingInputSchema
>;

export const reviewResearchFindingInputSchema = z.object({
  findingId: z.string().uuid(),
  decision: z.enum(["verify", "reject"]),
  rationale: z.string().trim().min(10).max(2000),
  reviewerLabel: z.string().trim().min(2).max(200),
  reviewerUserId: z.string().uuid().nullish(),
});

export type ReviewResearchFindingInput = z.input<
  typeof reviewResearchFindingInputSchema
>;

export const proposePublisherOrientationInputSchema = z.object({
  findingId: z.string().uuid(),
  category: editorialOrientationCategorySchema.nullish(),
  state: orientationStateSchema,
  scope: z.string().trim().min(3).max(200),
  periodStart: z.coerce.date().nullish(),
  periodEnd: z.coerce.date().nullish(),
  rationale: z.string().trim().min(20).max(4000),
  reviewerLabel: z.string().trim().min(2).max(200),
  reviewerUserId: z.string().uuid().nullish(),
});

export type ProposePublisherOrientationInput = z.input<
  typeof proposePublisherOrientationInputSchema
>;

export type ResearchFindingErrorCode =
  | "unknown_subject_entity"
  | "unknown_related_entity"
  | "unknown_dependency_finding"
  | "unknown_finding"
  | "incomplete_proposal"
  | "duplicate_reference_url"
  | "proposal_requires_two_references"
  | "insufficient_independent_corroboration"
  | "future_publication_date"
  | "finding_not_escalatable"
  | "finding_not_reviewable"
  | "finding_chain_too_long";

export class ResearchFindingError extends Error {
  constructor(
    message: string,
    readonly code: ResearchFindingErrorCode,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ResearchFindingError";
  }
}

export type ResearchDependency = {
  findingId: string;
  reasons: ResearchDependencyReason[];
};

export type ResearchFindingSummary = {
  id: string;
  subjectEntityId: string;
  subjectEntityName: string;
  findingType: ResearchFindingType;
  proposedRelationshipType: string | null;
  proposedRelatedEntityId: string | null;
  proposedRelatedEntityName: string | null;
  summary: string;
  methodologyVersion: string;
  researcherLabel: string;
  researcherUserId: string | null;
  status: ResearchFindingStatus;
  statusReason: string | null;
  supersedesId: string | null;
  rootFindingId: string;
  createdAt: Date;
  evidenceCount: number;
  dependencyCount: number;
};

export type RecordResearchFindingResult = {
  finding: ResearchFindingSummary;
  evidenceItemIds: string[];
  dependencies: ResearchDependency[];
};

export type ResearchReferenceAssessment = {
  referenceCount: number;
  primaryCount: number;
  secondaryCount: number;
  independentSecondaryCount: number;
  independentReferenceCount: number;
  contextualCount: number;
  secondaryOrigins: string[];
};

export type ProposePublisherOrientationResult =
  | {
      ok: true;
      findingId: string;
      assessment: OrientationAssessmentSummary;
    }
  | {
      ok: false;
      reason: "finding_not_verified" | "insufficient_independent_evidence";
      message: string;
      findingId: string;
      status: ResearchFindingStatus;
      referenceCount: number;
      independentReferenceCount: number;
    };

export type ResearchProposal = {
  findingId: string;
  findingType: ResearchFindingType;
  proposedRelationshipType: string | null;
  proposedRelatedEntityId: string | null;
  proposedRelatedEntityName: string | null;
  status: ResearchFindingStatus;
  evidenceState: "unverified" | "verified";
  summary: string;
};

export type PublisherResearchView = {
  subjectEntityId: string;
  subjectEntityName: string;
  state: "verified_research" | "no_verified_research";
  stateDisclosure: string;
  disclosure: string;
  counts: Record<ResearchFindingStatus, number>;
  groups: Record<ResearchFindingStatus, ResearchFindingSummary[]>;
  proposals: ResearchProposal[];
  orientation: PublisherOrientationView;
};

export type ListResearchFindingsInput = {
  subjectEntityId?: string;
  status?: ResearchFindingStatus;
  findingType?: ResearchFindingType;
  limit?: number;
};

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = Transaction | typeof db;
type ResearchFindingRow = typeof researchFindings.$inferSelect;

const maxChainDepth = 50;

function credentialFreeHttpUrl(value: string, context: z.RefinementCtx) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    context.addIssue({
      code: "custom",
      message: "Evidence URL is not a valid URL",
    });
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    context.addIssue({
      code: "custom",
      message: "Evidence URL must use HTTP or HTTPS",
    });
  }
  if (url.username || url.password) {
    context.addIssue({
      code: "custom",
      message: "Evidence URL must not contain credentials",
    });
  }
}

function referenceOrigin(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    return value;
  }
}

/**
 * Deterministic origin grouping stored on evidence items. It is a grouping
 * key, not a verified independence judgement: references sharing an origin
 * are treated as potentially dependent.
 */
function independenceGroup(reference: ResearchEvidenceReference): string {
  const group = `${reference.sourceKind}:${referenceOrigin(reference.sourceUrl)}`;
  return group.slice(0, 80);
}

function directnessFor(sourceKind: ResearchSourceKind): string {
  switch (sourceKind) {
    case "primary":
      return "primary_document";
    case "secondary":
      return "secondary_reporting";
    case "self_published":
      return "self_published";
    case "directory":
      return "directory_listing";
    default:
      return "unknown";
  }
}

/**
 * Counts independent corroboration without asserting publisher independence.
 * Primary references count individually. Secondary references count only once
 * per distinct origin, and only when that origin is not also a primary origin.
 * Self-published, directory, and unknown references are context only.
 */
export function assessResearchReferences(
  references: readonly ResearchEvidenceReference[],
): ResearchReferenceAssessment {
  const primary = references.filter(
    (reference) => reference.sourceKind === "primary",
  );
  const secondary = references.filter(
    (reference) => reference.sourceKind === "secondary",
  );
  const contextual = references.filter(
    (reference) =>
      reference.sourceKind === "self_published" ||
      reference.sourceKind === "directory" ||
      reference.sourceKind === "unknown",
  );
  const primaryOrigins = new Set(
    primary.map((reference) => referenceOrigin(reference.sourceUrl)),
  );
  const secondaryOrigins = [
    ...new Set(
      secondary.map((reference) => referenceOrigin(reference.sourceUrl)),
    ),
  ];
  const independentSecondaryOrigins = secondaryOrigins.filter(
    (origin) => !primaryOrigins.has(origin),
  );
  return {
    referenceCount: references.length,
    primaryCount: primary.length,
    secondaryCount: secondary.length,
    independentSecondaryCount: independentSecondaryOrigins.length,
    independentReferenceCount:
      primary.length + independentSecondaryOrigins.length,
    contextualCount: contextual.length,
    secondaryOrigins,
  };
}

function hasProposal(input: {
  proposedRelationshipType?: string | null;
  proposedRelatedEntityId?: string | null;
}): boolean {
  return Boolean(
    input.proposedRelationshipType || input.proposedRelatedEntityId,
  );
}

function assertReferenceQuality(
  references: readonly ResearchEvidenceReference[],
  proposal: boolean,
): ResearchReferenceAssessment {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const reference of references) {
    const key = reference.sourceUrl;
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  if (duplicates.size > 0) {
    throw new ResearchFindingError(
      "Each evidence reference must use a distinct URL",
      "duplicate_reference_url",
      { duplicateUrls: [...duplicates] },
    );
  }
  const assessment = assessResearchReferences(references);
  if (proposal && assessment.referenceCount < 2) {
    throw new ResearchFindingError(
      "A relationship proposal requires at least two evidence references",
      "proposal_requires_two_references",
      assessment,
    );
  }
  if (
    proposal &&
    assessment.primaryCount === 0 &&
    assessment.independentSecondaryCount < 2
  ) {
    throw new ResearchFindingError(
      "A proposal without a primary source requires two independent secondary sources from distinct origins",
      "insufficient_independent_corroboration",
      assessment,
    );
  }
  return assessment;
}

async function resolveRoot(
  executor: Executor,
  findingId: string,
): Promise<ResearchFindingRow> {
  let current = findingId;
  for (let depth = 0; depth < maxChainDepth; depth += 1) {
    const [row] = await executor
      .select()
      .from(researchFindings)
      .where(eq(researchFindings.id, current))
      .limit(1);
    if (!row) {
      throw new ResearchFindingError(
        "Research finding was not found",
        "unknown_finding",
        { findingId },
      );
    }
    if (!row.supersedesId) return row;
    current = row.supersedesId;
  }
  throw new ResearchFindingError(
    "Research finding revision chain is too long",
    "finding_chain_too_long",
    { findingId },
  );
}

async function resolveHead(
  executor: Executor,
  findingId: string,
): Promise<ResearchFindingRow> {
  let current = findingId;
  for (let depth = 0; depth < maxChainDepth; depth += 1) {
    const [row] = await executor
      .select()
      .from(researchFindings)
      .where(eq(researchFindings.id, current))
      .limit(1);
    if (!row) {
      throw new ResearchFindingError(
        "Research finding was not found",
        "unknown_finding",
        { findingId },
      );
    }
    const [child] = await executor
      .select({ id: researchFindings.id })
      .from(researchFindings)
      .where(eq(researchFindings.supersedesId, row.id))
      .orderBy(desc(researchFindings.createdAt), desc(researchFindings.id))
      .limit(1);
    if (!child) return row;
    current = child.id;
  }
  throw new ResearchFindingError(
    "Research finding revision chain is too long",
    "finding_chain_too_long",
    { findingId },
  );
}

async function summarizeRow(
  executor: Executor,
  row: ResearchFindingRow,
): Promise<ResearchFindingSummary> {
  const root = await resolveRoot(executor, row.id);
  const [subject] = await executor
    .select({ name: entities.canonicalName })
    .from(entities)
    .where(eq(entities.id, row.subjectEntityId))
    .limit(1);
  const relatedRows = row.proposedRelatedEntityId
    ? await executor
        .select({ name: entities.canonicalName })
        .from(entities)
        .where(eq(entities.id, row.proposedRelatedEntityId))
        .limit(1)
    : [];
  const [evidenceCount] = await executor
    .select({ value: count() })
    .from(evidenceItems)
    .where(sql`${evidenceItems.provenance}->>'researchFindingId' = ${root.id}`);
  const [dependencyCount] = await executor
    .select({
      value: countDistinct(researchFindingDependencies.dependsOnFindingId),
    })
    .from(researchFindingDependencies)
    .where(eq(researchFindingDependencies.findingId, row.id));
  return {
    id: row.id,
    subjectEntityId: row.subjectEntityId,
    subjectEntityName: subject?.name ?? row.subjectEntityId,
    findingType: row.findingType,
    proposedRelationshipType: row.proposedRelationshipType,
    proposedRelatedEntityId: row.proposedRelatedEntityId,
    proposedRelatedEntityName: relatedRows[0]?.name ?? null,
    summary: row.summary,
    methodologyVersion: row.methodologyVersion,
    researcherLabel: row.researcherLabel,
    researcherUserId: row.researcherUserId,
    status: row.status,
    statusReason: row.statusReason,
    supersedesId: row.supersedesId,
    rootFindingId: root.id,
    createdAt: row.createdAt,
    evidenceCount: Number(evidenceCount?.value ?? 0),
    dependencyCount: Number(dependencyCount?.value ?? 0),
  };
}

async function appendRevision(
  transaction: Transaction,
  head: ResearchFindingRow,
  status: ResearchFindingStatus,
  statusReason: string,
): Promise<ResearchFindingRow> {
  const [revision] = await transaction
    .insert(researchFindings)
    .values({
      subjectEntityId: head.subjectEntityId,
      findingType: head.findingType,
      proposedRelationshipType: head.proposedRelationshipType,
      proposedRelatedEntityId: head.proposedRelatedEntityId,
      summary: head.summary,
      methodologyVersion: head.methodologyVersion,
      researcherLabel: head.researcherLabel,
      researcherUserId: head.researcherUserId,
      status,
      statusReason,
      supersedesId: head.id,
    })
    .returning();
  if (!revision) {
    throw new Error("Research finding revision could not be stored");
  }
  const dependencyRows = await transaction
    .select({
      dependsOnFindingId: researchFindingDependencies.dependsOnFindingId,
      reason: researchFindingDependencies.reason,
    })
    .from(researchFindingDependencies)
    .where(eq(researchFindingDependencies.findingId, head.id));
  if (dependencyRows.length > 0) {
    await transaction
      .insert(researchFindingDependencies)
      .values(
        dependencyRows.map((dependency) => ({
          findingId: revision.id,
          dependsOnFindingId: dependency.dependsOnFindingId,
          reason: dependency.reason,
        })),
      )
      .onConflictDoNothing();
  }
  return revision;
}

/**
 * Records a research finding with full provenance. Every reference is stored
 * as an evidence item whose provenance points back to the finding. The finding
 * is a proposal only: this function never writes entity_relationships, and
 * ownership findings stay separate from any confirmed independence result
 * until a human verifies them.
 */
export async function recordResearchFinding(
  input: RecordResearchFindingInput,
  now = new Date(),
): Promise<RecordResearchFindingResult> {
  const parsed = recordResearchFindingInputSchema.parse(input);
  if (
    (parsed.proposedRelationshipType && !parsed.proposedRelatedEntityId) ||
    (!parsed.proposedRelationshipType && parsed.proposedRelatedEntityId)
  ) {
    throw new ResearchFindingError(
      "A relationship proposal requires both a relationship type and a related entity",
      "incomplete_proposal",
    );
  }
  const proposal = hasProposal(parsed);
  const referenceAssessment = assertReferenceQuality(
    parsed.evidenceReferences,
    proposal,
  );
  for (const reference of parsed.evidenceReferences) {
    if (
      reference.publishedAt &&
      reference.publishedAt.getTime() > now.getTime()
    ) {
      throw new ResearchFindingError(
        "Evidence publication date cannot be in the future",
        "future_publication_date",
        { sourceUrl: reference.sourceUrl },
      );
    }
  }
  return db.transaction(async (transaction) => {
    const [subject] = await transaction
      .select({ id: entities.id, name: entities.canonicalName })
      .from(entities)
      .where(eq(entities.id, parsed.subjectEntityId))
      .limit(1);
    if (!subject) {
      throw new ResearchFindingError(
        "Subject entity was not found",
        "unknown_subject_entity",
        { subjectEntityId: parsed.subjectEntityId },
      );
    }
    let relatedEntityName: string | null = null;
    if (parsed.proposedRelatedEntityId) {
      const [related] = await transaction
        .select({ id: entities.id, name: entities.canonicalName })
        .from(entities)
        .where(eq(entities.id, parsed.proposedRelatedEntityId))
        .limit(1);
      if (!related) {
        throw new ResearchFindingError(
          "Proposed related entity was not found",
          "unknown_related_entity",
          { proposedRelatedEntityId: parsed.proposedRelatedEntityId },
        );
      }
      relatedEntityName = related.name;
    }
    const declaredDependencies = [...new Set(parsed.dependencies ?? [])];
    if (declaredDependencies.length > 0) {
      const existing = await transaction
        .select({ id: researchFindings.id })
        .from(researchFindings)
        .where(inArray(researchFindings.id, declaredDependencies));
      const found = new Set(existing.map((row) => row.id));
      const missing = declaredDependencies.filter((id) => !found.has(id));
      if (missing.length > 0) {
        throw new ResearchFindingError(
          "A declared dependency finding was not found",
          "unknown_dependency_finding",
          { missingFindingIds: missing },
        );
      }
    }
    const initialStatus: ResearchFindingStatus =
      referenceAssessment.independentReferenceCount >= 2
        ? "proposed"
        : "needs_more_evidence";
    const [finding] = await transaction
      .insert(researchFindings)
      .values({
        subjectEntityId: subject.id,
        findingType: parsed.findingType,
        proposedRelationshipType: parsed.proposedRelationshipType ?? null,
        proposedRelatedEntityId: parsed.proposedRelatedEntityId ?? null,
        summary: parsed.summary,
        methodologyVersion: parsed.methodologyVersion,
        researcherLabel: parsed.researcherLabel,
        researcherUserId: parsed.researcherUserId ?? null,
        status: initialStatus,
      })
      .returning();
    if (!finding) {
      throw new Error("Research finding could not be stored");
    }
    const insertedEvidence = await transaction
      .insert(evidenceItems)
      .values(
        parsed.evidenceReferences.map((reference) => ({
          sourceUrl: reference.sourceUrl,
          contentItemId: null,
          sourceEntityId: null,
          evidenceType: researchEvidenceType,
          publicationDate: reference.publishedAt ?? null,
          permittedExcerpt: null,
          provenance: {
            collector: "evidence-research",
            method: "researcher_supplied_reference",
            collectedAt: now.toISOString(),
            researchFindingId: finding.id,
            sourceKind: reference.sourceKind,
            sourceTitle: reference.sourceTitle ?? null,
            note: reference.note,
            methodologyVersion: parsed.methodologyVersion,
            researcherLabel: parsed.researcherLabel,
          },
          independence: independenceGroup(reference),
          directness: directnessFor(reference.sourceKind),
          reviewStatus: "draft" as const,
        })),
      )
      .returning({ id: evidenceItems.id });

    const dependencyReasons = new Map<string, Set<ResearchDependencyReason>>();
    const addDependency = (
      findingId: string,
      reason: ResearchDependencyReason,
    ) => {
      if (findingId === finding.id) return;
      const reasons = dependencyReasons.get(findingId) ?? new Set();
      reasons.add(reason);
      dependencyReasons.set(findingId, reasons);
    };
    const urls = [
      ...new Set(
        parsed.evidenceReferences.map((reference) => reference.sourceUrl),
      ),
    ];
    if (urls.length > 0) {
      const priorEvidence = await transaction
        .select({
          findingId: sql<
            string | null
          >`${evidenceItems.provenance}->>'researchFindingId'`,
        })
        .from(evidenceItems)
        .where(
          and(
            inArray(evidenceItems.sourceUrl, urls),
            isNotNull(sql`${evidenceItems.provenance}->>'researchFindingId'`),
          ),
        )
        .groupBy(sql`${evidenceItems.provenance}->>'researchFindingId'`);
      for (const row of priorEvidence) {
        if (!row.findingId) continue;
        const head = await resolveHead(transaction, row.findingId);
        addDependency(head.id, "shared_evidence_url");
      }
    }
    if (parsed.proposedRelatedEntityId) {
      const relatedFindings = await transaction
        .select({ id: researchFindings.id })
        .from(researchFindings)
        .where(
          eq(
            researchFindings.proposedRelatedEntityId,
            parsed.proposedRelatedEntityId,
          ),
        );
      for (const row of relatedFindings) {
        const head = await resolveHead(transaction, row.id);
        addDependency(head.id, "shared_related_entity");
      }
    }
    for (const dependencyId of declaredDependencies) {
      const head = await resolveHead(transaction, dependencyId);
      addDependency(head.id, "declared_dependency");
    }
    const dependencyRows = [...dependencyReasons].flatMap(
      ([dependsOnFindingId, reasons]) =>
        [...reasons].map((reason) => ({
          findingId: finding.id,
          dependsOnFindingId,
          reason,
        })),
    );
    if (dependencyRows.length > 0) {
      await transaction
        .insert(researchFindingDependencies)
        .values(dependencyRows)
        .onConflictDoNothing();
    }
    await transaction.insert(auditEvents).values({
      actorUserId: parsed.researcherUserId ?? null,
      action: "research.finding_recorded",
      targetType: "research_finding",
      targetId: finding.id,
      metadata: {
        subjectEntityId: subject.id,
        findingType: finding.findingType,
        status: finding.status,
        proposedRelationshipType: finding.proposedRelationshipType,
        proposedRelatedEntityId: finding.proposedRelatedEntityId,
        methodologyVersion: finding.methodologyVersion,
        researcherLabel: parsed.researcherLabel,
        evidenceReferenceCount: parsed.evidenceReferences.length,
        evidenceItemIds: insertedEvidence.map((row) => row.id),
        referenceAssessment,
        dependencyCount: dependencyReasons.size,
        dependencyReasons: Object.fromEntries(
          [...dependencyReasons].map(([id, reasons]) => [id, [...reasons]]),
        ),
      },
    });
    return {
      finding: {
        id: finding.id,
        subjectEntityId: finding.subjectEntityId,
        subjectEntityName: subject.name,
        findingType: finding.findingType,
        proposedRelationshipType: finding.proposedRelationshipType,
        proposedRelatedEntityId: finding.proposedRelatedEntityId,
        proposedRelatedEntityName: relatedEntityName,
        summary: finding.summary,
        methodologyVersion: finding.methodologyVersion,
        researcherLabel: finding.researcherLabel,
        researcherUserId: finding.researcherUserId,
        status: finding.status,
        statusReason: finding.statusReason,
        supersedesId: finding.supersedesId,
        rootFindingId: finding.id,
        createdAt: finding.createdAt,
        evidenceCount: insertedEvidence.length,
        dependencyCount: dependencyReasons.size,
      },
      evidenceItemIds: insertedEvidence.map((row) => row.id),
      dependencies: [...dependencyReasons].map(([findingId, reasons]) => ({
        findingId,
        reasons: [...reasons],
      })),
    };
  });
}

/**
 * Escalates a finding for human attention. The escalated state is appended as
 * a revision; the original row is never updated or deleted.
 */
export async function escalateResearchFinding(
  input: EscalateResearchFindingInput,
): Promise<ResearchFindingSummary> {
  const parsed = escalateResearchFindingInputSchema.parse(input);
  return db.transaction(async (transaction) => {
    const head = await resolveHead(transaction, parsed.findingId);
    if (head.status === "verified" || head.status === "rejected") {
      throw new ResearchFindingError(
        "A verified or rejected finding cannot be escalated",
        "finding_not_escalatable",
        { findingId: head.id, status: head.status },
      );
    }
    const root = await resolveRoot(transaction, head.id);
    const revision = await appendRevision(
      transaction,
      head,
      "escalated",
      parsed.reason,
    );
    await transaction.insert(auditEvents).values({
      actorUserId: null,
      action: "research.finding_escalated",
      targetType: "research_finding",
      targetId: revision.id,
      metadata: {
        findingId: head.id,
        rootFindingId: root.id,
        reviewerLabel: parsed.reviewerLabel,
        reason: parsed.reason,
        supersedesId: head.id,
      },
    });
    return summarizeRow(transaction, revision);
  });
}

/**
 * Appends a human verify or reject decision. Verification does not create an
 * entity relationship; it only records that a human reviewed the proposal.
 */
export async function reviewResearchFinding(
  input: ReviewResearchFindingInput,
): Promise<ResearchFindingSummary> {
  const parsed = reviewResearchFindingInputSchema.parse(input);
  return db.transaction(async (transaction) => {
    const head = await resolveHead(transaction, parsed.findingId);
    if (head.status === "verified" || head.status === "rejected") {
      throw new ResearchFindingError(
        "This finding already has a final decision",
        "finding_not_reviewable",
        { findingId: head.id, status: head.status },
      );
    }
    const root = await resolveRoot(transaction, head.id);
    const status: ResearchFindingStatus =
      parsed.decision === "verify" ? "verified" : "rejected";
    const revision = await appendRevision(
      transaction,
      head,
      status,
      parsed.rationale,
    );
    await transaction.insert(auditEvents).values({
      actorUserId: parsed.reviewerUserId ?? null,
      action:
        parsed.decision === "verify"
          ? "research.finding_verified"
          : "research.finding_rejected",
      targetType: "research_finding",
      targetId: revision.id,
      metadata: {
        findingId: head.id,
        rootFindingId: root.id,
        reviewerLabel: parsed.reviewerLabel,
        rationale: parsed.rationale,
        supersedesId: head.id,
      },
    });
    return summarizeRow(transaction, revision);
  });
}

async function loadFindingReferences(
  executor: Executor,
  rootFindingId: string,
): Promise<ResearchEvidenceReference[]> {
  const rows = await executor
    .select({
      sourceUrl: evidenceItems.sourceUrl,
      publicationDate: evidenceItems.publicationDate,
      provenance: evidenceItems.provenance,
      createdAt: evidenceItems.createdAt,
    })
    .from(evidenceItems)
    .where(
      sql`${evidenceItems.provenance}->>'researchFindingId' = ${rootFindingId}`,
    )
    .orderBy(evidenceItems.createdAt);
  return rows.map((row) => {
    const provenance = row.provenance as Record<string, unknown>;
    const sourceKind = researchSourceKinds.includes(
      provenance.sourceKind as ResearchSourceKind,
    )
      ? (provenance.sourceKind as ResearchSourceKind)
      : "unknown";
    const note =
      typeof provenance.note === "string" && provenance.note.trim().length >= 3
        ? provenance.note
        : "Researcher-supplied reference";
    return {
      sourceUrl: row.sourceUrl,
      publishedAt: row.publicationDate ?? undefined,
      sourceKind,
      note,
    };
  });
}

/**
 * Creates only a draft orientation assessment from a verified or escalated
 * finding with at least two independent references. It returns a typed
 * insufficient-evidence result instead of writing anything otherwise.
 */
export async function proposePublisherOrientationFromFinding(
  input: ProposePublisherOrientationInput,
): Promise<ProposePublisherOrientationResult> {
  const parsed = proposePublisherOrientationInputSchema.parse(input);
  const head = await resolveHead(db, parsed.findingId);
  const root = await resolveRoot(db, head.id);
  const references = await loadFindingReferences(db, root.id);
  const assessment = assessResearchReferences(references);
  if (head.status !== "verified" && head.status !== "escalated") {
    return {
      ok: false,
      reason: "finding_not_verified",
      message:
        "Orientation can only be proposed from a verified or escalated finding",
      findingId: head.id,
      status: head.status,
      referenceCount: references.length,
      independentReferenceCount: assessment.independentReferenceCount,
    };
  }
  if (references.length < 2 || assessment.independentReferenceCount < 2) {
    return {
      ok: false,
      reason: "insufficient_independent_evidence",
      message:
        "Orientation proposals require at least two independent evidence references",
      findingId: head.id,
      status: head.status,
      referenceCount: references.length,
      independentReferenceCount: assessment.independentReferenceCount,
    };
  }
  const orientation = await recordOrientationAssessment({
    subjectEntityId: head.subjectEntityId,
    category: parsed.category ?? null,
    state: parsed.state,
    scope: parsed.scope,
    periodStart: parsed.periodStart ?? null,
    periodEnd: parsed.periodEnd ?? null,
    evidenceReferences: references.map((reference) => ({
      sourceUrl: reference.sourceUrl,
      note: reference.note,
      publishedAt: reference.publishedAt ?? null,
    })),
    rationale: parsed.rationale,
    reviewerLabel: parsed.reviewerLabel,
    reviewerUserId: parsed.reviewerUserId ?? null,
  });
  await db.insert(auditEvents).values({
    actorUserId: parsed.reviewerUserId ?? null,
    action: "research.orientation_proposal_created",
    targetType: "orientation_assessment",
    targetId: orientation.id,
    metadata: {
      findingId: head.id,
      rootFindingId: root.id,
      subjectEntityId: head.subjectEntityId,
      reviewerLabel: parsed.reviewerLabel,
      state: parsed.state,
      category: parsed.category ?? null,
      independentReferenceCount: assessment.independentReferenceCount,
    },
  });
  return { ok: true, findingId: head.id, assessment: orientation };
}

/**
 * Bounded listing of current finding heads with subject names, evidence
 * counts, and dependency counts. Superseded revisions remain in storage but
 * are not returned.
 */
export async function listResearchFindings(
  input: ListResearchFindingsInput = {},
): Promise<ResearchFindingSummary[]> {
  const subjectEntityId = input.subjectEntityId
    ? z.string().uuid().parse(input.subjectEntityId)
    : null;
  const status = input.status
    ? z.enum(researchFindingStatuses).parse(input.status)
    : null;
  const findingType = input.findingType
    ? z.enum(researchFindingTypes).parse(input.findingType)
    : null;
  const limit = Math.max(1, Math.min(200, Math.trunc(input.limit ?? 50)));
  const child = alias(researchFindings, "child_finding");
  const relatedEntity = alias(entities, "related_entity");
  const conditions = [
    notExists(
      db
        .select({ id: child.id })
        .from(child)
        .where(eq(child.supersedesId, researchFindings.id)),
    ),
  ];
  if (subjectEntityId) {
    conditions.push(eq(researchFindings.subjectEntityId, subjectEntityId));
  }
  if (status) conditions.push(eq(researchFindings.status, status));
  if (findingType) {
    conditions.push(eq(researchFindings.findingType, findingType));
  }
  const rows = await db
    .select({
      finding: researchFindings,
      subjectName: entities.canonicalName,
      relatedName: relatedEntity.canonicalName,
    })
    .from(researchFindings)
    .innerJoin(entities, eq(researchFindings.subjectEntityId, entities.id))
    .leftJoin(
      relatedEntity,
      eq(researchFindings.proposedRelatedEntityId, relatedEntity.id),
    )
    .where(and(...conditions))
    .orderBy(desc(researchFindings.createdAt), desc(researchFindings.id))
    .limit(limit);
  const rootByFinding = new Map<string, string>();
  for (const row of rows) {
    rootByFinding.set(
      row.finding.id,
      (await resolveRoot(db, row.finding.id)).id,
    );
  }
  const roots = [...new Set(rootByFinding.values())];
  const evidenceCounts =
    roots.length > 0
      ? await db
          .select({
            rootId: sql<
              string | null
            >`${evidenceItems.provenance}->>'researchFindingId'`,
            value: count(),
          })
          .from(evidenceItems)
          .where(
            inArray(
              sql`${evidenceItems.provenance}->>'researchFindingId'`,
              roots,
            ),
          )
          .groupBy(sql`${evidenceItems.provenance}->>'researchFindingId'`)
      : [];
  const evidenceByRoot = new Map(
    evidenceCounts
      .filter(
        (row): row is { rootId: string; value: number } => row.rootId !== null,
      )
      .map((row) => [row.rootId, Number(row.value)]),
  );
  const findingIds = rows.map((row) => row.finding.id);
  const dependencyCounts =
    findingIds.length > 0
      ? await db
          .select({
            findingId: researchFindingDependencies.findingId,
            value: countDistinct(
              researchFindingDependencies.dependsOnFindingId,
            ),
          })
          .from(researchFindingDependencies)
          .where(inArray(researchFindingDependencies.findingId, findingIds))
          .groupBy(researchFindingDependencies.findingId)
      : [];
  const dependenciesByFinding = new Map(
    dependencyCounts.map((row) => [row.findingId, Number(row.value)]),
  );
  return rows.map((row) => ({
    id: row.finding.id,
    subjectEntityId: row.finding.subjectEntityId,
    subjectEntityName: row.subjectName,
    findingType: row.finding.findingType,
    proposedRelationshipType: row.finding.proposedRelationshipType,
    proposedRelatedEntityId: row.finding.proposedRelatedEntityId,
    proposedRelatedEntityName: row.relatedName ?? null,
    summary: row.finding.summary,
    methodologyVersion: row.finding.methodologyVersion,
    researcherLabel: row.finding.researcherLabel,
    researcherUserId: row.finding.researcherUserId,
    status: row.finding.status,
    statusReason: row.finding.statusReason,
    supersedesId: row.finding.supersedesId,
    rootFindingId: rootByFinding.get(row.finding.id) ?? row.finding.id,
    createdAt: row.finding.createdAt,
    evidenceCount:
      evidenceByRoot.get(rootByFinding.get(row.finding.id) ?? "") ?? 0,
    dependencyCount: dependenciesByFinding.get(row.finding.id) ?? 0,
  }));
}

/**
 * Publisher-facing research view. Findings are grouped by status and
 * proposals stay explicitly unverified until a human verifies them.
 */
export async function getPublisherResearchView(
  entityId: string,
): Promise<PublisherResearchView> {
  const id = z.string().uuid().parse(entityId);
  const [entity] = await db
    .select({ id: entities.id, name: entities.canonicalName })
    .from(entities)
    .where(eq(entities.id, id))
    .limit(1);
  if (!entity) {
    throw new ResearchFindingError(
      "Publisher entity was not found",
      "unknown_subject_entity",
      { subjectEntityId: id },
    );
  }
  const findings = await listResearchFindings({
    subjectEntityId: id,
    limit: 200,
  });
  const groups = {
    proposed: [],
    needs_more_evidence: [],
    escalated: [],
    verified: [],
    rejected: [],
  } as Record<ResearchFindingStatus, ResearchFindingSummary[]>;
  for (const finding of findings) groups[finding.status].push(finding);
  const counts = {
    proposed: groups.proposed.length,
    needs_more_evidence: groups.needs_more_evidence.length,
    escalated: groups.escalated.length,
    verified: groups.verified.length,
    rejected: groups.rejected.length,
  } satisfies Record<ResearchFindingStatus, number>;
  const proposals: ResearchProposal[] = findings
    .filter((finding) =>
      Boolean(
        finding.proposedRelationshipType || finding.proposedRelatedEntityId,
      ),
    )
    .map((finding) => ({
      findingId: finding.id,
      findingType: finding.findingType,
      proposedRelationshipType: finding.proposedRelationshipType,
      proposedRelatedEntityId: finding.proposedRelatedEntityId,
      proposedRelatedEntityName: finding.proposedRelatedEntityName,
      status: finding.status,
      evidenceState: finding.status === "verified" ? "verified" : "unverified",
      summary: finding.summary,
    }));
  const orientation = await getPublisherOrientationView(id);
  const verified = counts.verified > 0;
  return {
    subjectEntityId: entity.id,
    subjectEntityName: entity.name,
    state: verified ? "verified_research" : "no_verified_research",
    stateDisclosure: verified
      ? `${counts.verified} research finding(s) have been verified by a human reviewer.`
      : "No verified research exists for this publisher. Every finding below is an unverified proposal or a rejected/escalated record.",
    disclosure: researchProposalDisclosure,
    counts,
    groups,
    proposals,
    orientation,
  };
}

export type { EditorialOrientationCategory, OrientationState };
