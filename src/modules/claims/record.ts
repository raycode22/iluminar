import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  claimEvidence,
  claims,
  contentItems,
  evidenceItems,
} from "@/server/db/schema";

export const claimReviewStatuses = [
  "draft",
  "under_review",
  "reviewed",
  "disputed",
  "corrected",
  "superseded",
] as const;

export type ClaimReviewStatus = (typeof claimReviewStatuses)[number];

export const claimEvidenceRelations = [
  "supports",
  "contradicts",
  "qualifies",
  "inconclusive",
] as const;

export type ClaimEvidenceRelation = (typeof claimEvidenceRelations)[number];

export const claimRecordInputSchema = z.object({
  normalizedClaim: z.string().trim().min(10).max(4000),
  sourceContentItemId: z.string().uuid().nullish(),
  claimSpan: z.string().trim().max(4000).nullish(),
  scope: z.string().trim().max(500).nullish(),
  methodVersion: z.string().trim().min(1).max(80),
  reviewStatus: z.enum(claimReviewStatuses).default("draft"),
  actorLabel: z.string().trim().min(1).max(200).optional(),
  initiatedByUserId: z.string().uuid().nullish(),
});

export type ClaimRecordInput = z.input<typeof claimRecordInputSchema>;

export type ClaimRecordSummary = {
  id: string;
  normalizedClaim: string;
  sourceContentItemId: string | null;
  claimSpan: string | null;
  scope: string | null;
  methodVersion: string;
  reviewStatus: ClaimReviewStatus;
  createdAt: Date;
  actorLabel: string | null;
};

export type RecordClaimResult = {
  claim: ClaimRecordSummary;
  created: boolean;
};

export const claimEvidenceLinkInputSchema = z.object({
  claimId: z.string().uuid(),
  evidenceItemId: z.string().uuid(),
  relation: z.enum(claimEvidenceRelations),
  rationale: z.string().trim().min(10).max(4000),
  confidence: z.number().int().min(0).max(100).nullish(),
  reviewStatus: z.enum(claimReviewStatuses).default("draft"),
  actorLabel: z.string().trim().min(1).max(200).optional(),
  initiatedByUserId: z.string().uuid().nullish(),
});

export type ClaimEvidenceLinkInput = z.input<
  typeof claimEvidenceLinkInputSchema
>;

export type ClaimEvidenceLinkSummary = {
  claimId: string;
  evidenceItemId: string;
  relation: ClaimEvidenceRelation;
  rationale: string;
  confidence: number | null;
  reviewStatus: ClaimReviewStatus;
};

export type ClaimListEntry = {
  id: string;
  normalizedClaim: string;
  sourceContentItemId: string | null;
  claimSpan: string | null;
  scope: string | null;
  methodVersion: string;
  reviewStatus: ClaimReviewStatus;
  createdAt: Date;
};

function summarizeClaim(
  row: typeof claims.$inferSelect,
  actorLabel: string | null,
): ClaimRecordSummary {
  return {
    id: row.id,
    normalizedClaim: row.normalizedClaim,
    sourceContentItemId: row.sourceContentItemId,
    claimSpan: row.claimSpan,
    scope: row.scope,
    methodVersion: row.methodVersion,
    reviewStatus: row.reviewStatus,
    createdAt: row.createdAt,
    actorLabel,
  };
}

/**
 * Appends one claim record. Idempotency applies when a source content item is
 * supplied: the `claims_source_normalized_idx` index covers (source content
 * item, normalized claim) through an MD5 expression, and this function
 * re-checks the exact claim text after a conflict. Claims without a source item
 * are distinct records. Existing claims are never updated or deleted.
 */
