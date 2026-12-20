import { and, count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  claimAssessments,
  claimEvidence,
  claims,
  contentItems,
  entities,
  sourceEndpoints,
} from "@/server/db/schema";
import {
  claimReviewStatuses,
  type ClaimReviewStatus,
} from "@/modules/claims/record";
import {
  presentPublisherName,
  resolvedPublisherName,
} from "@/modules/articles/queries";
import { cleanDisplayText } from "@/modules/articles/text";

export type ClaimLatestAssessment = {
  id: string;
  outcome: string;
  reviewStatus: string;
  assessedAt: Date;
};

export type ClaimDetailEntry = {
  id: string;
  normalizedClaim: string;
  reviewStatus: ClaimReviewStatus;
  createdAt: Date;
  sourceContentItemId: string | null;
  sourceArticleTitle: string | null;
  sourcePublisherName: string | null;
  evidenceLinkCount: number;
  latestAssessment: ClaimLatestAssessment | null;
};

export type ClaimDetailList = {
  limit: number;
  filters: {
    contentItemId: string | null;
    reviewStatus: ClaimReviewStatus | null;
  };
  total: number;
  rows: ClaimDetailEntry[];
};

export const claimDetailReadMaxLimit = 100;
export const claimDetailReadDefaultLimit = 25;

/**
 * Bounded, UI-ready claim read. The projection carries no assessment payloads
 * or credential material, and counts come from the canonical link tables.
 */
export async function listClaimsWithDetails(
  input: {
    limit?: number;
    contentItemId?: string;
    reviewStatus?: ClaimReviewStatus;
  } = {},
): Promise<ClaimDetailList> {
  const limit = Math.max(
    1,
    Math.min(
      claimDetailReadMaxLimit,
      Math.trunc(input.limit ?? claimDetailReadDefaultLimit),
    ),
  );
  const contentItemId = input.contentItemId
    ? z.string().uuid().parse(input.contentItemId)
    : null;
  const reviewStatus = input.reviewStatus
    ? z.enum(claimReviewStatuses).parse(input.reviewStatus)
    : null;
  const conditions = [];
  if (contentItemId) {
    conditions.push(eq(claims.sourceContentItemId, contentItemId));
  }
  if (reviewStatus) conditions.push(eq(claims.reviewStatus, reviewStatus));
  const where = conditions.length ? and(...conditions) : undefined;
  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select({
        id: claims.id,
        normalizedClaim: claims.normalizedClaim,
        reviewStatus: claims.reviewStatus,
        createdAt: claims.createdAt,
        sourceContentItemId: claims.sourceContentItemId,
        sourceArticleTitle: contentItems.title,
        sourcePublisherName: resolvedPublisherName,
        evidenceLinkCount: db.$count(
          claimEvidence,
          eq(claimEvidence.claimId, claims.id),
        ),
      })
      .from(claims)
      .leftJoin(contentItems, eq(claims.sourceContentItemId, contentItems.id))
      .leftJoin(
        sourceEndpoints,
        eq(contentItems.endpointId, sourceEndpoints.id),
      )
      .leftJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
      .where(where)
      .orderBy(desc(claims.createdAt), desc(claims.id))
      .limit(limit),
    db.select({ value: count() }).from(claims).where(where),
  ]);
  const assessmentRows =
    rows.length > 0
      ? await db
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
              rows.map((row) => row.id),
            ),
          )
          .orderBy(
            desc(claimAssessments.assessedAt),
            desc(claimAssessments.createdAt),
          )
      : [];
  const latestByClaim = new Map<string, ClaimLatestAssessment>();
  for (const assessment of assessmentRows) {
    if (latestByClaim.has(assessment.claimId)) continue;
    latestByClaim.set(assessment.claimId, {
      id: assessment.id,
      outcome: assessment.outcome,
      reviewStatus: assessment.reviewStatus,
      assessedAt: assessment.assessedAt,
    });
  }
  return {
    limit,
    filters: { contentItemId, reviewStatus },
    total: Number(total),
    rows: rows.map((row) => ({
      id: row.id,
      normalizedClaim: row.normalizedClaim,
      reviewStatus: row.reviewStatus,
      createdAt: row.createdAt,
      sourceContentItemId: row.sourceContentItemId,
      sourceArticleTitle: row.sourceArticleTitle
        ? cleanDisplayText(row.sourceArticleTitle)
        : null,
      sourcePublisherName: row.sourcePublisherName
        ? presentPublisherName(row.sourcePublisherName)
        : null,
      evidenceLinkCount: Number(row.evidenceLinkCount),
      latestAssessment: latestByClaim.get(row.id) ?? null,
    })),
  };
}
