import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  claimAssessmentEvidence,
  claimAssessmentOutcomeEnum,
  claimAssessments,
  claimEvidence,
  claims,
  evidenceItems,
  methodologyVersions,
} from "@/server/db/schema";
import {
  claimAssessmentProposalSchema,
  type ClaimAssessmentProposal,
} from "@/domain/claim-assessment";
import type { ClaimReviewStatus } from "@/modules/claims/record";

export const claimAssessmentOutcomes = claimAssessmentOutcomeEnum.enumValues;
export type ClaimAssessmentOutcome = (typeof claimAssessmentOutcomes)[number];
export type ClaimAssessmentRelation =
  ClaimAssessmentProposal["evidence"][number]["relation"];

export type ClaimAssessmentRecordInput = {
  claimId: string;
  outcome: ClaimAssessmentOutcome;
  rationale: string;
  methodologyVersionId: string;
  reviewerLabel?: string;
  reviewerUserId?: string | null;
  evidenceLinks: Array<{
    evidenceItemId: string;
    relation: ClaimAssessmentRelation;
    rationale: string;
  }>;
  actorLabel?: string;
  initiatedByUserId?: string | null;
};

export type ClaimAssessmentEvidenceSummary = {
  evidenceItemId: string;
  relation: ClaimAssessmentRelation;
  rationale: string;
  /** True when the canonical claim_evidence link already existed. */
  reusedClaimEvidence: boolean;
};

export type ClaimAssessmentSummary = {
  id: string;
  claimId: string;
  outcome: ClaimAssessmentOutcome;
  rationale: string;
  methodologyVersionId: string;
  confidence: number | null;
  reviewStatus: ClaimReviewStatus;
  reviewerUserId: string | null;
  reviewerLabel: string | null;
  supersedesAssessmentId: string | null;
  assessedAt: Date;
  evidenceLinks: ClaimAssessmentEvidenceSummary[];
};

export type ClaimAssessmentListEntry = {
  id: string;
  claimId: string;
  outcome: ClaimAssessmentOutcome;
  rationale: string;
  methodologyVersionId: string;
  confidence: number | null;
  reviewStatus: ClaimReviewStatus;
  reviewerUserId: string | null;
  supersedesAssessmentId: string | null;
  assessedAt: Date;
  createdAt: Date;
  evidenceCount: number;
};

export type ClaimWithAssessmentState = {
  id: string;
  normalizedClaim: string;
  sourceContentItemId: string | null;
  reviewStatus: ClaimReviewStatus;
  createdAt: Date;
  assessmentCount: number;
  latestAssessment: {
    id: string;
    outcome: ClaimAssessmentOutcome;
    reviewStatus: ClaimReviewStatus;
    assessedAt: Date;
  } | null;
};

/**
 * Appends a claim assessment, reusing the existing claim_assessments,
 * claim_assessment_evidence, and claim_evidence tables. A prior assessment is
 * superseded by reference from the new row; it is never updated or deleted.
 */
export async function recordClaimAssessment(
  input: ClaimAssessmentRecordInput,
): Promise<ClaimAssessmentSummary> {
  const claimId = z.string().uuid().parse(input.claimId);
  const proposal = claimAssessmentProposalSchema.parse({
    outcome: input.outcome,
    rationale: input.rationale,
    methodologyVersionId: input.methodologyVersionId,
    evidence: input.evidenceLinks,
  });
  const reviewerLabel = z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .parse(input.reviewerLabel);
  const reviewerUserId = z
    .string()
    .uuid()
    .nullish()
    .parse(input.reviewerUserId ?? null);

  return db.transaction(async (transaction) => {
    const [claim] = await transaction
      .select({ id: claims.id })
      .from(claims)
      .where(eq(claims.id, claimId))
      .limit(1)
      .for("update");
    if (!claim) throw new Error("Claim was not found");
    const [methodology] = await transaction
      .select({ id: methodologyVersions.id })
      .from(methodologyVersions)
      .where(eq(methodologyVersions.id, proposal.methodologyVersionId))
      .limit(1);
    if (!methodology) throw new Error("Methodology version was not found");
    const evidenceIds = proposal.evidence.map((item) => item.evidenceItemId);
    const existingEvidence = await transaction
      .select({ id: evidenceItems.id })
      .from(evidenceItems)
      .where(inArray(evidenceItems.id, evidenceIds));
    if (existingEvidence.length !== evidenceIds.length) {
      throw new Error("One or more evidence records do not exist");
    }

    const [previous] = await transaction
      .select({ id: claimAssessments.id })
      .from(claimAssessments)
      .where(eq(claimAssessments.claimId, claimId))
      .orderBy(
        desc(claimAssessments.assessedAt),
        desc(claimAssessments.createdAt),
      )
      .limit(1);

    const [assessment] = await transaction
      .insert(claimAssessments)
      .values({
        claimId,
        outcome: proposal.outcome,
        rationale: proposal.rationale,
        methodologyVersionId: proposal.methodologyVersionId,
        reviewStatus: "under_review",
        reviewedByUserId: reviewerUserId,
        supersedesAssessmentId: previous?.id ?? null,
      })
      .returning();
    if (!assessment) throw new Error("Claim assessment could not be stored");

    await transaction.insert(claimAssessmentEvidence).values(
      proposal.evidence.map((item) => ({
        assessmentId: assessment.id,
        evidenceItemId: item.evidenceItemId,
        relation: item.relation,
        rationale: item.rationale,
        confidence: item.confidence ?? null,
      })),
    );

    const evidenceLinks: ClaimAssessmentEvidenceSummary[] = [];
    for (const item of proposal.evidence) {
      const [linked] = await transaction
        .insert(claimEvidence)
        .values({
          claimId,
          evidenceItemId: item.evidenceItemId,
          relation: item.relation,
          rationale: item.rationale,
          reviewStatus: "under_review",
        })
        .onConflictDoNothing()
        .returning({ evidenceItemId: claimEvidence.evidenceItemId });
      evidenceLinks.push({
        evidenceItemId: item.evidenceItemId,
        relation: item.relation,
        rationale: item.rationale,
        reusedClaimEvidence: !linked,
      });
    }

    await transaction.insert(auditEvents).values({
      actorUserId: input.initiatedByUserId ?? reviewerUserId ?? null,
      action: "claim.assessment.recorded",
      targetType: "claim",
      targetId: claimId,
      metadata: {
        assessmentId: assessment.id,
        outcome: proposal.outcome,
        methodologyVersionId: proposal.methodologyVersionId,
        supersedesAssessmentId: assessment.supersedesAssessmentId,
        evidenceCount: proposal.evidence.length,
        reviewerLabel: reviewerLabel ?? null,
        actorLabel: input.actorLabel ?? null,
      },
    });

    return {
      id: assessment.id,
      claimId,
      outcome: proposal.outcome,
      rationale: proposal.rationale,
      methodologyVersionId: proposal.methodologyVersionId,
      confidence: assessment.confidence,
      reviewStatus: assessment.reviewStatus,
      reviewerUserId: assessment.reviewedByUserId,
      reviewerLabel: reviewerLabel ?? null,
      supersedesAssessmentId: assessment.supersedesAssessmentId,
      assessedAt: assessment.assessedAt,
      evidenceLinks,
    };
  });
}

