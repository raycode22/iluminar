import { stdout } from "node:process";
import { z } from "zod";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  claimAssessmentOutcomes,
  recordClaimAssessment,
} from "../src/modules/claims/assess.ts";
import { claimEvidenceRelations } from "../src/modules/claims/record.ts";
import {
  optional,
  parseArguments,
  repeated,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Claim assessment", async () => {
  const args = parseArguments(process.argv.slice(2), {
    claim: { required: true },
    outcome: { required: true },
    rationale: { required: true },
    methodology: { required: true },
    "evidence-id": { repeatable: true },
    relation: {},
    "evidence-rationale": {},
    "reviewer-label": {},
    "reviewer-user": {},
  });
  const evidenceIds = repeated(args, "evidence-id");
  if (evidenceIds.length === 0) {
    throw new Error("At least one --evidence-id is required");
  }
  try {
    const assessment = await recordClaimAssessment({
      claimId: required(args, "claim"),
      outcome: z.enum(claimAssessmentOutcomes).parse(required(args, "outcome")),
      rationale: required(args, "rationale"),
      methodologyVersionId: required(args, "methodology"),
      reviewerLabel: optional(args, "reviewer-label"),
      reviewerUserId: optional(args, "reviewer-user"),
      evidenceLinks: evidenceIds.map((evidenceItemId) => ({
        evidenceItemId,
        relation: z
          .enum(claimEvidenceRelations)
          .parse(required(args, "relation")),
        rationale: required(args, "evidence-rationale"),
      })),
      actorLabel: "local_operator",
    });
    stdout.write(
      `Recorded claim assessment ${assessment.id} (${assessment.outcome}, review ${assessment.reviewStatus}).\n`,
    );
    stdout.write(
      `Supersedes: ${assessment.supersedesAssessmentId ?? "none"}; evidence links: ${assessment.evidenceLinks.length} (${assessment.evidenceLinks.filter((link) => link.reusedClaimEvidence).length} reused).\n`,
    );
  } finally {
    await closeDatabase();
  }
});
