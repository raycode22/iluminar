import { and, desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/server/db/schema";
import {
  auditEvents,
  sourceActivationHistory,
  sourceCollectionPolicyReviews,
  sourceEndpoints,
} from "@/server/db/schema";

type Database = PostgresJsDatabase<typeof schema>;

export type ApprovalResult =
  | { kind: "not_found"; message: string }
  | { kind: "ineligible"; message: string }
  | {
      kind: "approved";
      endpointId: string;
      policyReviewId: string;
      activationId: string;
      alreadyActive: boolean;
      publisherName: string;
    };

export async function approveSourceForIngestion(
  database: Database,
  input: {
    endpointId: string;
    termsUrl: string;
    reviewedAt: Date;
    reviewedByLabel: string;
    collectionMethod: "rss_metadata_only" | "prohibited" | "unclear";
    restrictions: string[];
    unresolvedQuestions?: string;
    evidenceNotes?: string;
    activationReason: string;
    approvedMetadataFields?: string[];
    retentionRestriction?: string;
    attributionRequirement?: string;
    excerptRestriction?: string;
    commercialUseRestriction?: string;
    reviewDueAt?: Date;
    expiresAt?: Date;
    supportingEvidence?: Record<string, unknown>[];
    contactHistory?: Record<string, unknown>[];
  },
): Promise<ApprovalResult> {
  return database.transaction(async (transaction) => {
    const [endpoint] = await transaction
      .select()
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.id, input.endpointId))
      .for("update")
      .limit(1);
    if (!endpoint) {
      return { kind: "not_found", message: "Source endpoint was not found" };
    }
    if (input.collectionMethod !== "rss_metadata_only") {
      return {
        kind: "ineligible",
        message:
          "Only an approved RSS metadata-only collection method can activate a source",
      };
    }
    if (endpoint.feedVerificationStatus !== "live_verified") {
      return {
        kind: "ineligible",
        message: `Feed verification status is ${endpoint.feedVerificationStatus}; a live-verified feed is required`,
      };
    }

    const [policy] = await transaction
      .insert(sourceCollectionPolicyReviews)
      .values({
        sourceEndpointId: endpoint.id,
        termsUrl: input.termsUrl,
        reviewedAt: input.reviewedAt,
        reviewedByLabel: input.reviewedByLabel,
        reviewerUserId: null,
        collectionMethod: input.collectionMethod,
        approvalStatus: "approved",
        restrictions: input.restrictions,
        unresolvedQuestions: input.unresolvedQuestions ?? null,
        evidenceNotes: input.evidenceNotes ?? null,
        authorizationStatus: "authorized_metadata",
        approvedScope:
          "Metadata, headline, canonical link, publisher attribution, and short permitted excerpt",
        approvedMetadataFields:
          input.approvedMetadataFields &&
          input.approvedMetadataFields.length > 0
            ? input.approvedMetadataFields
            : [
                "title",
                "link",
                "author",
                "publishedAt",
                "updatedAt",
                "language",
                "category",
                "imageUrl",
                "permittedExcerpt",
              ],
        retentionRestriction: input.retentionRestriction ?? null,
        attributionRequirement:
          input.attributionRequirement ??
          "Display the publisher name and link to the original article",
        excerptRestriction:
          input.excerptRestriction ??
          "Short feed-provided excerpt only; no full-text republication",
        commercialUseRestriction: input.commercialUseRestriction ?? null,
        reviewDueAt: input.reviewDueAt ?? null,
        expiresAt: input.expiresAt ?? null,
        supportingEvidence: input.supportingEvidence ?? [],
        contactHistory: input.contactHistory ?? [],
      })
      .returning({ id: sourceCollectionPolicyReviews.id });

    const alreadyActive =
      endpoint.status === "active" &&
      endpoint.deactivatedAt === null &&
      endpoint.validationStatus === "validated" &&
      endpoint.termsReviewed;
    if (!alreadyActive) {
      await transaction
        .update(sourceEndpoints)
        .set({
          status: "active",
          deactivatedAt: null,
          validationStatus: "validated",
          termsReviewed: true,
          policyReviewedAt: input.reviewedAt,
        })
        .where(eq(sourceEndpoints.id, endpoint.id));
    }

    const [activation] = await transaction
      .insert(sourceActivationHistory)
      .values({
        sourceEndpointId: endpoint.id,
        previousState: alreadyActive ? "active" : "inactive",
        nextState: "active",
        reason: input.activationReason,
        reviewerUserId: null,
        reviewerLabel: input.reviewedByLabel,
        policyReviewId: policy.id,
      })
      .returning({ id: sourceActivationHistory.id });

    await transaction.insert(auditEvents).values({
      actorUserId: null,
      action: "source.activate.local_operator",
      targetType: "source_endpoint",
      targetId: endpoint.id,
      metadata: {
        invocationSource: "local_operator",
        policyReviewId: policy.id,
        activationId: activation.id,
        termsUrl: input.termsUrl,
        alreadyActive,
      },
    });

    const [entity] = await transaction
      .select({ name: schema.entities.canonicalName })
      .from(schema.entities)
      .where(eq(schema.entities.id, endpoint.ownerEntityId))
      .limit(1);

    return {
      kind: "approved",
      endpointId: endpoint.id,
      policyReviewId: policy.id,
      activationId: activation.id,
      alreadyActive,
      publisherName: entity?.name ?? endpoint.ownerEntityId,
    };
  });
}