/** Explicit projection of a claim's assessment history, newest first. */
export async function listAssessmentsForClaim(
  claimId: string,
  limit = 50,
): Promise<ClaimAssessmentListEntry[]> {
  const id = z.string().uuid().parse(claimId);
  const bounded = Math.max(1, Math.min(200, Math.trunc(limit)));
  return db
    .select({
      id: claimAssessments.id,
      claimId: claimAssessments.claimId,
      outcome: claimAssessments.outcome,
      rationale: claimAssessments.rationale,
      methodologyVersionId: claimAssessments.methodologyVersionId,
      confidence: claimAssessments.confidence,
      reviewStatus: claimAssessments.reviewStatus,
      reviewerUserId: claimAssessments.reviewedByUserId,
      supersedesAssessmentId: claimAssessments.supersedesAssessmentId,
      assessedAt: claimAssessments.assessedAt,
      createdAt: claimAssessments.createdAt,
      evidenceCount: db.$count(
        claimAssessmentEvidence,
        eq(claimAssessmentEvidence.assessmentId, claimAssessments.id),
      ),
    })
    .from(claimAssessments)
    .where(eq(claimAssessments.claimId, id))
    .orderBy(
      desc(claimAssessments.assessedAt),
      desc(claimAssessments.createdAt),
    )
    .limit(bounded);
}

/** Claims with their latest assessment state, newest claims first. */
export async function listClaimsWithAssessmentState(
  limit = 50,
): Promise<ClaimWithAssessmentState[]> {
  const bounded = Math.max(1, Math.min(200, Math.trunc(limit)));
  const claimRows = await db
    .select({
      id: claims.id,
      normalizedClaim: claims.normalizedClaim,
      sourceContentItemId: claims.sourceContentItemId,
      reviewStatus: claims.reviewStatus,
      createdAt: claims.createdAt,
    })
    .from(claims)
    .orderBy(desc(claims.createdAt), desc(claims.id))
    .limit(bounded);
  if (claimRows.length === 0) return [];
  const assessmentRows = await db
    .select({
      id: claimAssessments.id,
      claimId: claimAssessments.claimId,
      outcome: claimAssessments.outcome,
      reviewStatus: claimAssessments.reviewStatus,
      assessedAt: claimAssessments.assessedAt,
    })
    .from(claimAssessments)
    .where(
      inArray(
        claimAssessments.claimId,
        claimRows.map((claim) => claim.id),
      ),
    )
    .orderBy(
      desc(claimAssessments.assessedAt),
      desc(claimAssessments.createdAt),
    );
  const byClaim = new Map<
    string,
    {
      count: number;
      latest: ClaimWithAssessmentState["latestAssessment"];
    }
  >();
  for (const assessment of assessmentRows) {
    const current = byClaim.get(assessment.claimId);
    if (current) {
      current.count += 1;
    } else {
      byClaim.set(assessment.claimId, {
        count: 1,
        latest: {
          id: assessment.id,
          outcome: assessment.outcome,
          reviewStatus: assessment.reviewStatus,
          assessedAt: assessment.assessedAt,
        },
      });
    }
  }
  return claimRows.map((claim) => ({
    ...claim,
    assessmentCount: byClaim.get(claim.id)?.count ?? 0,
    latestAssessment: byClaim.get(claim.id)?.latest ?? null,
  }));
}
