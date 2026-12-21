import { stdout } from "node:process";
import { z } from "zod";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  practiceReviewStatuses,
  recordPracticeAssessment,
  reviewPracticeAssessment,
} from "../src/modules/practice/assessment.ts";
import {
  optional,
  parseArguments,
  repeated,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

const usage = `Usage:
  operator:review-practice record --entity <uuid> --dimension <dimension> --rating <rating>
    --scope <text> --rationale <text> --reviewer-label <label> --evidence-url <url>
    [--evidence-note <note>] [--review-status draft|under_review|reviewed|disputed]
    [--period-start <iso-date>] [--period-end <iso-date>] [--confidence 0-100]
    [--reviewer-user <uuid>]
  operator:review-practice review --assessment <uuid> --decision verify|dispute
    --rationale <text> --reviewer-label <label> --evidence-url <url>
    [--evidence-note <note>] [--reviewer-user <uuid>]

Dimensions: verification_transparency, reporting_opinion_separation, advocacy_partisanship
Repeat --evidence-url/--evidence-note pairs; notes are matched by position.`;

function evidenceReferences(
  args: Record<string, string[]>,
  fallbackNote: string,
) {
  const urls = repeated(args, "evidence-url");
  const notes = repeated(args, "evidence-note");
  if (urls.length === 0) {
    throw new Error("At least one --evidence-url is required");
  }
  if (notes.length > urls.length) {
    throw new Error("Each --evidence-note must follow an --evidence-url");
  }
  return urls.map((sourceUrl, index) => ({
    sourceUrl,
    note: notes[index] ?? fallbackNote,
  }));
}

runOperatorCommand("Editorial practice", async () => {
  try {
    const [command, ...rest] = process.argv.slice(2);
    if (command === "record") {
      const args = parseArguments(rest, {
        entity: { required: true },
        dimension: { required: true },
        rating: { required: true },
        scope: { required: true },
        rationale: { required: true },
        "reviewer-label": { required: true },
        "evidence-url": { required: true, repeatable: true },
        "evidence-note": { repeatable: true },
        "review-status": {},
        "period-start": {},
        "period-end": {},
        confidence: {},
        "reviewer-user": {},
      });
      const periodStart = optional(args, "period-start");
      const periodEnd = optional(args, "period-end");
      const confidence = optional(args, "confidence");
      const reviewStatus = optional(args, "review-status");
      const assessment = await recordPracticeAssessment({
        subjectEntityId: required(args, "entity"),
        dimension: z
          .enum([
            "verification_transparency",
            "reporting_opinion_separation",
            "advocacy_partisanship",
          ])
          .parse(required(args, "dimension")),
        rating: required(args, "rating"),
        scope: required(args, "scope"),
        rationale: required(args, "rationale"),
        reviewerLabel: required(args, "reviewer-label"),
        reviewerUserId: optional(args, "reviewer-user"),
        reviewStatus: reviewStatus
          ? z.enum(practiceReviewStatuses).parse(reviewStatus)
          : undefined,
        periodStart: periodStart ? new Date(periodStart) : undefined,
        periodEnd: periodEnd ? new Date(periodEnd) : undefined,
        confidence: confidence ? Number(confidence) : undefined,
        evidenceReferences: evidenceReferences(
          args,
          "Operator-supplied evidence reference.",
        ),
      });
      stdout.write(
        `Recorded editorial-practice assessment ${assessment.id} for ${assessment.subjectEntityName}.\n`,
      );
      stdout.write(
        `Dimension: ${assessment.dimensionLabel ?? "unattributed"}; rating: ${assessment.ratingLabel ?? assessment.rating ?? "none"}; review: ${assessment.reviewStatus}; evidence references: ${assessment.evidenceCount}.\n`,
      );
      stdout.write(
        `Methodology: ${assessment.methodologyVersion}; supersedes: ${assessment.supersedesAssessmentId ?? "none"}.\n`,
      );
      return;
    }
    if (command === "review") {
      const args = parseArguments(rest, {
        assessment: { required: true },
        decision: { required: true },
        rationale: { required: true },
        "reviewer-label": { required: true },
        "evidence-url": { required: true, repeatable: true },
        "evidence-note": { repeatable: true },
        "reviewer-user": {},
      });
      const review = await reviewPracticeAssessment({
        assessmentId: required(args, "assessment"),
        decision: z
          .enum(["verify", "dispute"])
          .parse(required(args, "decision")),
        rationale: required(args, "rationale"),
        reviewerLabel: required(args, "reviewer-label"),
        reviewerUserId: optional(args, "reviewer-user"),
        evidenceReferences: evidenceReferences(
          args,
          "Operator-supplied review evidence.",
        ),
      });
      stdout.write(
        `Recorded editorial-practice review ${review.id} for assessment ${review.supersedesAssessmentId}.\n`,
      );
      stdout.write(
        `Decision: ${review.reviewStatus}; dimension: ${review.dimensionLabel ?? "unattributed"}; rating: ${review.ratingLabel ?? review.rating ?? "none"}; evidence references: ${review.evidenceCount}.\n`,
      );
      return;
    }
    throw new Error(usage);
  } finally {
    await closeDatabase();
  }
});
