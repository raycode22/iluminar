import { z } from "zod";
import { readApiFailure, type ApiFailure } from "@/app/_lib/api-errors";

/**
 * Response contracts for the claim administration APIs, validated before the
 * interface renders any value. Unknown extra fields are ignored; a missing
 * required field becomes an explicit "unexpected shape" state instead of a
 * guessed value.
 */

export const claimRelations = [
  "supports",
  "contradicts",
  "qualifies",
  "inconclusive",
] as const;

export type ClaimRelation = (typeof claimRelations)[number];

export const claimAssessmentOutcomes = [
  "supported",
  "contradicted",
  "mixed",
  "unresolved",
  "insufficient_evidence",
] as const;

export type ClaimAssessmentOutcome = (typeof claimAssessmentOutcomes)[number];

export const claimCorrectionLimit = 25;

const latestAssessmentSchema = z.object({
  id: z.string(),
  outcome: z.string(),
  reviewStatus: z.string(),
  assessedAt: z.string(),
  supersedesAssessmentId: z.string().nullable(),
});

const assessmentListEntrySchema = latestAssessmentSchema.extend({
  claimId: z.string(),
  rationale: z.string(),
  methodologyVersionId: z.string(),
  confidence: z.number().nullable(),
  reviewerUserId: z.string().nullable(),
  createdAt: z.string(),
  evidenceCount: z.number(),
});

const evidenceLinkSchema = z.object({
  evidenceItemId: z.string(),
  sourceUrl: z.string(),
  evidenceType: z.string(),
  publicationDate: z.string().nullable(),
  independence: z.string().nullable(),
  directness: z.string().nullable(),
  evidenceReviewStatus: z.string(),
  relation: z.string(),
  rationale: z.string(),
  confidence: z.number().nullable(),
  linkReviewStatus: z.string(),
});

const correctionEntrySchema = z.object({
  id: z.string(),
  kind: z.string(),
  occurredAt: z.string(),
  assessmentId: z.string().nullable(),
  supersedesAssessmentId: z.string().nullable(),
  outcome: z.string().nullable(),
  reviewStatus: z.string().nullable(),
  actorLabel: z.string().nullable(),
  reason: z.string().nullable(),
});

export const claimDetailSchema = z.object({
  claim: z.object({
    id: z.string(),
    normalizedClaim: z.string(),
    sourceContentItemId: z.string().nullable(),
    claimSpan: z.string().nullable(),
    scope: z.string().nullable(),
    methodVersion: z.string(),
    reviewStatus: z.string(),
    createdAt: z.string(),
  }),
  evidenceLinks: z.array(evidenceLinkSchema),
  independence: z.object({
    evidenceCount: z.number(),
    independentOriginCount: z.number(),
    unknownOriginCount: z.number(),
    originCounts: z.record(z.string(), z.number()),
    limitations: z.array(z.string()),
  }),
  uncertainty: z.object({
    level: z.string(),
    reasons: z.array(z.string()),
    lifecycleState: z.string(),
    supportingCount: z.number(),
    contradictingCount: z.number(),
    qualifyingCount: z.number(),
    inconclusiveCount: z.number(),
  }),
  latestAssessment: assessmentListEntrySchema.nullable(),
  corrections: z.object({
    claimId: z.string(),
    limit: z.number(),
    total: z.number(),
    entries: z.array(correctionEntrySchema),
  }),
});

export type ClaimDetailPayload = z.infer<typeof claimDetailSchema>;
export type ClaimEvidenceLink = z.infer<typeof evidenceLinkSchema>;
export type ClaimCorrectionEntry = z.infer<typeof correctionEntrySchema>;

const claimDetailResponseSchema = z.object({ data: claimDetailSchema });

export const reassessmentResponseSchema = z.object({
  data: z.object({
    claimId: z.string(),
    reason: z.string(),
    actorLabel: z.string(),
    auditEventId: z.string(),
    proposedAt: z.string(),
    claimReviewStatus: z.string(),
    latestAssessment: latestAssessmentSchema.nullable(),
    lifecycleState: z.string(),
    uncertaintyLevel: z.string(),
    evidenceSummary: z.object({
      evidenceCount: z.number(),
      independentOriginCount: z.number(),
      supportingCount: z.number(),
      contradictingCount: z.number(),
      qualifyingCount: z.number(),
      inconclusiveCount: z.number(),
    }),
    evidenceNeeded: z.array(z.string()),
  }),
});

