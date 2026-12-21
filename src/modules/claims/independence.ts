import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  claimAssessments,
  claimEvidence,
  claims,
  evidenceItems,
} from "@/server/db/schema";
import type { ClaimAssessmentOutcome } from "@/modules/claims/assess";
import type {
  ClaimEvidenceRelation,
  ClaimReviewStatus,
} from "@/modules/claims/record";

/**
 * Deterministic evidence-origin grouping. This module never verifies a
 * source, an origin, or a claim: it only reports which supplied references
 * share recorded identifiers, and turns that into an explicit uncertainty
 * level with reasons.
 */

export const evidenceIndependenceLabels = [
  "independent",
  "same_publisher",
  "same_domain",
  "likely_syndicated",
  "unknown",
] as const;

export type EvidenceIndependenceLabel =
  (typeof evidenceIndependenceLabels)[number];

/**
 * Minimal evidence projection used for grouping. `provenance` may carry a
 * syndication fingerprint under `syndicationFingerprint`,
 * `syndicatedContentFingerprint`, or `contentFingerprint`; `independence` and
 * `directness` are preserved as recorded but are never treated as verified.
 */
export type EvidenceIndependenceItem = {
  id: string;
  sourceUrl: string;
  sourceEntityId?: string | null;
  contentItemId?: string | null;
  provenance?: Record<string, unknown> | null;
  independence?: string | null;
  directness?: string | null;
  syndicationFingerprint?: string | null;
};

export type EvidenceIndependenceEntry = {
  evidenceItemId: string;
  label: EvidenceIndependenceLabel;
  reason: string;
  sourceEntityId: string | null;
  urlHost: string | null;
  syndicationFingerprint: string | null;
  recordedIndependence: string | null;
  recordedDirectness: string | null;
};

export type EvidenceIndependenceSummary = {
  total: number;
  counts: Record<EvidenceIndependenceLabel, number>;
  /** Distinct connected origin groups among items with an origin identifier. */
  distinctOriginGroups: number;
  /** Items with no source entity, URL host, or syndication fingerprint. */
  unknownOriginCount: number;
  /** Deterministic grouping only; it is not a verification result. */
  method: "deterministic-origin-grouping-v1";
};

export type EvidenceIndependenceResult = {
  entries: EvidenceIndependenceEntry[];
  summary: EvidenceIndependenceSummary;
  note: string;
};

const syndicationProvenanceKeys = [
  "syndicationFingerprint",
  "syndicatedContentFingerprint",
  "contentFingerprint",
] as const;