export async function recordClaim(
  input: ClaimRecordInput,
): Promise<RecordClaimResult> {
  const parsed = claimRecordInputSchema.parse(input);
  return db.transaction(async (transaction) => {
    if (parsed.sourceContentItemId) {
      const [contentItem] = await transaction
        .select({ id: contentItems.id })
        .from(contentItems)
        .where(eq(contentItems.id, parsed.sourceContentItemId))
        .limit(1);
      if (!contentItem) throw new Error("Source content item was not found");
    }
    const [inserted] = await transaction
      .insert(claims)
      .values({
        normalizedClaim: parsed.normalizedClaim,
        sourceContentItemId: parsed.sourceContentItemId ?? null,
        claimSpan: parsed.claimSpan ?? null,
        scope: parsed.scope ?? null,
        methodVersion: parsed.methodVersion,
        reviewStatus: parsed.reviewStatus,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted) {
      await transaction.insert(auditEvents).values({
        actorUserId: parsed.initiatedByUserId ?? null,
        action: "claim.recorded",
        targetType: "claim",
        targetId: inserted.id,
        metadata: {
          sourceContentItemId: inserted.sourceContentItemId,
          methodVersion: inserted.methodVersion,
          actorLabel: parsed.actorLabel ?? null,
        },
      });
      return {
        claim: summarizeClaim(inserted, parsed.actorLabel ?? null),
        created: true,
      };
    }
    const [existing] = parsed.sourceContentItemId
      ? await transaction
          .select()
          .from(claims)
          .where(
            and(
              eq(claims.sourceContentItemId, parsed.sourceContentItemId),
              eq(claims.normalizedClaim, parsed.normalizedClaim),
            ),
          )
          .limit(1)
      : [];
    if (!existing) {
      throw new Error(
        "Claim insert conflicted but no matching record was found",
      );
    }
    return { claim: summarizeClaim(existing, null), created: false };
  });
}

/**
 * Links an evidence item to a claim. The existing (claim, evidence) primary key
 * rejects duplicates, and prior links are never updated or deleted: a different
 * relation requires a new claim-evidence pair.
 */
export async function linkClaimEvidence(
  input: ClaimEvidenceLinkInput,
): Promise<ClaimEvidenceLinkSummary> {
  const parsed = claimEvidenceLinkInputSchema.parse(input);
  return db.transaction(async (transaction) => {
    const [claim] = await transaction
      .select({ id: claims.id })
      .from(claims)
      .where(eq(claims.id, parsed.claimId))
      .limit(1);
    if (!claim) throw new Error("Claim was not found");
    const [evidence] = await transaction
      .select({ id: evidenceItems.id })
      .from(evidenceItems)
      .where(eq(evidenceItems.id, parsed.evidenceItemId))
      .limit(1);
    if (!evidence) throw new Error("Evidence item was not found");
    const [inserted] = await transaction
      .insert(claimEvidence)
      .values({
        claimId: parsed.claimId,
        evidenceItemId: parsed.evidenceItemId,
        relation: parsed.relation,
        rationale: parsed.rationale,
        confidence: parsed.confidence ?? null,
        reviewStatus: parsed.reviewStatus,
      })
      .onConflictDoNothing()
      .returning();
    if (!inserted) {
      throw new Error("This evidence item is already linked to the claim");
    }
    await transaction.insert(auditEvents).values({
      actorUserId: parsed.initiatedByUserId ?? null,
      action: "claim.evidence_linked",
      targetType: "claim",
      targetId: parsed.claimId,
      metadata: {
        evidenceItemId: parsed.evidenceItemId,
        relation: parsed.relation,
        reviewStatus: parsed.reviewStatus,
        actorLabel: parsed.actorLabel ?? null,
      },
    });
    return {
      claimId: inserted.claimId,
      evidenceItemId: inserted.evidenceItemId,
      relation: inserted.relation,
      rationale: inserted.rationale,
      confidence: inserted.confidence,
      reviewStatus: inserted.reviewStatus,
    };
  });
}

/** Explicit projection of a content item's claims, newest first. */
export async function listClaimsForContentItem(
  contentItemId: string,
  limit = 50,
): Promise<ClaimListEntry[]> {
  const id = z.string().uuid().parse(contentItemId);
  const bounded = Math.max(1, Math.min(200, Math.trunc(limit)));
  return db
    .select({
      id: claims.id,
      normalizedClaim: claims.normalizedClaim,
      sourceContentItemId: claims.sourceContentItemId,
      claimSpan: claims.claimSpan,
      scope: claims.scope,
      methodVersion: claims.methodVersion,
      reviewStatus: claims.reviewStatus,
      createdAt: claims.createdAt,
    })
    .from(claims)
    .where(eq(claims.sourceContentItemId, id))
    .orderBy(desc(claims.createdAt), desc(claims.id))
    .limit(bounded);
}