export async function setSourceActivationState(
  database: Database,
  input: {
    endpointId: string;
    nextState: "inactive" | "suspended" | "active";
    reason: string;
    reviewerLabel: string;
  },
): Promise<
  | { kind: "not_found"; message: string }
  | {
      kind: "updated";
      endpointId: string;
      previousState: "active" | "inactive" | "suspended";
      nextState: "active" | "inactive" | "suspended";
    }
> {
  return database.transaction(async (transaction) => {
    const [endpoint] = await transaction
      .select()
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.id, input.endpointId))
      .for("update")
      .limit(1);
    if (!endpoint) {
      return { kind: "not_found", message: "Source endpoint was not found" };
    }
    const previousState =
      endpoint.status === "active" &&
      endpoint.deactivatedAt === null &&
      endpoint.validationStatus === "validated" &&
      endpoint.termsReviewed
        ? ("active" as const)
        : endpoint.status === "suspended"
          ? ("suspended" as const)
          : ("inactive" as const);

    if (input.nextState === "active") {
      const [approvedPolicy] = await transaction
        .select({ id: sourceCollectionPolicyReviews.id })
        .from(sourceCollectionPolicyReviews)
        .where(
          and(
            eq(sourceCollectionPolicyReviews.sourceEndpointId, endpoint.id),
            eq(sourceCollectionPolicyReviews.approvalStatus, "approved"),
          ),
        )
        .orderBy(
          desc(sourceCollectionPolicyReviews.reviewedAt),
          desc(sourceCollectionPolicyReviews.createdAt),
        )
        .limit(1);
      if (
        !approvedPolicy ||
        endpoint.feedVerificationStatus !== "live_verified"
      ) {
        return {
          kind: "not_found",
          message:
            "Reactivation requires a live-verified feed and an approved collection policy review",
        };
      }
    }

    await transaction
      .update(sourceEndpoints)
      .set({
        status: input.nextState,
        deactivatedAt: input.nextState === "active" ? null : new Date(),
      })
      .where(eq(sourceEndpoints.id, endpoint.id));
    await transaction.insert(sourceActivationHistory).values({
      sourceEndpointId: endpoint.id,
      previousState,
      nextState: input.nextState,
      reason: input.reason,
      reviewerUserId: null,
      reviewerLabel: input.reviewerLabel,
    });
    await transaction.insert(auditEvents).values({
      actorUserId: null,
      action: `source.${input.nextState}.local_operator`,
      targetType: "source_endpoint",
      targetId: endpoint.id,
      metadata: {
        invocationSource: "local_operator",
        previousState,
        nextState: input.nextState,
        reason: input.reason,
      },
    });
    return {
      kind: "updated",
      endpointId: endpoint.id,
      previousState,
      nextState: input.nextState,
    };
  });
}

