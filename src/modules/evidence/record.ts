import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditEvents,
  contentItems,
  entities,
  evidenceItems,
} from "@/server/db/schema";

export const evidenceReviewStatuses = [
  "draft",
  "under_review",
  "reviewed",
  "disputed",
  "corrected",
  "superseded",
] as const;

export type EvidenceReviewStatus = (typeof evidenceReviewStatuses)[number];

/**
 * Ledger provenance. `method` and `collector` identify how the record was
 * produced; `collectedAt` is normalized to an ISO timestamp when stored.
 */
export type EvidenceProvenance = {
  method: string;
  collector: string;
  collectedAt: string;
  [key: string]: unknown;
};

const provenanceInputSchema = z
  .object({
    method: z.string().trim().min(1).max(200),
    collector: z.string().trim().min(1).max(200),
    collectedAt: z.coerce.date(),
  })
  .catchall(z.unknown());

function credentialFreeHttpUrl(value: string, context: z.RefinementCtx) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    context.addIssue({
      code: "custom",
      message: "Source URL is not a valid URL",
    });
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    context.addIssue({
      code: "custom",
      message: "Source URL must use HTTP or HTTPS",
    });
  }
  if (url.username || url.password) {
    context.addIssue({
      code: "custom",
      message: "Source URL must not contain credentials",
    });
  }
}

export const evidenceRecordInputSchema = z.object({
  sourceUrl: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .superRefine(credentialFreeHttpUrl),
  contentItemId: z.string().uuid().nullish(),
  sourceEntityId: z.string().uuid().nullish(),
  evidenceType: z.string().trim().min(1).max(80),
  publicationDate: z.coerce.date().nullish(),
  permittedExcerpt: z.string().trim().max(2000).nullish(),
  provenance: provenanceInputSchema,
  independence: z.string().trim().min(1).max(80).nullish(),
  directness: z.string().trim().min(1).max(80).nullish(),
  reviewStatus: z.enum(evidenceReviewStatuses).default("draft"),
  actorLabel: z.string().trim().min(1).max(200).optional(),
  initiatedByUserId: z.string().uuid().nullish(),
});

export type EvidenceRecordInput = z.input<typeof evidenceRecordInputSchema>;

export type EvidenceRecordSummary = {
  id: string;
  sourceUrl: string;
  contentItemId: string | null;
  sourceEntityId: string | null;
  evidenceType: string;
  publicationDate: Date | null;
  permittedExcerpt: string | null;
  provenance: EvidenceProvenance;
  independence: string | null;
  directness: string | null;
  reviewStatus: EvidenceReviewStatus;
  createdAt: Date;
  actorLabel: string | null;
};

export type RecordEvidenceResult = {
  evidence: EvidenceRecordSummary;
  created: boolean;
};

export type EvidenceListEntry = {
  id: string;
  sourceUrl: string;
  sourceEntityId: string | null;
  contentItemId: string | null;
  evidenceType: string;
  publicationDate: Date | null;
  permittedExcerpt: string | null;
  provenance: EvidenceProvenance;
  independence: string | null;
  directness: string | null;
  reviewStatus: EvidenceReviewStatus;
  createdAt: Date;
};

function summarize(
  row: typeof evidenceItems.$inferSelect,
  actorLabel: string | null,
): EvidenceRecordSummary {
  return {
    id: row.id,
    sourceUrl: row.sourceUrl,
    contentItemId: row.contentItemId,
    sourceEntityId: row.sourceEntityId,
    evidenceType: row.evidenceType,
    publicationDate: row.publicationDate,
    permittedExcerpt: row.permittedExcerpt,
    provenance: row.provenance as EvidenceProvenance,
    independence: row.independence,
    directness: row.directness,
    reviewStatus: row.reviewStatus,
    createdAt: row.createdAt,
    actorLabel,
  };
}

/**
 * Appends one evidence record, reusing the shared evidence_items table.
 * Idempotency applies when a content item is supplied: the ledger dedupe index
 * covers (content item, source URL, evidence type) for rows carrying ledger
 * provenance. Records without a content item are distinct observations. The
 * original row is never updated or deleted; a replay returns it unchanged.
 */
