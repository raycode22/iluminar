import { readFile } from "node:fs/promises";
import { stdout } from "node:process";
import { z } from "zod";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  framingReviewDecisionValues,
  reviewFramingAssessment,
} from "../src/modules/framing/review.ts";
import {
  optional,
  parseArguments,
  repeated,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Framing review", async () => {
  const args = parseArguments(process.argv.slice(2), {
    assessment: { required: true },
    decision: { required: true },
    rationale: { required: true },
    "reviewer-label": { required: true },
    "evidence-url": { repeatable: true },
    "corrected-file": {},
  });
  const assessmentId = z.uuid().parse(required(args, "assessment"));
  const decision = z
    .enum(framingReviewDecisionValues)
    .parse(required(args, "decision"));
  const correctedFile = optional(args, "corrected-file");
  const correctedObservations = correctedFile
    ? JSON.parse(await readFile(correctedFile, "utf8"))
    : undefined;
  try {
    const review = await reviewFramingAssessment({
      assessmentId,
      decision,
      rationale: required(args, "rationale"),
      reviewerLabel: required(args, "reviewer-label"),
      evidenceReferences: repeated(args, "evidence-url").map((url) => ({
        url,
      })),
      correctedObservations,
    });
    stdout.write(
      `Recorded framing review ${review.id} for assessment ${review.assessmentId}.\n`,
    );
    stdout.write(
      `Decision: ${review.decision}; reviewer: ${review.reviewerLabel}; evidence references: ${review.evidenceReferences.length}; corrected observations: ${review.correctedObservations ? "stored" : "none"}.\n`,
    );
    stdout.write(`Created at: ${review.createdAt.toISOString()}.\n`);
  } finally {
    await closeDatabase();
  }
});