export type ReassessmentProposal = z.infer<
  typeof reassessmentResponseSchema
>["data"];

export type ClaimReadResult =
  | { ok: true; data: ClaimDetailPayload }
  | { ok: false; status: number; failure: ApiFailure };

export async function fetchClaimDetail(
  claimId: string,
  signal?: AbortSignal,
): Promise<ClaimReadResult> {
  const response = await fetch(
    `/api/admin/claims/${encodeURIComponent(claimId)}?limit=${claimCorrectionLimit}`,
    { signal, cache: "no-store", headers: { accept: "application/json" } },
  );
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      failure: await readApiFailure(response),
    };
  }
  const parsed = claimDetailResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    return {
      ok: false,
      status: response.status,
      failure: {
        status: response.status,
        code: "UNEXPECTED_SHAPE",
        message: "The claim API returned an unexpected shape.",
      },
    };
  }
  return { ok: true, data: parsed.data.data };
}

export type ClaimPostResult =
  { ok: true; payload: unknown } | { ok: false; failure: ApiFailure };

export async function postClaimJson(
  path: string,
  body: unknown,
): Promise<ClaimPostResult> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      return { ok: false, failure: await readApiFailure(response) };
    }
    return {
      ok: true,
      payload: await response.json().catch(() => null),
    };
  } catch {
    return {
      ok: false,
      failure: {
        status: 0,
        code: "NETWORK",
        message: "The request could not be sent. Check your connection.",
      },
    };
  }
}

/** Honest, status-specific wording shared by the claim detail controls. */
export function describeClaimFailure(
  failure: ApiFailure,
  action: "read" | "evidence" | "assessment" | "reassess",
): { message: string; signIn: boolean; unavailable: boolean } {
  if (failure.status === 401) {
    return {
      message: "Your session has ended. Sign in again to continue.",
      signIn: true,
      unavailable: false,
    };
  }
  if (failure.status === 403) {
    return {
      message:
        "Your account is not an administrator or editor, so this action is not allowed.",
      signIn: false,
      unavailable: false,
    };
  }
  if (failure.status === 429) {
    return {
      message: "Too many requests. Wait a few minutes and try again.",
      signIn: false,
      unavailable: false,
    };
  }
  if (
    failure.status === 404 ||
    failure.status === 405 ||
    failure.status === 501
  ) {
    return {
      message:
        action === "read"
          ? "The claim detail API is not available in this deployment."
          : "This action is not available in this deployment. Use the operator CLI instead.",
      signIn: false,
      unavailable: true,
    };
  }
  if (failure.status === 400) {
    return {
      message:
        failure.message ??
        "The request was rejected. Check the required fields and lengths.",
      signIn: false,
      unavailable: false,
    };
  }
  if (failure.status === 409) {
    if (failure.code === "EVIDENCE_ALREADY_LINKED") {
      return {
        message: "That evidence record is already linked to this claim.",
        signIn: false,
        unavailable: false,
      };
    }
    if (failure.code === "CLAIM_LIFECYCLE_CONFLICT") {
      return {
        message:
          "This claim is corrected or superseded, so it cannot receive new assessments. Assess the successor claim instead.",
        signIn: false,
        unavailable: false,
      };
    }
    return {
      message:
        failure.message ?? "The request conflicted with the current record.",
      signIn: false,
      unavailable: false,
    };
  }
  if (failure.status === 422) {
    return {
      message:
        failure.message ??
        "A referenced record does not exist. Check the evidence and methodology selections.",
      signIn: false,
      unavailable: false,
    };
  }
  if (failure.status === 0) {
    return {
      message: failure.message ?? "The request could not be sent.",
      signIn: false,
      unavailable: false,
    };
  }
  return {
    message: `The request failed (status ${failure.status}). Nothing is assumed to have changed.`,
    signIn: false,
    unavailable: false,
  };
}