function normalizedKey(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function urlHost(sourceUrl: string): string | null {
  try {
    const host = new URL(sourceUrl).hostname.toLowerCase().replace(/\.$/, "");
    return host.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

function syndicationFingerprint(item: EvidenceIndependenceItem): string | null {
  const explicit = normalizedKey(item.syndicationFingerprint);
  if (explicit) return explicit;
  for (const key of syndicationProvenanceKeys) {
    const value = item.provenance?.[key];
    if (typeof value === "string") {
      const normalized = normalizedKey(value);
      if (normalized) return normalized;
    }
  }
  return null;
}

function originKeys(item: EvidenceIndependenceItem): {
  publisher: string | null;
  domain: string | null;
  syndication: string | null;
} {
  return {
    publisher: normalizedKey(item.sourceEntityId),
    domain: urlHost(item.sourceUrl),
    syndication: syndicationFingerprint(item),
  };
}

function plural(count: number, singular: string): string {
  return `${count} other reference${count === 1 ? "" : "s"} ${singular}`;
}

/**
 * Groups evidence references by recorded origin and labels each one:
 * `likely_syndicated` when a syndication fingerprint is shared,
 * `same_publisher` when the source entity is shared, `same_domain` when the
 * URL host is shared, `unknown` when no origin identifier exists, and
 * `independent` when no shared origin is observed in the supplied set.
 *
 * Shared host or fingerprint is a grouping signal, not proof of ownership or
 * syndication, and `independent` is not a verification of independence.
 */
export function classifyEvidenceIndependence(input: {
  evidenceItems: EvidenceIndependenceItem[];
}): EvidenceIndependenceResult {
  const items = input.evidenceItems;
  const keys = items.map(originKeys);
  const publisherCounts = new Map<string, number>();
  const domainCounts = new Map<string, number>();
  const syndicationCounts = new Map<string, number>();
  for (const key of keys) {
    if (key.publisher) {
      publisherCounts.set(
        key.publisher,
        (publisherCounts.get(key.publisher) ?? 0) + 1,
      );
    }
    if (key.domain) {
      domainCounts.set(key.domain, (domainCounts.get(key.domain) ?? 0) + 1);
    }
    if (key.syndication) {
      syndicationCounts.set(
        key.syndication,
        (syndicationCounts.get(key.syndication) ?? 0) + 1,
      );
    }
  }

  // Union items that share any recorded origin identifier so the summary
  // reports connected groups rather than raw identifier counts.
  const parent = items.map((_, index) => index);
  const find = (index: number): number => {
    let current = index;
    while (parent[current] !== current) current = parent[current] ?? current;
    return current;
  };
  const union = (left: number, right: number) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parent[rightRoot] = leftRoot;
  };
  const firstByKey = new Map<string, number>();
  keys.forEach((key, index) => {
    for (const [scope, value] of [
      ["publisher", key.publisher],
      ["domain", key.domain],
      ["syndication", key.syndication],
    ] as const) {
      if (!value) continue;
      const composite = `${scope}:${value}`;
      const first = firstByKey.get(composite);
      if (first === undefined) firstByKey.set(composite, index);
      else union(first, index);
    }
  });
  const components = new Map<number, number[]>();
  items.forEach((_, index) => {
    const root = find(index);
    components.set(root, [...(components.get(root) ?? []), index]);
  });

  const entries = items.map((item, index): EvidenceIndependenceEntry => {
    const key = keys[index] ?? {
      publisher: null,
      domain: null,
      syndication: null,
    };
    const syndicationMatches = key.syndication
      ? (syndicationCounts.get(key.syndication) ?? 1) - 1
      : 0;
    const publisherMatches = key.publisher
      ? (publisherCounts.get(key.publisher) ?? 1) - 1
      : 0;
    const domainMatches = key.domain
      ? (domainCounts.get(key.domain) ?? 1) - 1
      : 0;
    let label: EvidenceIndependenceLabel;
    let reason: string;
    if (syndicationMatches > 0) {
      label = "likely_syndicated";
      reason = `Shares a syndicated content fingerprint with ${plural(syndicationMatches, "item(s)")}.`;
    } else if (publisherMatches > 0) {
      label = "same_publisher";
      reason = `Shares the source entity with ${plural(publisherMatches, "item(s)")}.`;
    } else if (key.domain && domainMatches > 0) {
      label = "same_domain";
      reason = `Shares the URL host ${key.domain} with ${plural(domainMatches, "item(s)")}.`;
    } else if (!key.publisher && !key.domain && !key.syndication) {
      label = "unknown";
      reason =
        "No source entity, URL host, or syndication fingerprint is recorded.";
    } else {
      label = "independent";
      reason =
        "No shared origin identifier is observed among the supplied references.";
    }
    return {
      evidenceItemId: item.id,
      label,
      reason,
      sourceEntityId: key.publisher,
      urlHost: key.domain,
      syndicationFingerprint: key.syndication,
      recordedIndependence: normalizedKey(item.independence),
      recordedDirectness: normalizedKey(item.directness),
    };
  });

  const counts = Object.fromEntries(
    evidenceIndependenceLabels.map((label) => [label, 0]),
  ) as Record<EvidenceIndependenceLabel, number>;
  for (const entry of entries) counts[entry.label] += 1;
  const unknownOriginCount = entries.filter(
    (entry) =>
      !entry.sourceEntityId && !entry.urlHost && !entry.syndicationFingerprint,
  ).length;
  const distinctOriginGroups = [...components.values()].filter((members) =>
    members.some((index) => {
      const key = keys[index];
      return Boolean(key?.publisher || key?.domain || key?.syndication);
    }),
  ).length;

  return {
    entries,
    summary: {
      total: entries.length,
      counts,
      distinctOriginGroups,
      unknownOriginCount,
      method: "deterministic-origin-grouping-v1",
    },
    note: "Deterministic origin grouping only: shared identifiers are not proof of ownership, syndication, or independence, and this result is not verification.",
  };
}

export type ClaimUncertaintyLevel = "high" | "medium" | "low";

export type ClaimUncertaintyDerivationInput = {
  evidenceCount: number;
  distinctOriginGroups: number;
  unknownOriginCount: number;
  supportingCount: number;
  contradictingCount: number;
  qualifyingCount: number;
  inconclusiveCount: number;
  latestAssessmentOutcome: ClaimAssessmentOutcome | null;
  latestAssessmentReviewStatus: ClaimReviewStatus | null;
};

export type ClaimUncertaintyDerivation = {
  level: ClaimUncertaintyLevel;
  reasons: string[];
};

const uncertaintyRank: Record<ClaimUncertaintyLevel, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

/**
 * Documented uncertainty rules. The level describes the evidence state, not
 * the truth of the claim:
 * - no evidence, all-unknown origins, a supporting/contradicting conflict, or
 *   a latest `mixed` outcome is high;
 * - a single origin group can never be low (one publisher is one origin);
 * - any unknown origin, contradiction, missing/unreviewed assessment, or
 *   unresolved/insufficient outcome is at least medium;
 * - otherwise low.
 */
export function deriveClaimUncertainty(
  input: ClaimUncertaintyDerivationInput,
): ClaimUncertaintyDerivation {
  const reasons: string[] = [];
  let level: ClaimUncertaintyLevel = "low";
  const raise = (next: ClaimUncertaintyLevel, reason: string) => {
    reasons.push(reason);
    if (uncertaintyRank[next] > uncertaintyRank[level]) level = next;
  };

  if (input.evidenceCount === 0) {
    raise("high", "No evidence is linked to this claim.");
  }
  if (input.supportingCount > 0 && input.contradictingCount > 0) {
    raise(
      "high",
      "Supporting and contradicting evidence coexist, so the claim is contested.",
    );
  }
  if (input.latestAssessmentOutcome === "mixed") {
    raise("high", "The latest assessment outcome is mixed.");
  }
  if (
    input.evidenceCount > 0 &&
    input.unknownOriginCount === input.evidenceCount
  ) {
    raise(
      "high",
      "Every linked reference lacks an identifiable origin, so independence cannot be grouped.",
    );
  }
  if (input.evidenceCount > 0 && input.distinctOriginGroups <= 1) {
    raise(
      "medium",
      "All linked references trace to a single origin group; a single origin can never be low uncertainty.",
    );
  }
  if (
    input.unknownOriginCount > 0 &&
    input.unknownOriginCount < input.evidenceCount
  ) {
    raise(
      "medium",
      `${input.unknownOriginCount} linked reference(s) lack an identifiable origin.`,
    );
  }
  if (input.contradictingCount > 0 && input.supportingCount === 0) {
    raise("medium", "Contradicting evidence is present.");
  }
  if (input.latestAssessmentOutcome === null) {
    raise("medium", "No assessment has been recorded for this claim.");
  }
  if (
    input.latestAssessmentOutcome === "unresolved" ||
    input.latestAssessmentOutcome === "insufficient_evidence"
  ) {
    raise(
      "medium",
      `The latest assessment outcome is ${input.latestAssessmentOutcome}.`,
    );
  }
  if (
    input.latestAssessmentReviewStatus !== null &&
    input.latestAssessmentReviewStatus !== "reviewed"
  ) {
    raise(
      "medium",
      `The latest assessment is not reviewed (status ${input.latestAssessmentReviewStatus}).`,
    );
  }
  if (reasons.length === 0) {
    reasons.push(
      "Multiple origin groups are linked, no contradiction is recorded, and the latest assessment is reviewed.",
    );
  }
  return { level, reasons };
}

export type ClaimUncertaintySummary = {
  claimId: string;
  claimReviewStatus: ClaimReviewStatus;
  evidenceCount: number;
  /** Distinct deterministic origin groups; not verified independence. */
  independentOriginCount: number;
  unknownOriginCount: number;
  supportingCount: number;
  contradictingCount: number;
  qualifyingCount: number;
  inconclusiveCount: number;
  originCounts: Record<EvidenceIndependenceLabel, number>;
  latestAssessment: {
    id: string;
    outcome: ClaimAssessmentOutcome;
    reviewStatus: ClaimReviewStatus;
    assessedAt: Date;
    supersedesAssessmentId: string | null;
  } | null;
  lifecycleState: ClaimReviewStatus | "unassessed";
  uncertaintyLevel: ClaimUncertaintyLevel;
  uncertaintyReasons: string[];
  limitations: string[];
};

type EvidenceLinkRow = EvidenceIndependenceItem & {
  relation: ClaimEvidenceRelation;
};

async function loadClaimState(claimId: string): Promise<{
  claim: { id: string; reviewStatus: ClaimReviewStatus };
  evidence: EvidenceLinkRow[];
  latestAssessment: ClaimUncertaintySummary["latestAssessment"];
}> {
  const [[claim], evidence, [latest]] = await Promise.all([
    db
      .select({ id: claims.id, reviewStatus: claims.reviewStatus })
      .from(claims)
      .where(eq(claims.id, claimId))
      .limit(1),
    db
      .select({
        id: evidenceItems.id,
        sourceUrl: evidenceItems.sourceUrl,
        sourceEntityId: evidenceItems.sourceEntityId,
        contentItemId: evidenceItems.contentItemId,
        provenance: evidenceItems.provenance,
        independence: evidenceItems.independence,
        directness: evidenceItems.directness,
        relation: claimEvidence.relation,
      })
      .from(claimEvidence)
      .innerJoin(
        evidenceItems,
        eq(claimEvidence.evidenceItemId, evidenceItems.id),
      )
      .where(eq(claimEvidence.claimId, claimId)),
    db
      .select({
        id: claimAssessments.id,
        outcome: claimAssessments.outcome,
        reviewStatus: claimAssessments.reviewStatus,
        assessedAt: claimAssessments.assessedAt,
        supersedesAssessmentId: claimAssessments.supersedesAssessmentId,
      })
      .from(claimAssessments)
      .where(eq(claimAssessments.claimId, claimId))
      .orderBy(
        desc(claimAssessments.assessedAt),
        desc(claimAssessments.createdAt),
      )
      .limit(1),
  ]);
  if (!claim) throw new Error("Claim was not found");
  return {
    claim,
    evidence,
    latestAssessment: latest ?? null,
  };
}

/**
 * Reads the claim's canonical evidence links and assessments and summarizes
 * their state. The uncertainty level is derived by `deriveClaimUncertainty`;
 * it is never a truth value or a substitute for review.
 */
export async function summarizeClaimUncertainty(input: {
  claimId: string;
}): Promise<ClaimUncertaintySummary> {
  const claimId = z.string().uuid().parse(input.claimId);
  const state = await loadClaimState(claimId);
  const classification = classifyEvidenceIndependence({
    evidenceItems: state.evidence,
  });
  const countRelation = (relation: ClaimEvidenceRelation) =>
    state.evidence.filter((item) => item.relation === relation).length;
  const supportingCount = countRelation("supports");
  const contradictingCount = countRelation("contradicts");
  const qualifyingCount = countRelation("qualifies");
  const inconclusiveCount = countRelation("inconclusive");
  const derivation = deriveClaimUncertainty({
    evidenceCount: state.evidence.length,
    distinctOriginGroups: classification.summary.distinctOriginGroups,
    unknownOriginCount: classification.summary.unknownOriginCount,
    supportingCount,
    contradictingCount,
    qualifyingCount,
    inconclusiveCount,
    latestAssessmentOutcome: state.latestAssessment?.outcome ?? null,
    latestAssessmentReviewStatus: state.latestAssessment?.reviewStatus ?? null,
  });
  return {
    claimId,
    claimReviewStatus: state.claim.reviewStatus,
    evidenceCount: state.evidence.length,
    independentOriginCount: classification.summary.distinctOriginGroups,
    unknownOriginCount: classification.summary.unknownOriginCount,
    supportingCount,
    contradictingCount,
    qualifyingCount,
    inconclusiveCount,
    originCounts: classification.summary.counts,
    latestAssessment: state.latestAssessment,
    lifecycleState: state.latestAssessment?.reviewStatus ?? "unassessed",
    uncertaintyLevel: derivation.level,
    uncertaintyReasons: derivation.reasons,
    limitations: [
      "Origin grouping uses recorded identifiers only and does not verify independence.",
      "Uncertainty describes the evidence state; it is not a truth value for the claim.",
    ],
  };
}

export const claimReassessmentProposalInputSchema = z.object({
  claimId: z.string().uuid(),
  reason: z.string().trim().min(10).max(2000),
  actorLabel: z.string().trim().min(1).max(200),
  actorUserId: z.string().uuid().nullish(),
});

export type ClaimReassessmentProposalInput = z.input<
  typeof claimReassessmentProposalInputSchema
>;

export type ClaimReassessmentProposal = {
  claimId: string;
  reason: string;
  actorLabel: string;
  auditEventId: string;
  proposedAt: Date;
  claimReviewStatus: ClaimReviewStatus;
  latestAssessment: ClaimUncertaintySummary["latestAssessment"];
  lifecycleState: ClaimReviewStatus | "unassessed";
  uncertaintyLevel: ClaimUncertaintyLevel;
  evidenceSummary: {
    evidenceCount: number;
    independentOriginCount: number;
    supportingCount: number;
    contradictingCount: number;
    qualifyingCount: number;
    inconclusiveCount: number;
  };
  evidenceNeeded: string[];
};

function evidenceNeeded(summary: ClaimUncertaintySummary): string[] {
  const needed: string[] = [];
  if (summary.evidenceCount === 0) {
    needed.push(
      "At least one linked evidence item with a documented origin (source entity or URL).",
    );
  }
  if (summary.evidenceCount > 0 && summary.independentOriginCount <= 1) {
    needed.push(
      "Evidence from an origin independent of the existing references.",
    );
  }
  if (summary.supportingCount > 0 && summary.contradictingCount > 0) {
    needed.push(
      "Evidence that resolves the conflict between supporting and contradicting references.",
    );
  }
  if (summary.unknownOriginCount > 0) {
    needed.push(
      "Provenance (source entity, URL host, or syndication fingerprint) for references with unknown origin.",
    );
  }
  if (summary.latestAssessment === null) {
    needed.push(
      "A recorded assessment that cites the linked evidence and a methodology version.",
    );
  } else {
    if (summary.latestAssessment.reviewStatus !== "reviewed") {
      needed.push(
        `Review of the latest assessment (currently ${summary.latestAssessment.reviewStatus}).`,
      );
    }
    if (
      summary.latestAssessment.outcome === "unresolved" ||
      summary.latestAssessment.outcome === "insufficient_evidence" ||
      summary.latestAssessment.outcome === "mixed"
    ) {
      needed.push(
        `New evidence addressing the ${summary.latestAssessment.outcome} points in the latest assessment.`,
      );
    }
  }
  if (needed.length === 0) {
    needed.push(
      "No new evidence is required for a further assessment unless the recorded outcome changes.",
    );
  }
  return needed;
}

/**
 * Appends a `claim.reassessment.proposed` audit event and reports the current
 * assessment state plus the evidence a reassessment would need. It never
 * creates, updates, or supersedes an assessment.
 */
export async function proposeClaimReassessment(
  input: ClaimReassessmentProposalInput,
): Promise<ClaimReassessmentProposal> {
  const parsed = claimReassessmentProposalInputSchema.parse(input);
  const summary = await summarizeClaimUncertainty({ claimId: parsed.claimId });
  const needed = evidenceNeeded(summary);
  const [auditEvent] = await db
    .insert(auditEvents)
    .values({
      actorUserId: parsed.actorUserId ?? null,
      action: "claim.reassessment.proposed",
      targetType: "claim",
      targetId: parsed.claimId,
      metadata: {
        reason: parsed.reason,
        actorLabel: parsed.actorLabel,
        latestAssessmentId: summary.latestAssessment?.id ?? null,
        latestAssessmentOutcome: summary.latestAssessment?.outcome ?? null,
        uncertaintyLevel: summary.uncertaintyLevel,
        evidenceNeeded: needed,
      },
    })
    .returning({ id: auditEvents.id, createdAt: auditEvents.createdAt });
  if (!auditEvent) throw new Error("Reassessment proposal could not be stored");
  return {
    claimId: parsed.claimId,
    reason: parsed.reason,
    actorLabel: parsed.actorLabel,
    auditEventId: auditEvent.id,
    proposedAt: auditEvent.createdAt,
    claimReviewStatus: summary.claimReviewStatus,
    latestAssessment: summary.latestAssessment,
    lifecycleState: summary.lifecycleState,
    uncertaintyLevel: summary.uncertaintyLevel,
    evidenceSummary: {
      evidenceCount: summary.evidenceCount,
      independentOriginCount: summary.independentOriginCount,
      supportingCount: summary.supportingCount,
      contradictingCount: summary.contradictingCount,
      qualifyingCount: summary.qualifyingCount,
      inconclusiveCount: summary.inconclusiveCount,
    },
    evidenceNeeded: needed,
  };
}

export const claimCorrectionKinds = [
  "assessment_recorded",
  "assessment_superseded",
  "reassessment_proposed",
] as const;

export type ClaimCorrectionKind = (typeof claimCorrectionKinds)[number];

export type ClaimCorrectionEntry = {
  id: string;
  kind: ClaimCorrectionKind;
  occurredAt: Date;
  assessmentId: string | null;
  supersedesAssessmentId: string | null;
  outcome: ClaimAssessmentOutcome | null;
  reviewStatus: ClaimReviewStatus | null;
  actorLabel: string | null;
  reason: string | null;
};

export type ClaimCorrectionList = {
  claimId: string;
  limit: number;
  total: number;
  entries: ClaimCorrectionEntry[];
};

export const claimCorrectionDefaultLimit = 25;
export const claimCorrectionMaxLimit = 200;

/**
 * Reads the append-only correction history: every assessment in the
 * supersession chain plus claim-targeted audit events for reassessment
 * proposals. Entries are ordered newest first with the entry id as a
 * deterministic tie-break.
 */
export async function listClaimCorrections(input: {
  claimId: string;
  limit?: number;
}): Promise<ClaimCorrectionList> {
  const claimId = z.string().uuid().parse(input.claimId);
  const limit = Math.max(
    1,
    Math.min(
      claimCorrectionMaxLimit,
      Math.trunc(input.limit ?? claimCorrectionDefaultLimit),
    ),
  );
  const [[claim], assessments, audits] = await Promise.all([
    db
      .select({ id: claims.id })
      .from(claims)
      .where(eq(claims.id, claimId))
      .limit(1),
    db
      .select({
        id: claimAssessments.id,
        outcome: claimAssessments.outcome,
        reviewStatus: claimAssessments.reviewStatus,
        rationale: claimAssessments.rationale,
        supersedesAssessmentId: claimAssessments.supersedesAssessmentId,
        assessedAt: claimAssessments.assessedAt,
      })
      .from(claimAssessments)
      .where(eq(claimAssessments.claimId, claimId)),
    db
      .select({
        id: auditEvents.id,
        action: auditEvents.action,
        metadata: auditEvents.metadata,
        createdAt: auditEvents.createdAt,
      })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.targetType, "claim"),
          eq(auditEvents.targetId, claimId),
          eq(auditEvents.action, "claim.reassessment.proposed"),
        ),
      ),
  ]);
  if (!claim) throw new Error("Claim was not found");
  const entries: ClaimCorrectionEntry[] = [
    ...assessments.map((assessment): ClaimCorrectionEntry => ({
      id: `assessment:${assessment.id}`,
      kind: assessment.supersedesAssessmentId
        ? "assessment_superseded"
        : "assessment_recorded",
      occurredAt: assessment.assessedAt,
      assessmentId: assessment.id,
      supersedesAssessmentId: assessment.supersedesAssessmentId,
      outcome: assessment.outcome,
      reviewStatus: assessment.reviewStatus,
      actorLabel: null,
      reason: assessment.rationale,
    })),
    ...audits.map((audit): ClaimCorrectionEntry => {
      const metadata = audit.metadata as Record<string, unknown>;
      return {
        id: `audit:${audit.id}`,
        kind: "reassessment_proposed",
        occurredAt: audit.createdAt,
        assessmentId: null,
        supersedesAssessmentId: null,
        outcome: null,
        reviewStatus: null,
        actorLabel:
          typeof metadata.actorLabel === "string" ? metadata.actorLabel : null,
        reason: typeof metadata.reason === "string" ? metadata.reason : null,
      };
    }),
  ].sort(
    (left, right) =>
      right.occurredAt.getTime() - left.occurredAt.getTime() ||
      left.id.localeCompare(right.id),
  );
  return {
    claimId,
    limit,
    total: entries.length,
    entries: entries.slice(0, limit),
  };
}
