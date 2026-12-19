import { stdout } from "node:process";
import { z } from "zod";
import { reviewSourcePolicy } from "../src/modules/source-operations/approval.ts";
import {
  createLocalDatabase,
  optional,
  parseArguments,
  repeated,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Source policy review", async () => {
  const args = parseArguments(process.argv.slice(2), {
    "endpoint-id": { required: true },
    "terms-url": { required: true },
    "reviewed-at": { required: true },
    "reviewer-label": { required: true },
    method: { required: true },
    approval: { required: true },
    restriction: { repeatable: true },
    "unresolved-questions": {},
    "evidence-notes": {},
  });
  const endpointId = z.string().uuid().parse(required(args, "endpoint-id"));
  const termsUrl = z.string().url().parse(required(args, "terms-url"));
  const reviewedAt = new Date(required(args, "reviewed-at"));
  if (Number.isNaN(reviewedAt.getTime())) {
    throw new Error("--reviewed-at must be an ISO date or timestamp");
  }
  const collectionMethod = z
    .enum(["rss_metadata_only", "prohibited", "unclear"])
    .parse(required(args, "method"));
  const approvalStatus = z
    .enum(["approved", "rejected", "pending"])
    .parse(required(args, "approval"));
  if (
    approvalStatus === "approved" &&
    collectionMethod !== "rss_metadata_only"
  ) {
    throw new Error(
      "Approval requires a metadata-only collection method; use the activation command for approved sources",
    );
  }

  const { client, db } = createLocalDatabase();
  try {
    const result = await reviewSourcePolicy(db, {
      endpointId,
      termsUrl,
      reviewedAt,
      reviewedByLabel: required(args, "reviewer-label").slice(0, 200),
      collectionMethod,
      approvalStatus,
      restrictions: repeated(args, "restriction"),
      unresolvedQuestions: optional(args, "unresolved-questions"),
      evidenceNotes: optional(args, "evidence-notes"),
    });
    if (result.kind !== "recorded") throw new Error(result.message);
    stdout.write(
      `Policy review ${result.policyReviewId} recorded as ${result.approvalStatus}. The source was not activated.\n`,
    );
  } finally {
    await client.end();
  }
});
