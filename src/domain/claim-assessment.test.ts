import { describe, expect, it } from "vitest";
import {
  canPresentClaimAssessment,
  claimAssessmentProposalSchema,
} from "@/domain/claim-assessment";

const validProposal = {
  outcome: "unresolved" as const,
  rationale: "Available records do not resolve this claim.",
  methodologyVersionId: "321f0a29-1f91-4e31-b312-2a54f6edaf98",
  evidence: [
    {
      evidenceItemId: "034baf03-6425-486d-8fe1-7119bb8d7556",
      relation: "qualifies" as const,
      rationale: "This record provides a conditional estimate.",
    },
  ],
};

describe("claim assessment workflow", () => {
  it("validates an evidence-linked, methodology-versioned proposal", () => {
    expect(claimAssessmentProposalSchema.parse(validProposal)).toEqual(
      validProposal,
    );
    expect(() =>
      claimAssessmentProposalSchema.parse({
        ...validProposal,
        evidence: [],
      }),
    ).toThrow();
  });

  it("rejects duplicated evidence references", () => {
    expect(() =>
      claimAssessmentProposalSchema.parse({
        ...validProposal,
        evidence: [...validProposal.evidence, validProposal.evidence[0]],
      }),
    ).toThrow();
  });

  it("requires a reviewed decision, human reviewer, and evidence before display", () => {
    expect(
      canPresentClaimAssessment({
        reviewStatus: "under_review",
        reviewerUserId: null,
        evidenceCount: 1,
      }),
    ).toBe(false);
    expect(
      canPresentClaimAssessment({
        reviewStatus: "reviewed",
        reviewerUserId: "reviewer-id",
        evidenceCount: 0,
      }),
    ).toBe(false);
    expect(
      canPresentClaimAssessment({
        reviewStatus: "reviewed",
        reviewerUserId: "reviewer-id",
        evidenceCount: 1,
      }),
    ).toBe(true);
  });
});
