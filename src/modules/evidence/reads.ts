import { count, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import { claimEvidence, evidenceItems } from "@/server/db/schema";
import {
  listClaimsWithDetails,
  type ClaimDetailList,
} from "@/modules/claims/reads";
import type { EvidenceReviewStatus } from "@/modules/evidence/record";

export type RecentEvidenceEntry = {
  id: string;
  sourceUrl: string;
  evidenceType: string;
  reviewStatus: EvidenceReviewStatus;
  createdAt: Date;
  contentItemId: string | null;
  sourceEntityId: string | null;
  publicationDate: Date | null;
  independence: string | null;
  directness: string | null;
  linkedClaimCount: number;
};

export type RecentEvidenceList = {
  limit: number;
  contentItemId: string | null;
  total: number;
  rows: RecentEvidenceEntry[];
};

export type ArticleEvidenceAndClaims = {
  contentItemId: string;
  evidence: RecentEvidenceList;
  claims: ClaimDetailList;
  counts: {
    evidence: number;
    claims: number;
  };
};

export const evidenceReadDefaultLimit = 25;
export const evidenceReadMaxLimit = 100;

/**
 * Bounded, UI-ready evidence read. Provenance, excerpts, and any secret
 * material are excluded from the projection; linked claim counts come from
 * claim_evidence.
 */
export async function listRecentEvidence(
  input: { limit?: number; contentItemId?: string } = {},
): Promise<RecentEvidenceList> {
  const limit = Math.max(
    1,
    Math.min(
      evidenceReadMaxLimit,
      Math.trunc(input.limit ?? evidenceReadDefaultLimit),
    ),
  );
  const contentItemId = input.contentItemId
    ? z.string().uuid().parse(input.contentItemId)
    : null;
  const where = contentItemId
    ? eq(evidenceItems.contentItemId, contentItemId)
    : undefined;
  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select({
        id: evidenceItems.id,
        sourceUrl: evidenceItems.sourceUrl,
        evidenceType: evidenceItems.evidenceType,
        reviewStatus: evidenceItems.reviewStatus,
        createdAt: evidenceItems.createdAt,
        contentItemId: evidenceItems.contentItemId,
        sourceEntityId: evidenceItems.sourceEntityId,
        publicationDate: evidenceItems.publicationDate,
        independence: evidenceItems.independence,
        directness: evidenceItems.directness,
        linkedClaimCount: db.$count(
          claimEvidence,
          eq(claimEvidence.evidenceItemId, evidenceItems.id),
        ),
      })
      .from(evidenceItems)
      .where(where)
      .orderBy(desc(evidenceItems.createdAt), desc(evidenceItems.id))
      .limit(limit),
    db.select({ value: count() }).from(evidenceItems).where(where),
  ]);
  return {
    limit,
    contentItemId,
    total: Number(total),
    rows: rows.map((row) => ({
      ...row,
      linkedClaimCount: Number(row.linkedClaimCount),
    })),
  };
}

/** Both bounded lists plus totals for the article page. */
export async function getArticleEvidenceAndClaims(
  contentItemId: string,
): Promise<ArticleEvidenceAndClaims> {
  const id = z.string().uuid().parse(contentItemId);
  const [evidence, claims] = await Promise.all([
    listRecentEvidence({ contentItemId: id }),
    listClaimsWithDetails({ contentItemId: id }),
  ]);
  return {
    contentItemId: id,
    evidence,
    claims,
    counts: { evidence: evidence.total, claims: claims.total },
  };
}
