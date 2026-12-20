import { stdout } from "node:process";
import { z } from "zod";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  claimEvidenceRelations,
  claimReviewStatuses,
  linkClaimEvidence,
  recordClaim,
} from "../src/modules/claims/record.ts";
import {
  optional,
  parseArguments,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Claim recording", async () => {
  const args = parseArguments(process.argv.slice(2), {
    claim: { required: true },
    "method-version": { required: true },
    "content-item": {},
    span: {},
    scope: {},
    "review-status": {},
    "evidence-id": {},
    relation: {},
    "link-rationale": {},
  });
  const evidenceId = optional(args, "evidence-id");
  if (!evidenceId && (args.relation || args["link-rationale"])) {
    throw new Error("--relation and --link-rationale require --evidence-id");
  }
  try {
    const claimResult = await recordClaim({
      normalizedClaim: required(args, "claim"),
      methodVersion: required(args, "method-version"),
      sourceContentItemId: optional(args, "content-item"),
      claimSpan: optional(args, "span"),
      scope: optional(args, "scope"),
      reviewStatus: optional(args, "review-status")
        ? z.enum(claimReviewStatuses).parse(required(args, "review-status"))
        : undefined,
      actorLabel: "local_operator",
    });
    stdout.write(
      `${claimResult.created ? "Recorded" : "Already recorded"} claim ${claimResult.claim.id} (review ${claimResult.claim.reviewStatus}).\n`,
    );
    if (evidenceId) {
      const link = await linkClaimEvidence({
        claimId: claimResult.claim.id,
        evidenceItemId: evidenceId,
        relation: z
          .enum(claimEvidenceRelations)
          .parse(required(args, "relation")),
        rationale: required(args, "link-rationale"),
        actorLabel: "local_operator",
      });
      stdout.write(
        `Linked evidence ${link.evidenceItemId} as ${link.relation}.\n`,
      );
    }
  } finally {
    await closeDatabase();
  }
});
