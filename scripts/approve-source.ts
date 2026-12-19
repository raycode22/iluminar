import { stdout } from "node:process";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { entities, sourceEndpoints } from "../src/server/db/schema.ts";
import { approveSourceForIngestion } from "../src/modules/source-operations/approval.ts";
import {
  createLocalDatabase,
  optional,
  parseArguments,
  repeated,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

const endpointIdSchema = z.string().uuid();
const httpsUrlSchema = z
  .string()
  .url()
  .refine((value) => new URL(value).protocol === "https:", {
    message: "A terms or policy URL must use HTTPS",
  });

runOperatorCommand("Source approval", async () => {
  const args = parseArguments(process.argv.slice(2), {
    "endpoint-id": { required: true },
    "terms-url": { required: true },
    "reviewed-at": { required: true },
    "reviewer-label": { required: true },
    method: { required: true },
    restriction: { repeatable: true },
    "unresolved-questions": {},
    "evidence-notes": {},
    "activation-reason": { required: true },
    "metadata-field": { repeatable: true },
    retention: {},
    attribution: {},
    excerpt: {},
    commercial: {},
    "review-due": {},
    expires: {},
  });
  const endpointId = endpointIdSchema.parse(required(args, "endpoint-id"));
  const termsUrl = httpsUrlSchema.parse(required(args, "terms-url"));
  const reviewedAt = new Date(required(args, "reviewed-at"));
  if (Number.isNaN(reviewedAt.getTime())) {
    throw new Error("--reviewed-at must be an ISO date or timestamp");
  }
  const method = z
    .enum(["rss_metadata_only", "prohibited", "unclear"])
    .parse(required(args, "method"));
  const reviewerLabel = required(args, "reviewer-label").slice(0, 200);

  const { client, db } = createLocalDatabase();
  try {
    const [endpoint] = await db
      .select({
        id: sourceEndpoints.id,
        url: sourceEndpoints.url,
        feedStatus: sourceEndpoints.feedVerificationStatus,
        ownerEntityId: sourceEndpoints.ownerEntityId,
      })
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.id, endpointId))
      .limit(1);
    if (!endpoint) throw new Error("Source endpoint was not found");
    const [entity] = await db
      .select({ name: entities.canonicalName })
      .from(entities)
      .where(eq(entities.id, endpoint.ownerEntityId))
      .limit(1);

    stdout.write(
      `Publisher: ${entity?.name ?? endpoint.ownerEntityId}\nFeed: ${endpoint.url}\nVerification: ${endpoint.feedStatus}\nTerms: ${termsUrl}\nMethod: ${method}\n`,
    );
    const result = await approveSourceForIngestion(db, {
      endpointId,
      termsUrl,
      reviewedAt,
      reviewedByLabel: reviewerLabel,
      collectionMethod: method,
      restrictions: repeated(args, "restriction"),
      unresolvedQuestions: optional(args, "unresolved-questions"),
      evidenceNotes: optional(args, "evidence-notes"),
      activationReason: required(args, "activation-reason"),
      approvedMetadataFields:
        repeated(args, "metadata-field").length > 0
          ? repeated(args, "metadata-field")
          : undefined,
      retentionRestriction: optional(args, "retention"),
      attributionRequirement: optional(args, "attribution"),
      excerptRestriction: optional(args, "excerpt"),
      commercialUseRestriction: optional(args, "commercial"),
      reviewDueAt: optional(args, "review-due")
        ? new Date(required(args, "review-due"))
        : undefined,
      expiresAt: optional(args, "expires")
        ? new Date(required(args, "expires"))
        : undefined,
    });
    if (result.kind !== "approved") {
      throw new Error(result.message);
    }
    stdout.write(
      `Approved ${result.publisherName}. Policy review ${result.policyReviewId}; activation ${result.activationId}${result.alreadyActive ? " (already active)" : ""}.\n`,
    );
  } finally {
    await client.end();
  }
});