export async function reviewSourcePolicy(
  database: Database,
  input: {
    endpointId: string;
    termsUrl: string;
    reviewedAt: Date;
    reviewedByLabel: string;
    collectionMethod: "rss_metadata_only" | "prohibited" | "unclear";
    approvalStatus: "approved" | "rejected" | "pending";
    restrictions: string[];
    unresolvedQuestions?: string;
    evidenceNotes?: string;
    authorizationStatus?:
      | "not_reviewed"
      | "research_required"
      | "permission_requested"
      | "awaiting_response"
      | "authorized_metadata"
      | "authorized_licensed"
      | "restricted"
      | "declined"
      | "expired"
      | "under_legal_review";
    approvedScope?: string;
    approvedMetadataFields?: string[];
    retentionRestriction?: string;
    attributionRequirement?: string;
    excerptRestriction?: string;
    commercialUseRestriction?: string;
    reviewDueAt?: Date;
    expiresAt?: Date;
    supportingEvidence?: Record<string, unknown>[];
    contactHistory?: Record<string, unknown>[];
  },
): Promise<
  | { kind: "not_found"; message: string }
  | {
      kind: "recorded";
      policyReviewId: string;
      approvalStatus: "approved" | "rejected" | "pending";
    }
> {
  return database.transaction(async (transaction) => {
    const [endpoint] = await transaction
      .select({ id: sourceEndpoints.id })
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.id, input.endpointId))
      .limit(1);
    if (!endpoint) {
      return { kind: "not_found", message: "Source endpoint was not found" };
    }
    const [policy] = await transaction
      .insert(sourceCollectionPolicyReviews)
      .values({
        sourceEndpointId: endpoint.id,
        termsUrl: input.termsUrl,
        reviewedAt: input.reviewedAt,
        reviewedByLabel: input.reviewedByLabel,
        reviewerUserId: null,
        collectionMethod: input.collectionMethod,
        approvalStatus: input.approvalStatus,
        restrictions: input.restrictions,
        unresolvedQuestions: input.unresolvedQuestions ?? null,
        evidenceNotes: input.evidenceNotes ?? null,
        authorizationStatus:
          input.authorizationStatus ??
          (input.approvalStatus === "approved"
            ? "authorized_metadata"
            : input.approvalStatus === "rejected"
              ? "declined"
              : "permission_requested"),
        approvedScope: input.approvedScope ?? null,
        approvedMetadataFields: input.approvedMetadataFields ?? [],
        retentionRestriction: input.retentionRestriction ?? null,
        attributionRequirement: input.attributionRequirement ?? null,
        excerptRestriction: input.excerptRestriction ?? null,
        commercialUseRestriction: input.commercialUseRestriction ?? null,
        reviewDueAt: input.reviewDueAt ?? null,
        expiresAt: input.expiresAt ?? null,
        supportingEvidence: input.supportingEvidence ?? [],
        contactHistory: input.contactHistory ?? [],
      })
      .returning({ id: sourceCollectionPolicyReviews.id });
    await transaction.insert(auditEvents).values({
      actorUserId: null,
      action: "source.policy_review.local_operator",
      targetType: "source_endpoint",
      targetId: endpoint.id,
      metadata: {
        invocationSource: "local_operator",
        policyReviewId: policy.id,
        approvalStatus: input.approvalStatus,
        collectionMethod: input.collectionMethod,
        termsUrl: input.termsUrl,
      },
    });
    return {
      kind: "recorded",
      policyReviewId: policy.id,
      approvalStatus: input.approvalStatus,
    };
  });
}
