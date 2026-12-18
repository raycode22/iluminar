import { z } from "zod";

export const claimAssessmentProposalSchema = z
  .object({
    outcome: z.enum([
      "supported",
      "contradicted",
      "mixed",
      "unresolved",
      "insufficient_evidence",
    ]),
    rationale: z.string().trim().min(10).max(3000),
    methodologyVersionId: z.string().uuid(),
    confidence: z.number().int().min(0).max(100).optional(),
    evidence: z
      .array(
        z.object({
          evidenceItemId: z.string().uuid(),
          relation: z.enum([
            "supports",
            "contradicts",
            "qualifies",
            "inconclusive",
          ]),
          rationale: z.string().trim().min(5).max(2000),
          confidence: z.number().int().min(0).max(100).optional(),
        }),
      )
      .min(1)
      .max(20),
  })
  .superRefine((proposal, context) => {
    const evidenceIds = proposal.evidence.map((item) => item.evidenceItemId);
    if (new Set(evidenceIds).size !== evidenceIds.length) {
      context.addIssue({
        code: "custom",
        message: "Evidence items may appear only once per assessment",
        path: ["evidence"],
      });
    }
  });

export type ClaimAssessmentProposal = z.infer<
  typeof claimAssessmentProposalSchema
>;

export function canPresentClaimAssessment(input: {
  reviewStatus:
    | "draft"
    | "under_review"
    | "reviewed"
    | "disputed"
    | "corrected"
    | "superseded";
  reviewerUserId: string | null;
  evidenceCount: number;
}) {
  return (
    input.reviewStatus === "reviewed" &&
    input.reviewerUserId !== null &&
    input.evidenceCount > 0
  );
}