export async function recordEvidence(
  input: EvidenceRecordInput,
): Promise<RecordEvidenceResult> {
  const parsed = evidenceRecordInputSchema.parse(input);
  const provenance: EvidenceProvenance = {
    ...parsed.provenance,
    collectedAt: parsed.provenance.collectedAt.toISOString(),
  };
  return db.transaction(async (transaction) => {
    if (parsed.contentItemId) {
      const [contentItem] = await transaction
        .select({ id: contentItems.id })
        .from(contentItems)
        .where(eq(contentItems.id, parsed.contentItemId))
        .limit(1);
      if (!contentItem) throw new Error("Content item was not found");
    }
    if (parsed.sourceEntityId) {
      const [sourceEntity] = await transaction
        .select({ id: entities.id })
        .from(entities)
        .where(eq(entities.id, parsed.sourceEntityId))
        .limit(1);
      if (!sourceEntity) throw new Error("Source entity was not found");
    }

    const [inserted] = await transaction
      .insert(evidenceItems)
      .values({
        sourceUrl: parsed.sourceUrl,
        contentItemId: parsed.contentItemId ?? null,
        sourceEntityId: parsed.sourceEntityId ?? null,
        evidenceType: parsed.evidenceType,
        publicationDate: parsed.publicationDate ?? null,
        permittedExcerpt: parsed.permittedExcerpt ?? null,
        provenance,
        independence: parsed.independence ?? null,
        directness: parsed.directness ?? null,
        reviewStatus: parsed.reviewStatus,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted) {
      await transaction.insert(auditEvents).values({
        actorUserId: parsed.initiatedByUserId ?? null,
        action: "evidence.recorded",
        targetType: "evidence_item",
        targetId: inserted.id,
        metadata: {
          evidenceType: inserted.evidenceType,
          contentItemId: inserted.contentItemId,
          sourceEntityId: inserted.sourceEntityId,
          actorLabel: parsed.actorLabel ?? null,
          method: provenance.method,
          collector: provenance.collector,
        },
      });
      return {
        evidence: summarize(inserted, parsed.actorLabel ?? null),
        created: true,
      };
    }
    const [existing] = parsed.contentItemId
      ? await transaction
          .select()
          .from(evidenceItems)
          .where(
            and(
              eq(evidenceItems.contentItemId, parsed.contentItemId),
              eq(evidenceItems.sourceUrl, parsed.sourceUrl),
              eq(evidenceItems.evidenceType, parsed.evidenceType),
            ),
          )
          .limit(1)
      : [];
    if (!existing) {
      throw new Error(
        "Evidence insert conflicted but no matching ledger record was found",
      );
    }
    return { evidence: summarize(existing, null), created: false };
  });
}

/** Explicit projection for UI and operator reads, including review state. */
export async function listEvidenceForContentItem(
  contentItemId: string,
  limit = 50,
): Promise<EvidenceListEntry[]> {
  const id = z.string().uuid().parse(contentItemId);
  const bounded = Math.max(1, Math.min(200, Math.trunc(limit)));
  const rows = await db
    .select({
      id: evidenceItems.id,
      sourceUrl: evidenceItems.sourceUrl,
      sourceEntityId: evidenceItems.sourceEntityId,
      contentItemId: evidenceItems.contentItemId,
      evidenceType: evidenceItems.evidenceType,
      publicationDate: evidenceItems.publicationDate,
      permittedExcerpt: evidenceItems.permittedExcerpt,
      provenance: evidenceItems.provenance,
      independence: evidenceItems.independence,
      directness: evidenceItems.directness,
      reviewStatus: evidenceItems.reviewStatus,
      createdAt: evidenceItems.createdAt,
    })
    .from(evidenceItems)
    .where(eq(evidenceItems.contentItemId, id))
    .orderBy(desc(evidenceItems.createdAt), desc(evidenceItems.id))
    .limit(bounded);
  return rows.map((row) => ({
    ...row,
    provenance: row.provenance as EvidenceProvenance,
  }));
}
