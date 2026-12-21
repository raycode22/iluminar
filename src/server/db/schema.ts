import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  uniqueIndex,
  varchar,
  customType,
} from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

export const entityTypeEnum = pgEnum("entity_type", [
  "organization",
  "publisher",
  "newsroom",
  "program",
  "podcast",
  "creator",
  "channel",
  "agency",
  "company",
  "political_actor",
  "institution",
  "other",
]);

export const relationshipStatusEnum = pgEnum("relationship_status", [
  "verified",
  "attributed",
  "disputed",
  "alleged",
  "historical",
  "unknown",
]);

export const reviewStatusEnum = pgEnum("review_status", [
  "draft",
  "under_review",
  "reviewed",
  "disputed",
  "corrected",
  "superseded",
]);

export const ingestionRunStatusEnum = pgEnum("ingestion_run_status", [
  "running",
  "succeeded",
  "partial",
  "failed",
]);

export const ingestionJobStatusEnum = pgEnum("ingestion_job_status", [
  "pending",
  "claimed",
  "running",
  "succeeded",
  "failed",
]);

export const evidenceRelationEnum = pgEnum("evidence_relation", [
  "supports",
  "contradicts",
  "qualifies",
  "inconclusive",
]);

export const analyticalDimensionEnum = pgEnum("analytical_dimension", [
  "political_alignment",
  "institutional_orientation",
  "editorial_perspective",
  "ownership_interests",
  "issue_perspective",
  "geographic_perspective",
  "coverage_diversity",
  "article_framing",
]);

export const analyticalLayerEnum = pgEnum("analytical_layer", [
  "media_landscape",
  "coverage_comparison",
  "claim_analysis",
]);

export const userRoleEnum = pgEnum("user_role", [
  "administrator",
  "editor",
  "reviewer",
  "analyst",
  "read_only",
]);

export const sourceValidationStatusEnum = pgEnum("source_validation_status", [
  "unvalidated",
  "under_review",
  "validated",
  "rejected",
  "suspended",
]);

export const feedVerificationStatusEnum = pgEnum("feed_verification_status", [
  "not_checked",
  "live_verified",
  "third_party_listed_not_tested",
  "not_found",
  "invalid_feed",
  "blocked",
  "robots_disallowed",
  "temporarily_unavailable",
  "under_review",
]);

export const sourceRoleEnum = pgEnum("source_role", [
  "news_publisher",
  "broadcast_newsroom",
  "radio_newsroom",
  "state_broadcaster",
  "regional_local_publisher",
  "government_communications_agency",
  "official_data_public_information_agency",
  "investigative_organization",
  "fact_checking_organization",
  "media_watchdog",
  "alternative_grassroots_media",
  "news_aggregator",
  "international_news_organization",
  "diaspora_publication",
  "other_unclassified",
]);

export const sourceRoleReviewStatusEnum = pgEnum("source_role_review_status", [
  "suggested",
  "reviewed",
  "rejected",
  "superseded",
  "synthetic_fixture",
]);

export const contentRoleEnum = pgEnum("content_role", [
  "journalism_reporting",
  "government_announcement",
  "official_statistical_release",
  "weather_disaster_advisory",
  "regulatory_institutional_document",
  "fact_check",
  "media_monitoring_report",
  "commentary_opinion",
  "aggregated_republished_content",
]);

export const editorialOrientationCategoryEnum = pgEnum(
  "editorial_orientation_category",
  [
    "grassroots_progressive_left",
    "opposition_administration_critical",
    "institutional_corporate_center",
    "establishment_pro_administration",
    "populist_factional_partisan",
    "mixed_issue_dependent",
  ],
);

export const orientationAssessmentStateEnum = pgEnum(
  "orientation_assessment_state",
  [
    "category_assigned",
    "unclassified",
    "insufficient_evidence",
    "under_review",
  ],
);

export const assessmentEvidenceRoleEnum = pgEnum("assessment_evidence_role", [
  "supports",
  "counterevidence",
  "context",
]);

export const framingReviewDecisionEnum = pgEnum("framing_review_decision", [
  "accept",
  "dispute",
  "correct",
]);

export const coverageGapTypeEnum = pgEnum("coverage_gap_type", [
  "establishment",
  "mainstream",
  "cross_spectrum",
]);

export const claimAssessmentOutcomeEnum = pgEnum("claim_assessment_outcome", [
  "supported",
  "contradicted",
  "mixed",
  "unresolved",
  "insufficient_evidence",
]);

export const collectionPolicyMethodEnum = pgEnum("collection_policy_method", [
  "rss_metadata_only",
  "prohibited",
  "unclear",
]);

export const collectionPolicyApprovalEnum = pgEnum(
  "collection_policy_approval",
  ["approved", "rejected", "pending"],
);

export const collectionAuthorizationStatusEnum = pgEnum(
  "collection_authorization_status",
  [
    "not_reviewed",
    "research_required",
    "permission_requested",
    "awaiting_response",
    "authorized_metadata",
    "authorized_licensed",
    "restricted",
    "declined",
    "expired",
    "under_legal_review",
  ],
);

export const agentAutonomyLevelEnum = pgEnum("agent_autonomy_level", [
  "propose",
  "act_with_audit",
  "act_and_self_correct",
  "restricted",
]);

export const agentTaskStatusEnum = pgEnum("agent_task_status", [
  "pending",
  "queued",
  "running",
  "succeeded",
  "failed",
  "retry_wait",
  "cancelled",
  "quota_exhausted",
]);

export const correspondenceDirectionEnum = pgEnum("correspondence_direction", [
  "inbound",
  "outbound",
  "internal",
]);

export const correspondenceKindEnum = pgEnum("correspondence_kind", [
  "research_note",
  "request_prepared",
  "request_submitted",
  "publisher_response",
  "clarification",
  "permission_granted",
  "permission_declined",
  "permission_withdrawn",
  "internal_note",
]);

export const sourceActivationStateEnum = pgEnum("source_activation_state", [
  "active",
  "inactive",
  "suspended",
]);

export const duplicateDecisionEnum = pgEnum("duplicate_decision", [
  "exact_duplicate",
  "same_canonical_article",
  "updated_article",
  "near_duplicate",
  "separate_reporting",
]);

export const storyMatchDecisionEnum = pgEnum("story_match_decision", [
  "auto_assigned",
  "needs_review",
  "rejected",
]);

export const storyInclusionReviewStatusEnum = pgEnum(
  "story_inclusion_review_status",
  ["automatic", "needs_review", "reviewed", "rejected"],
);

export const entities = pgTable(
  "entities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entityType: entityTypeEnum("entity_type").notNull(),
    canonicalName: varchar("canonical_name", { length: 300 }).notNull(),
    aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
    identityRole: varchar("identity_role", { length: 40 })
      .notNull()
      .default("publisher"),
    canonicalDomain: varchar("canonical_domain", { length: 300 }),
    publicDocumentationUrl: text("public_documentation_url"),
    status: varchar("status", { length: 40 }).notNull().default("active"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("entities_type_idx").on(table.entityType),
    uniqueIndex("entities_canonical_name_idx").on(table.canonicalName),
  ],
);

export const sourceEndpoints = pgTable(
  "source_endpoints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerEntityId: uuid("owner_entity_id")
      .notNull()
      .references(() => entities.id),
    platform: varchar("platform", { length: 80 }).notNull(),
    endpointType: varchar("endpoint_type", { length: 80 }).notNull(),
    url: text("url").notNull(),
    externalId: varchar("external_id", { length: 300 }),
    termsReviewed: boolean("terms_reviewed").notNull().default(false),
    status: varchar("status", { length: 40 }).notNull().default("active"),
    pollIntervalSeconds: integer("poll_interval_seconds")
      .notNull()
      .default(3600),
    lastPolledAt: timestamp("last_polled_at", { withTimezone: true }),
    nextPollAt: timestamp("next_poll_at", { withTimezone: true }),
    policyReviewedAt: timestamp("policy_reviewed_at", { withTimezone: true }),
    robotsDirective: varchar("robots_directive", { length: 40 }),
    validationStatus: sourceValidationStatusEnum("validation_status")
      .notNull()
      .default("unvalidated"),
    feedVerificationStatus: feedVerificationStatusEnum(
      "feed_verification_status",
    )
      .notNull()
      .default("not_checked"),
    feedLastCheckedAt: timestamp("feed_last_checked_at", {
      withTimezone: true,
    }),
    feedLastSuccessfulAt: timestamp("feed_last_successful_at", {
      withTimezone: true,
    }),
    feedLastError: text("feed_last_error"),
    feedHttpStatus: integer("feed_http_status"),
    feedParserResult: jsonb("feed_parser_result")
      .$type<Record<string, unknown> | null>()
      .default(null),
    feedVerificationMethod: varchar("feed_verification_method", {
      length: 100,
    }),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    feedFormat: varchar("feed_format", { length: 40 })
      .notNull()
      .default("rss_atom"),
    language: varchar("language", { length: 40 }),
    geographicCoverage: jsonb("geographic_coverage")
      .$type<string[]>()
      .notNull()
      .default([]),
    geographicCoverageProvenance: jsonb("geographic_coverage_provenance")
      .$type<
        Record<string, { provenance: string; confidence: number | null }>
      >()
      .notNull()
      .default({}),
    languageProvenance: varchar("language_provenance", { length: 40 }),
    sourceTypeFacets: jsonb("source_type_facets")
      .$type<string[]>()
      .notNull()
      .default([]),
    mediaFormatFacets: jsonb("media_format_facets")
      .$type<string[]>()
      .notNull()
      .default([]),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("source_endpoints_owner_idx").on(table.ownerEntityId),
    uniqueIndex("source_endpoints_url_idx").on(table.url),
  ],
);

export const ingestionJobs = pgTable(
  "ingestion_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => sourceEndpoints.id, { onDelete: "cascade" }),
    idempotencyKey: varchar("idempotency_key", { length: 200 }).notNull(),
    status: ingestionJobStatusEnum("status").notNull().default("pending"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    availableAt: timestamp("available_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    claimTokenHash: varchar("claim_token_hash", { length: 64 }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    lastErrorCode: varchar("last_error_code", { length: 100 }),
    lastErrorMessage: text("last_error_message"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("ingestion_jobs_idempotency_key_idx").on(table.idempotencyKey),
    index("ingestion_jobs_due_idx").on(table.status, table.availableAt),
    index("ingestion_jobs_endpoint_idx").on(table.endpointId, table.status),
    index("ingestion_jobs_lease_idx").on(table.leaseExpiresAt),
  ],
);

export const entityRelationships = pgTable(
  "entity_relationships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subjectEntityId: uuid("subject_entity_id")
      .notNull()
      .references(() => entities.id),
    relatedEntityId: uuid("related_entity_id")
      .notNull()
      .references(() => entities.id),
    relationshipType: varchar("relationship_type", { length: 100 }).notNull(),
    status: relationshipStatusEnum("status").notNull().default("unknown"),
    validFrom: timestamp("valid_from", { withTimezone: true }),
    validTo: timestamp("valid_to", { withTimezone: true }),
    evidenceStatus: varchar("evidence_status", { length: 40 })
      .notNull()
      .default("unresolved"),
    evidenceReferences: jsonb("evidence_references")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    methodologyVersionId: uuid("methodology_version_id").references(
      () => methodologyVersions.id,
    ),
    confidence: integer("confidence"),
    rationale: text("rationale"),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("entity_relationships_subject_idx").on(table.subjectEntityId),
    index("entity_relationships_related_idx").on(table.relatedEntityId),
    check(
      "entity_relationship_confidence_check",
      sql`${table.confidence} IS NULL OR (${table.confidence} BETWEEN 0 AND 100)`,
    ),
    check(
      "entity_relationship_validity_check",
      sql`${table.validTo} IS NULL OR ${table.validFrom} IS NULL OR ${table.validTo} > ${table.validFrom}`,
    ),
  ],
);

export const sourceFacets = pgTable(
  "source_facets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    facetType: varchar("facet_type", { length: 80 }).notNull(),
    facetKey: varchar("facet_key", { length: 120 }).notNull(),
    label: varchar("label", { length: 200 }).notNull(),
  },
  (table) => [
    uniqueIndex("source_facets_type_key_idx").on(
      table.facetType,
      table.facetKey,
    ),
  ],
);

export const sourceEndpointFacets = pgTable(
  "source_endpoint_facets",
  {
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => sourceEndpoints.id, { onDelete: "cascade" }),
    facetId: uuid("facet_id")
      .notNull()
      .references(() => sourceFacets.id, { onDelete: "cascade" }),
    validFrom: timestamp("valid_from", { withTimezone: true }),
    validTo: timestamp("valid_to", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("source_endpoint_facets_pk").on(
      table.endpointId,
      table.facetId,
    ),
  ],
);

export const contentItems = pgTable(
  "content_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => sourceEndpoints.id),
    canonicalUrl: text("canonical_url").notNull(),
    platformId: varchar("platform_id", { length: 300 }),
    title: text("title").notNull(),
    author: varchar("author", { length: 300 }),
    contentMode: varchar("content_mode", { length: 80 }),
    contentRole: contentRoleEnum("content_role"),
    language: varchar("language", { length: 40 }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    collectedAt: timestamp("collected_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    permittedExcerpt: text("permitted_excerpt"),
    fingerprint: varchar("fingerprint", { length: 128 }).notNull(),
    extractionVersion: varchar("extraction_version", { length: 80 }).notNull(),
    rightsMetadata: jsonb("rights_metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    ingestionRunId: uuid("ingestion_run_id").references(
      () => ingestionRuns.id,
      { onDelete: "set null" },
    ),
    externalGuid: varchar("external_guid", { length: 1000 }),
    imageUrl: text("image_url"),
    category: varchar("category", { length: 200 }),
    acquisitionMethod: varchar("acquisition_method", { length: 100 })
      .notNull()
      .default("rss_atom"),
    provenance: jsonb("provenance")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    languageSource: varchar("language_source", { length: 40 }),
    languageConfidence: integer("language_confidence"),
    relevanceClassification: varchar("relevance_classification", {
      length: 40,
    }),
    relevanceConfidence: integer("relevance_confidence"),
    relevanceClassifierVersion: varchar("relevance_classifier_version", {
      length: 80,
    }),
    relevanceEvidence: jsonb("relevance_evidence")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("content_items_canonical_url_idx").on(table.canonicalUrl),
    uniqueIndex("content_items_fingerprint_idx").on(table.fingerprint),
    uniqueIndex("content_items_endpoint_guid_idx").on(
      table.endpointId,
      table.externalGuid,
    ),
    index("content_items_published_idx").on(table.publishedAt),
    index("content_items_endpoint_idx").on(table.endpointId),
    index("content_items_endpoint_published_idx").on(
      table.endpointId,
      table.publishedAt,
    ),
  ],
);

export const storyClusters = pgTable("story_clusters", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: varchar("title", { length: 300 }).notNull(),
  summary: text("summary"),
  status: varchar("status", { length: 40 }).notNull().default("draft"),
  topicTags: jsonb("topic_tags").$type<string[]>().notNull().default([]),
  locationTags: jsonb("location_tags").$type<string[]>().notNull().default([]),
  startedAt: timestamp("started_at", { withTimezone: true }),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
  methodVersion: varchar("method_version", { length: 80 })
    .notNull()
    .default("manual-v1"),
  origin: varchar("origin", { length: 40 }).notNull().default("manual"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const storyClusterItems = pgTable(
  "story_cluster_items",
  {
    storyClusterId: uuid("story_cluster_id")
      .notNull()
      .references(() => storyClusters.id, { onDelete: "cascade" }),
    contentItemId: uuid("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    matchConfidence: integer("match_confidence"),
    methodVersion: varchar("method_version", { length: 80 }).notNull(),
    inclusionStatus: varchar("inclusion_status", { length: 40 }).notNull(),
    rationale: text("rationale"),
    reviewStatus: storyInclusionReviewStatusEnum("review_status")
      .notNull()
      .default("automatic"),
    assignedAt: timestamp("assigned_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("story_cluster_items_pk").on(
      table.storyClusterId,
      table.contentItemId,
    ),
    uniqueIndex("story_cluster_items_content_unique_idx").on(
      table.contentItemId,
    ),
  ],
);

export const methodologyVersions = pgTable(
  "methodology_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 200 }).notNull(),
    version: varchar("version", { length: 80 }).notNull(),
    effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
    changeRationale: text("change_rationale"),
    publicationState: varchar("publication_state", { length: 40 })
      .notNull()
      .default("draft"),
  },
  (table) => [
    uniqueIndex("methodology_name_version_idx").on(table.name, table.version),
  ],
);

export const contentItemRevisions = pgTable(
  "content_item_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contentItemId: uuid("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    observedAt: timestamp("observed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    title: text("title").notNull(),
    permittedExcerpt: text("permitted_excerpt"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    canonicalUrl: text("canonical_url"),
    fingerprint: varchar("fingerprint", { length: 128 }),
    author: varchar("author", { length: 300 }),
    language: varchar("language", { length: 40 }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    changeType: varchar("change_type", { length: 60 })
      .notNull()
      .default("metadata_update"),
  },
  (table) => [
    index("content_item_revisions_item_idx").on(table.contentItemId),
    index("content_item_revisions_observed_idx").on(table.observedAt),
  ],
);

export const ingestionRuns = pgTable(
  "ingestion_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobId: uuid("job_id").references(() => ingestionJobs.id, {
      onDelete: "set null",
    }),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => sourceEndpoints.id),
    status: ingestionRunStatusEnum("status").notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    httpStatus: integer("http_status"),
    itemsSeen: integer("items_seen").notNull().default(0),
    itemsCreated: integer("items_created").notNull().default(0),
    itemsUpdated: integer("items_updated").notNull().default(0),
    itemsRejected: integer("items_rejected").notNull().default(0),
    duplicatesFound: integer("duplicates_found").notNull().default(0),
    errorCode: varchar("error_code", { length: 100 }),
    errorMessage: text("error_message"),
    extractionVersion: varchar("extraction_version", { length: 80 }).notNull(),
    retryCount: integer("retry_count").notNull().default(0),
  },
  (table) => [
    index("ingestion_runs_endpoint_idx").on(table.endpointId),
    index("ingestion_runs_started_idx").on(table.startedAt),
    index("ingestion_runs_job_idx").on(table.jobId),
  ],
);

export const storyClusterCorrections = pgTable(
  "story_cluster_corrections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storyClusterId: uuid("story_cluster_id").references(
      () => storyClusters.id,
      {
        onDelete: "cascade",
      },
    ),
    contentItemId: uuid("content_item_id").references(() => contentItems.id, {
      onDelete: "cascade",
    }),
    action: varchar("action", { length: 40 }).notNull(),
    rationale: text("rationale").notNull(),
    evidenceReferences: jsonb("evidence_references")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    methodVersion: varchar("method_version", { length: 80 }).notNull(),
    matchConfidence: integer("match_confidence"),
    reviewerState: reviewStatusEnum("reviewer_state")
      .notNull()
      .default("under_review"),
    targetStoryClusterId: uuid("target_story_cluster_id").references(
      () => storyClusters.id,
      { onDelete: "set null" },
    ),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    appliedByLabel: varchar("applied_by_label", { length: 200 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("story_cluster_corrections_story_idx").on(table.storyClusterId),
  ],
);

export const evidenceItems = pgTable(
  "evidence_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceUrl: text("source_url").notNull(),
    sourceEntityId: uuid("source_entity_id").references(() => entities.id),
    contentItemId: uuid("content_item_id").references(() => contentItems.id),
    evidenceType: varchar("evidence_type", { length: 80 }).notNull(),
    publicationDate: timestamp("publication_date", { withTimezone: true }),
    permittedExcerpt: text("permitted_excerpt"),
    provenance: jsonb("provenance")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    independence: varchar("independence", { length: 80 }),
    directness: varchar("directness", { length: 80 }),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("evidence_items_source_idx").on(table.sourceEntityId),
    index("evidence_items_created_idx").on(table.createdAt),
    // Ledger records deduplicate on (content item, source URL, evidence type).
    // The predicate scopes the constraint to ledger rows, which always carry a
    // provenance collector, and to rows tied to a content item. Other evidence
    // writers (for example per-assessment framing evidence) may legitimately
    // repeat the same source material.
    uniqueIndex("evidence_items_ledger_dedupe_idx")
      .on(table.contentItemId, table.sourceUrl, table.evidenceType)
      .where(
        sql`${table.provenance} ? 'collector' and ${table.contentItemId} is not null`,
      ),
  ],
);

export const claims = pgTable(
  "claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    normalizedClaim: text("normalized_claim").notNull(),
    sourceContentItemId: uuid("source_content_item_id").references(
      () => contentItems.id,
    ),
    claimSpan: text("claim_span"),
    scope: text("scope"),
    methodVersion: varchar("method_version", { length: 80 }).notNull(),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Claims deduplicate on (source content item, normalized claim). The MD5
    // expression keeps the index entry bounded for claims up to 4000 characters
    // (a plain text index can exceed the btree row limit); recordClaim re-checks
    // the exact text after a conflict.
    uniqueIndex("claims_source_normalized_idx")
      .on(table.sourceContentItemId, sql`md5(${table.normalizedClaim})`)
      .where(sql`${table.sourceContentItemId} is not null`),
    index("claims_created_idx").on(table.createdAt),
  ],
);

export const claimEvidence = pgTable(
  "claim_evidence",
  {
    claimId: uuid("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    evidenceItemId: uuid("evidence_item_id")
      .notNull()
      .references(() => evidenceItems.id, { onDelete: "cascade" }),
    relation: evidenceRelationEnum("relation").notNull(),
    rationale: text("rationale").notNull(),
    confidence: integer("confidence"),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
  },
  (table) => [
    uniqueIndex("claim_evidence_pk").on(table.claimId, table.evidenceItemId),
    index("claim_evidence_evidence_idx").on(table.evidenceItemId),
  ],
);

export const analyticalAssessments = pgTable(
  "analytical_assessments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subjectEntityId: uuid("subject_entity_id").references(() => entities.id),
    contentItemId: uuid("content_item_id").references(() => contentItems.id),
    storyClusterId: uuid("story_cluster_id").references(() => storyClusters.id),
    layer: analyticalLayerEnum("layer").notNull(),
    dimension: analyticalDimensionEnum("dimension").notNull(),
    scope: text("scope").notNull(),
    periodStart: timestamp("period_start", { withTimezone: true }),
    periodEnd: timestamp("period_end", { withTimezone: true }),
    methodVersion: varchar("method_version", { length: 80 }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    confidence: integer("confidence"),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("analytical_assessments_subject_idx").on(table.subjectEntityId),
    index("analytical_assessments_dimension_idx").on(table.dimension),
  ],
);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 320 }).notNull(),
    displayName: varchar("display_name", { length: 200 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    passwordSalt: text("password_salt").notNull(),
    role: userRoleEnum("role").notNull().default("read_only"),
    status: varchar("status", { length: 40 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("users_email_idx").on(table.email)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ipHash: varchar("ip_hash", { length: 64 }),
    userAgentHash: varchar("user_agent_hash", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("sessions_token_hash_idx").on(table.tokenHash),
    index("sessions_user_idx").on(table.userId),
  ],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorUserId: uuid("actor_user_id").references(() => users.id),
    action: varchar("action", { length: 120 }).notNull(),
    targetType: varchar("target_type", { length: 120 }).notNull(),
    targetId: varchar("target_id", { length: 300 }),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    ipHash: varchar("ip_hash", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("audit_events_actor_idx").on(table.actorUserId),
    index("audit_events_action_idx").on(table.action),
  ],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const configurationEntries = pgTable(
  "configuration_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    namespace: varchar("namespace", { length: 120 }).notNull(),
    key: varchar("key", { length: 160 }).notNull(),
    value: jsonb("value").$type<Record<string, unknown> | string>().notNull(),
    schemaVersion: integer("schema_version").notNull().default(1),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("configuration_entries_namespace_key_idx").on(
      table.namespace,
      table.key,
    ),
  ],
);

export const configurationHistory = pgTable(
  "configuration_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => configurationEntries.id),
    previousValue: jsonb("previous_value").$type<
      Record<string, unknown> | string | null
    >(),
    nextValue: jsonb("next_value")
      .$type<Record<string, unknown> | string>()
      .notNull(),
    changeReason: text("change_reason").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("configuration_history_entry_idx").on(table.entryId),
    index("configuration_history_created_idx").on(table.createdAt),
  ],
);

export const providerCredentialTypeEnum = pgEnum("provider_credential_type", [
  "ai_model",
  "news_api",
]);

export const providerCredentialStatusEnum = pgEnum(
  "provider_credential_status",
  ["active", "disabled", "revoked"],
);

export const providerCredentials = pgTable(
  "provider_credentials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    providerType: providerCredentialTypeEnum("provider_type").notNull(),
    providerKey: varchar("provider_key", { length: 80 }).notNull(),
    label: varchar("label", { length: 200 }).notNull(),
    ciphertext: bytea("ciphertext").notNull(),
    nonce: varchar("nonce", { length: 24 }).notNull(),
    authTag: varchar("auth_tag", { length: 32 }).notNull(),
    keyVersion: integer("key_version").notNull().default(1),
    maskedHint: varchar("masked_hint", { length: 40 }).notNull(),
    status: providerCredentialStatusEnum("status").notNull().default("active"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
  },
  (table) => [
    index("provider_credentials_type_key_idx").on(
      table.providerType,
      table.providerKey,
    ),
    index("provider_credentials_status_idx").on(table.status),
  ],
);

export const sourceReviewHistory = pgTable(
  "source_review_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceEndpointId: uuid("source_endpoint_id")
      .notNull()
      .references(() => sourceEndpoints.id, { onDelete: "cascade" }),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id),
    previousStatus: sourceValidationStatusEnum("previous_status"),
    nextStatus: sourceValidationStatusEnum("next_status").notNull(),
    rationale: text("rationale").notNull(),
    evidenceReferences: jsonb("evidence_references")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    methodVersion: varchar("method_version", { length: 80 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("source_review_history_source_idx").on(table.sourceEndpointId),
  ],
);

export const sourceDirectoryImportRuns = pgTable(
  "source_directory_import_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceFilename: varchar("source_filename", { length: 300 }).notNull(),
    sourceSha256: varchar("source_sha256", { length: 64 }).notNull(),
    requestedByUserId: uuid("requested_by_user_id").references(() => users.id),
    status: varchar("status", { length: 24 }).notNull(),
    parsedRows: integer("parsed_rows").notNull().default(0),
    blankRows: integer("blank_rows").notNull().default(0),
    namedRecords: integer("named_records").notNull().default(0),
    insertedRecords: integer("inserted_records").notNull().default(0),
    updatedRecords: integer("updated_records").notNull().default(0),
    skippedRecords: integer("skipped_records").notNull().default(0),
    rejectedRecords: integer("rejected_records").notNull().default(0),
    report: jsonb("report")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("source_directory_import_runs_created_idx").on(table.createdAt),
  ],
);

export const sourceDirectoryEntries = pgTable(
  "source_directory_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    stableKey: varchar("stable_key", { length: 300 }).notNull(),
    entityId: uuid("entity_id")
      .notNull()
      .references(() => entities.id, { onDelete: "cascade" }),
    endpointId: uuid("endpoint_id").references(() => sourceEndpoints.id, {
      onDelete: "set null",
    }),
    lastImportRunId: uuid("last_import_run_id")
      .notNull()
      .references(() => sourceDirectoryImportRuns.id),
    rowNumber: integer("row_number").notNull(),
    displayName: text("display_name").notNull(),
    sourceType: text("source_type"),
    coverageFocus: text("coverage_focus"),
    websiteUrl: text("website_url"),
    candidateFeedUrl: text("candidate_feed_url"),
    feedStatusClaim: text("feed_status_claim"),
    socialPresenceNotes: text("social_presence_notes"),
    verificationNotes: text("verification_notes"),
    notes: text("notes"),
    rawHeaders: text("raw_headers").array().notNull(),
    rawCells: text("raw_cells").array().notNull(),
    normalizedName: varchar("normalized_name", { length: 300 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("source_directory_entries_stable_key_idx").on(table.stableKey),
    uniqueIndex("source_directory_entries_entity_idx").on(table.entityId),
    uniqueIndex("source_directory_entries_normalized_name_idx").on(
      table.normalizedName,
    ),
    index("source_directory_entries_import_run_idx").on(table.lastImportRunId),
  ],
);

export const entitySourceRoles = pgTable(
  "entity_source_roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entityId: uuid("entity_id")
      .notNull()
      .references(() => entities.id, { onDelete: "cascade" }),
    role: sourceRoleEnum("role").notNull(),
    reviewStatus: sourceRoleReviewStatusEnum("review_status")
      .notNull()
      .default("suggested"),
    rationale: text("rationale"),
    evidenceReferences: jsonb("evidence_references")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    sourceDirectoryEntryId: uuid("source_directory_entry_id").references(
      () => sourceDirectoryEntries.id,
      { onDelete: "set null" },
    ),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("entity_source_roles_entity_role_idx").on(
      table.entityId,
      table.role,
    ),
    index("entity_source_roles_review_status_idx").on(table.reviewStatus),
  ],
);

export const entitySourceRoleReviewHistory = pgTable(
  "entity_source_role_review_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entitySourceRoleId: uuid("entity_source_role_id")
      .notNull()
      .references(() => entitySourceRoles.id, { onDelete: "cascade" }),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id),
    previousStatus: sourceRoleReviewStatusEnum("previous_status"),
    nextStatus: sourceRoleReviewStatusEnum("next_status").notNull(),
    rationale: text("rationale").notNull(),
    evidenceReferences: jsonb("evidence_references")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("entity_source_role_review_history_role_idx").on(
      table.entitySourceRoleId,
      table.createdAt,
    ),
  ],
);

export const feedVerificationAttempts = pgTable(
  "feed_verification_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceEndpointId: uuid("source_endpoint_id")
      .notNull()
      .references(() => sourceEndpoints.id, { onDelete: "cascade" }),
    initiatedByUserId: uuid("initiated_by_user_id").references(() => users.id),
    status: feedVerificationStatusEnum("status").notNull(),
    robotsStatus: varchar("robots_status", { length: 24 }),
    httpStatus: integer("http_status"),
    parserResult: jsonb("parser_result")
      .$type<Record<string, unknown> | null>()
      .default(null),
    error: text("error"),
    method: varchar("method", { length: 100 }).notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("feed_verification_attempts_endpoint_idx").on(
      table.sourceEndpointId,
      table.checkedAt,
    ),
  ],
);

export const reviewDecisions = pgTable("review_decisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  targetType: varchar("target_type", { length: 120 }).notNull(),
  targetId: varchar("target_id", { length: 300 }).notNull(),
  reviewerUserId: uuid("reviewer_user_id").references(() => users.id),
  decision: varchar("decision", { length: 40 }).notNull(),
  rationale: text("rationale").notNull(),
  evidenceReferences: jsonb("evidence_references")
    .$type<Record<string, unknown>[]>()
    .notNull()
    .default([]),
  methodVersion: varchar("method_version", { length: 80 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const disputes = pgTable("disputes", {
  id: uuid("id").primaryKey().defaultRandom(),
  targetType: varchar("target_type", { length: 120 }).notNull(),
  targetId: varchar("target_id", { length: 300 }).notNull(),
  submitterUserId: uuid("submitter_user_id").references(() => users.id),
  status: varchar("status", { length: 40 }).notNull().default("open"),
  description: text("description").notNull(),
  evidenceReferences: jsonb("evidence_references")
    .$type<Record<string, unknown>[]>()
    .notNull()
    .default([]),
  resolution: text("resolution"),
  resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 320 }).notNull(),
    ipHash: varchar("ip_hash", { length: 64 }),
    succeeded: boolean("succeeded").notNull().default(false),
    attemptedAt: timestamp("attempted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("login_attempts_email_idx").on(table.email),
    index("login_attempts_attempted_idx").on(table.attemptedAt),
  ],
);

export const ingestionRateWindows = pgTable(
  "ingestion_rate_windows",
  {
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => sourceEndpoints.id, { onDelete: "cascade" }),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    requestCount: integer("request_count").notNull().default(0),
  },
  (table) => [
    uniqueIndex("ingestion_rate_windows_pk").on(
      table.endpointId,
      table.windowStart,
    ),
  ],
);

export const ingestionRateLimitWindows = pgTable(
  "ingestion_rate_limit_windows",
  {
    bucketKey: varchar("bucket_key", { length: 200 }).notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    requestCount: integer("request_count").notNull().default(0),
  },
  (table) => [
    uniqueIndex("ingestion_rate_limit_windows_pk").on(
      table.bucketKey,
      table.windowStart,
    ),
  ],
);

export const orientationAssessments = pgTable(
  "orientation_assessments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subjectEntityId: uuid("subject_entity_id")
      .notNull()
      .references(() => entities.id),
    category: editorialOrientationCategoryEnum("category"),
    state: orientationAssessmentStateEnum("state").notNull(),
    scope: varchar("scope", { length: 200 }).notNull(),
    issueContext: varchar("issue_context", { length: 300 }),
    periodStart: timestamp("period_start", { withTimezone: true }),
    periodEnd: timestamp("period_end", { withTimezone: true }),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    methodologyVersionId: uuid("methodology_version_id")
      .notNull()
      .references(() => methodologyVersions.id),
    rationale: text("rationale").notNull(),
    confidence: integer("confidence"),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
    supersedesAssessmentId: uuid("supersedes_assessment_id").references(
      (): AnyPgColumn => orientationAssessments.id,
    ),
    assessedAt: timestamp("assessed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("orientation_assessments_subject_idx").on(table.subjectEntityId),
    index("orientation_assessments_method_idx").on(table.methodologyVersionId),
    check(
      "orientation_assessment_category_state_check",
      sql`(${table.state} = 'category_assigned' AND ${table.category} IS NOT NULL) OR (${table.state} <> 'category_assigned' AND ${table.category} IS NULL)`,
    ),
    check(
      "orientation_assessment_confidence_check",
      sql`${table.confidence} IS NULL OR (${table.confidence} BETWEEN 0 AND 100)`,
    ),
    check(
      "orientation_assessment_period_check",
      sql`${table.periodEnd} IS NULL OR ${table.periodStart} IS NULL OR ${table.periodEnd} > ${table.periodStart}`,
    ),
    check(
      "orientation_assessment_effective_check",
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveFrom} IS NULL OR ${table.effectiveTo} > ${table.effectiveFrom}`,
    ),
  ],
);

export const orientationAssessmentEvidence = pgTable(
  "orientation_assessment_evidence",
  {
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => orientationAssessments.id, { onDelete: "cascade" }),
    evidenceItemId: uuid("evidence_item_id")
      .notNull()
      .references(() => evidenceItems.id),
    role: assessmentEvidenceRoleEnum("role").notNull(),
    rationale: text("rationale").notNull(),
  },
  (table) => [
    uniqueIndex("orientation_assessment_evidence_pk").on(
      table.assessmentId,
      table.evidenceItemId,
    ),
    index("orientation_assessment_evidence_evidence_idx").on(
      table.evidenceItemId,
    ),
  ],
);

export const editorialPracticeAssessments = pgTable(
  "editorial_practice_assessments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subjectEntityId: uuid("subject_entity_id")
      .notNull()
      .references(() => entities.id),
    scope: varchar("scope", { length: 200 }).notNull(),
    verificationTransparency: text("verification_transparency"),
    reportingOpinionSeparation: text("reporting_opinion_separation"),
    advocacyPartisanship: text("advocacy_partisanship"),
    periodStart: timestamp("period_start", { withTimezone: true }),
    periodEnd: timestamp("period_end", { withTimezone: true }),
    methodologyVersionId: uuid("methodology_version_id")
      .notNull()
      .references(() => methodologyVersions.id),
    rationale: text("rationale").notNull(),
    confidence: integer("confidence"),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
    supersedesAssessmentId: uuid("supersedes_assessment_id").references(
      (): AnyPgColumn => editorialPracticeAssessments.id,
    ),
    assessedAt: timestamp("assessed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("editorial_practice_assessments_subject_idx").on(
      table.subjectEntityId,
    ),
    index("editorial_practice_assessments_method_idx").on(
      table.methodologyVersionId,
    ),
    check(
      "editorial_practice_assessment_confidence_check",
      sql`${table.confidence} IS NULL OR (${table.confidence} BETWEEN 0 AND 100)`,
    ),
    check(
      "editorial_practice_assessment_period_check",
      sql`${table.periodEnd} IS NULL OR ${table.periodStart} IS NULL OR ${table.periodEnd} > ${table.periodStart}`,
    ),
  ],
);

export const editorialPracticeAssessmentEvidence = pgTable(
  "editorial_practice_assessment_evidence",
  {
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => editorialPracticeAssessments.id, {
        onDelete: "cascade",
      }),
    evidenceItemId: uuid("evidence_item_id")
      .notNull()
      .references(() => evidenceItems.id),
    role: assessmentEvidenceRoleEnum("role").notNull(),
    rationale: text("rationale").notNull(),
  },
  (table) => [
    uniqueIndex("editorial_practice_assessment_evidence_pk").on(
      table.assessmentId,
      table.evidenceItemId,
    ),
    index("editorial_practice_assessment_evidence_evidence_idx").on(
      table.evidenceItemId,
    ),
  ],
);

export const entityRelationshipEvidence = pgTable(
  "entity_relationship_evidence",
  {
    relationshipId: uuid("relationship_id")
      .notNull()
      .references(() => entityRelationships.id, { onDelete: "cascade" }),
    evidenceItemId: uuid("evidence_item_id")
      .notNull()
      .references(() => evidenceItems.id),
    role: assessmentEvidenceRoleEnum("role").notNull(),
    rationale: text("rationale").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("entity_relationship_evidence_pk").on(
      table.relationshipId,
      table.evidenceItemId,
    ),
    index("entity_relationship_evidence_evidence_idx").on(table.evidenceItemId),
  ],
);

export const entityRelationshipRevisions = pgTable(
  "entity_relationship_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    relationshipId: uuid("relationship_id")
      .notNull()
      .references(() => entityRelationships.id, { onDelete: "cascade" }),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id),
    action: varchar("action", { length: 40 }).notNull(),
    rationale: text("rationale").notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    methodologyVersionId: uuid("methodology_version_id").references(
      () => methodologyVersions.id,
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("entity_relationship_revisions_relationship_idx").on(
      table.relationshipId,
    ),
  ],
);

export const framingAssessments = pgTable(
  "framing_assessments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contentItemId: uuid("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    storyClusterId: uuid("story_cluster_id")
      .notNull()
      .references(() => storyClusters.id, { onDelete: "cascade" }),
    observations: jsonb("observations")
      .$type<Record<string, unknown>>()
      .notNull(),
    comparisonContext: text("comparison_context").notNull(),
    methodologyVersionId: uuid("methodology_version_id")
      .notNull()
      .references(() => methodologyVersions.id),
    confidence: integer("confidence"),
    limitations: text("limitations").notNull(),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
    supersedesAssessmentId: uuid("supersedes_assessment_id").references(
      (): AnyPgColumn => framingAssessments.id,
    ),
    assessedAt: timestamp("assessed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("framing_assessments_story_idx").on(table.storyClusterId),
    index("framing_assessments_content_idx").on(table.contentItemId),
    index("framing_assessments_method_idx").on(table.methodologyVersionId),
    check(
      "framing_assessment_confidence_check",
      sql`${table.confidence} IS NULL OR (${table.confidence} BETWEEN 0 AND 100)`,
    ),
  ],
);

export const framingAssessmentEvidence = pgTable(
  "framing_assessment_evidence",
  {
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => framingAssessments.id, { onDelete: "cascade" }),
    evidenceItemId: uuid("evidence_item_id")
      .notNull()
      .references(() => evidenceItems.id),
    role: assessmentEvidenceRoleEnum("role").notNull(),
    rationale: text("rationale").notNull(),
  },
  (table) => [
    uniqueIndex("framing_assessment_evidence_pk").on(
      table.assessmentId,
      table.evidenceItemId,
    ),
    index("framing_assessment_evidence_evidence_idx").on(table.evidenceItemId),
  ],
);

/**
 * Append-only human review of a framing assessment. The original assessment
 * and its evidence are never updated or deleted; a correction is stored here
 * as corrected observations with its own rationale and evidence references.
 */
export const framingAssessmentReviews = pgTable(
  "framing_assessment_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => framingAssessments.id, { onDelete: "cascade" }),
    decision: framingReviewDecisionEnum("decision").notNull(),
    rationale: text("rationale").notNull(),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id),
    reviewerLabel: varchar("reviewer_label", { length: 200 }).notNull(),
    evidenceReferences: jsonb("evidence_references")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    correctedObservations: jsonb("corrected_observations").$type<Record<
      string,
      unknown
    > | null>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("framing_assessment_reviews_assessment_idx").on(table.assessmentId),
    index("framing_assessment_reviews_created_idx").on(table.createdAt),
    check(
      "framing_review_corrected_observations_check",
      sql`${table.decision} <> 'correct' OR ${table.correctedObservations} IS NOT NULL`,
    ),
  ],
);

export const coverageGapAssessments = pgTable(
  "coverage_gap_assessments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storyClusterId: uuid("story_cluster_id")
      .notNull()
      .references(() => storyClusters.id, { onDelete: "cascade" }),
    gapType: coverageGapTypeEnum("gap_type").notNull(),
    sourceSets: jsonb("source_sets").$type<Record<string, unknown>>().notNull(),
    baseline: jsonb("baseline").$type<Record<string, unknown>>().notNull(),
    thresholdPolicy: jsonb("threshold_policy")
      .$type<Record<string, unknown>>()
      .notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    windowEnd: timestamp("window_end", { withTimezone: true }).notNull(),
    methodologyVersionId: uuid("methodology_version_id")
      .notNull()
      .references(() => methodologyVersions.id),
    sampleSize: integer("sample_size").notNull(),
    uniqueSourceCount: integer("unique_source_count").notNull(),
    confidence: integer("confidence"),
    rationale: text("rationale").notNull(),
    limitations: text("limitations").notNull(),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
    supersedesAssessmentId: uuid("supersedes_assessment_id").references(
      (): AnyPgColumn => coverageGapAssessments.id,
    ),
    assessedAt: timestamp("assessed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("coverage_gap_assessments_story_idx").on(table.storyClusterId),
    index("coverage_gap_assessments_method_idx").on(table.methodologyVersionId),
    check(
      "coverage_gap_assessment_window_check",
      sql`${table.windowEnd} > ${table.windowStart}`,
    ),
    check(
      "coverage_gap_assessment_sample_check",
      sql`${table.sampleSize} >= 0 AND ${table.uniqueSourceCount} >= 0 AND ${table.uniqueSourceCount} <= ${table.sampleSize}`,
    ),
    check(
      "coverage_gap_assessment_confidence_check",
      sql`${table.confidence} IS NULL OR (${table.confidence} BETWEEN 0 AND 100)`,
    ),
  ],
);

export const claimAssessments = pgTable(
  "claim_assessments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    outcome: claimAssessmentOutcomeEnum("outcome").notNull(),
    rationale: text("rationale").notNull(),
    methodologyVersionId: uuid("methodology_version_id")
      .notNull()
      .references(() => methodologyVersions.id),
    confidence: integer("confidence"),
    reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
    supersedesAssessmentId: uuid("supersedes_assessment_id").references(
      (): AnyPgColumn => claimAssessments.id,
    ),
    assessedAt: timestamp("assessed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("claim_assessments_claim_idx").on(table.claimId),
    index("claim_assessments_method_idx").on(table.methodologyVersionId),
    check(
      "claim_assessment_confidence_check",
      sql`${table.confidence} IS NULL OR (${table.confidence} BETWEEN 0 AND 100)`,
    ),
  ],
);

export const claimAssessmentEvidence = pgTable(
  "claim_assessment_evidence",
  {
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => claimAssessments.id, { onDelete: "cascade" }),
    evidenceItemId: uuid("evidence_item_id")
      .notNull()
      .references(() => evidenceItems.id),
    relation: evidenceRelationEnum("relation").notNull(),
    rationale: text("rationale").notNull(),
    confidence: integer("confidence"),
  },
  (table) => [
    uniqueIndex("claim_assessment_evidence_pk").on(
      table.assessmentId,
      table.evidenceItemId,
    ),
    index("claim_assessment_evidence_evidence_idx").on(table.evidenceItemId),
    check(
      "claim_assessment_evidence_confidence_check",
      sql`${table.confidence} IS NULL OR (${table.confidence} BETWEEN 0 AND 100)`,
    ),
  ],
);

export const sourceCollectionPolicyReviews = pgTable(
  "source_collection_policy_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceEndpointId: uuid("source_endpoint_id")
      .notNull()
      .references(() => sourceEndpoints.id, { onDelete: "cascade" }),
    termsUrl: text("terms_url").notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull(),
    reviewedByLabel: varchar("reviewed_by_label", { length: 200 }).notNull(),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    collectionMethod: collectionPolicyMethodEnum("collection_method").notNull(),
    approvalStatus: collectionPolicyApprovalEnum("approval_status").notNull(),
    restrictions: jsonb("restrictions").$type<string[]>().notNull().default([]),
    unresolvedQuestions: text("unresolved_questions"),
    evidenceNotes: text("evidence_notes"),
    methodVersion: varchar("method_version", { length: 80 })
      .notNull()
      .default("manual-policy-review-v1"),
    authorizationStatus: collectionAuthorizationStatusEnum(
      "authorization_status",
    )
      .notNull()
      .default("not_reviewed"),
    approvedScope: text("approved_scope"),
    approvedMetadataFields: jsonb("approved_metadata_fields")
      .$type<string[]>()
      .notNull()
      .default([]),
    retentionRestriction: text("retention_restriction"),
    attributionRequirement: text("attribution_requirement"),
    excerptRestriction: text("excerpt_restriction"),
    commercialUseRestriction: text("commercial_use_restriction"),
    reviewDueAt: timestamp("review_due_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    supportingEvidence: jsonb("supporting_evidence")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    contactHistory: jsonb("contact_history")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("source_policy_reviews_endpoint_idx").on(table.sourceEndpointId),
    index("source_policy_reviews_approval_idx").on(table.approvalStatus),
    index("source_policy_reviews_authorization_idx").on(
      table.authorizationStatus,
    ),
  ],
);

export const sourceActivationHistory = pgTable(
  "source_activation_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceEndpointId: uuid("source_endpoint_id")
      .notNull()
      .references(() => sourceEndpoints.id, { onDelete: "cascade" }),
    previousState: sourceActivationStateEnum("previous_state").notNull(),
    nextState: sourceActivationStateEnum("next_state").notNull(),
    reason: text("reason").notNull(),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewerLabel: varchar("reviewer_label", { length: 200 }).notNull(),
    policyReviewId: uuid("policy_review_id").references(
      () => sourceCollectionPolicyReviews.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("source_activation_history_endpoint_idx").on(table.sourceEndpointId),
    index("source_activation_history_created_idx").on(table.createdAt),
  ],
);

export const ingestionDuplicateDecisions = pgTable(
  "ingestion_duplicate_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => sourceEndpoints.id, { onDelete: "cascade" }),
    ingestionRunId: uuid("ingestion_run_id").references(
      () => ingestionRuns.id,
      { onDelete: "set null" },
    ),
    contentItemId: uuid("content_item_id").references(() => contentItems.id, {
      onDelete: "set null",
    }),
    incomingCanonicalUrl: text("incoming_canonical_url").notNull(),
    incomingTitle: text("incoming_title").notNull(),
    decision: duplicateDecisionEnum("decision").notNull(),
    similarity: integer("similarity"),
    methodVersion: varchar("method_version", { length: 80 }).notNull(),
    rationale: text("rationale"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("ingestion_duplicate_endpoint_idx").on(table.endpointId),
    index("ingestion_duplicate_run_idx").on(table.ingestionRunId),
    index("ingestion_duplicate_item_idx").on(table.contentItemId),
    index("ingestion_duplicate_decision_idx").on(table.decision),
    check(
      "ingestion_duplicate_similarity_check",
      sql`${table.similarity} IS NULL OR (${table.similarity} BETWEEN 0 AND 100)`,
    ),
  ],
);

export const storyMatchCandidates = pgTable(
  "story_match_candidates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contentItemId: uuid("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    candidateStoryId: uuid("candidate_story_id")
      .notNull()
      .references(() => storyClusters.id, { onDelete: "cascade" }),
    score: integer("score").notNull(),
    signals: jsonb("signals")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    decision: storyMatchDecisionEnum("decision").notNull(),
    methodVersion: varchar("method_version", { length: 80 }).notNull(),
    rationale: text("rationale"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("story_match_candidates_unique_idx").on(
      table.contentItemId,
      table.candidateStoryId,
      table.methodVersion,
    ),
    index("story_match_candidates_story_idx").on(table.candidateStoryId),
    index("story_match_candidates_decision_idx").on(table.decision),
    check(
      "story_match_candidates_score_check",
      sql`${table.score} BETWEEN 0 AND 100`,
    ),
  ],
);

export const storyClusterRevisions = pgTable(
  "story_cluster_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storyClusterId: uuid("story_cluster_id")
      .notNull()
      .references(() => storyClusters.id, { onDelete: "cascade" }),
    action: varchar("action", { length: 60 }).notNull(),
    previousValues: jsonb("previous_values")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    nextValues: jsonb("next_values")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorLabel: varchar("actor_label", { length: 200 }).notNull(),
    rationale: text("rationale"),
    methodVersion: varchar("method_version", { length: 80 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("story_cluster_revisions_story_idx").on(table.storyClusterId),
    index("story_cluster_revisions_created_idx").on(table.createdAt),
  ],
);

export const publisherCorrespondence = pgTable(
  "publisher_correspondence",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceEndpointId: uuid("source_endpoint_id")
      .notNull()
      .references(() => sourceEndpoints.id, { onDelete: "cascade" }),
    direction: correspondenceDirectionEnum("direction").notNull(),
    kind: correspondenceKindEnum("kind").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    contactLabel: varchar("contact_label", { length: 300 }),
    subject: varchar("subject", { length: 500 }).notNull(),
    reference: varchar("reference", { length: 500 }),
    summary: text("summary").notNull(),
    evidenceUrl: text("evidence_url"),
    recordedByLabel: varchar("recorded_by_label", { length: 200 }).notNull(),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("publisher_correspondence_endpoint_idx").on(table.sourceEndpointId),
    index("publisher_correspondence_kind_idx").on(table.kind),
    index("publisher_correspondence_occurred_idx").on(table.occurredAt),
  ],
);

export const ingestionProviders = pgTable("ingestion_providers", {
  providerKey: varchar("provider_key", { length: 80 }).primaryKey(),
  displayName: varchar("display_name", { length: 200 }).notNull(),
  enabled: boolean("enabled").notNull().default(false),
  eligibility: varchar("eligibility", { length: 40 })
    .notNull()
    .default("development_only"),
  pollIntervalSeconds: integer("poll_interval_seconds").notNull().default(3600),
  docsUrl: text("docs_url").notNull(),
  lastConfiguredAt: timestamp("last_configured_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const providerCollectionRuns = pgTable(
  "provider_collection_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    providerKey: varchar("provider_key", { length: 80 }).notNull(),
    ingestionRunId: uuid("ingestion_run_id").references(
      () => ingestionRuns.id,
      {
        onDelete: "set null",
      },
    ),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    status: varchar("status", { length: 40 }).notNull().default("running"),
    httpStatus: integer("http_status"),
    articlesDiscovered: integer("articles_discovered").notNull().default(0),
    articlesAccepted: integer("articles_accepted").notNull().default(0),
    articlesRejected: integer("articles_rejected").notNull().default(0),
    duplicatesFound: integer("duplicates_found").notNull().default(0),
    relevanceCounts: jsonb("relevance_counts")
      .$type<Record<string, number>>()
      .notNull()
      .default({}),
    quota: jsonb("quota")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    errorCode: varchar("error_code", { length: 100 }),
    errorMessage: text("error_message"),
  },
  (table) => [
    index("provider_collection_runs_provider_idx").on(
      table.providerKey,
      table.startedAt,
    ),
    index("provider_collection_runs_status_idx").on(table.status),
  ],
);

export const providerQuotaSnapshots = pgTable(
  "provider_quota_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    providerKey: varchar("provider_key", { length: 80 }).notNull(),
    collectionRunId: uuid("collection_run_id").references(
      () => providerCollectionRuns.id,
      { onDelete: "set null" },
    ),
    capturedAt: timestamp("captured_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    dailyUsed: integer("daily_used"),
    monthlyUsed: integer("monthly_used"),
    creditsUsed: integer("credits_used"),
    remaining: integer("remaining"),
    quotaLimit: integer("quota_limit"),
    resetAt: timestamp("reset_at", { withTimezone: true }),
    rateLimited: boolean("rate_limited").notNull().default(false),
    rawHeaders: jsonb("raw_headers")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
  },
  (table) => [
    index("provider_quota_snapshots_provider_idx").on(
      table.providerKey,
      table.capturedAt,
    ),
  ],
);

export const providerCollectionState = pgTable("provider_collection_state", {
  providerKey: varchar("provider_key", { length: 80 }).primaryKey(),
  pageCursor: varchar("page_cursor", { length: 2000 }),
  lastWindowStart: timestamp("last_window_start", { withTimezone: true }),
  lastWindowEnd: timestamp("last_window_end", { withTimezone: true }),
  lastSuccessfulAt: timestamp("last_successful_at", { withTimezone: true }),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  circuitState: varchar("circuit_state", { length: 20 })
    .notNull()
    .default("closed"),
  circuitOpenedAt: timestamp("circuit_opened_at", { withTimezone: true }),
  cooldownUntil: timestamp("cooldown_until", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const providerArticleProvenance = pgTable(
  "provider_article_provenance",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    providerKey: varchar("provider_key", { length: 80 }).notNull(),
    providerArticleId: varchar("provider_article_id", {
      length: 1000,
    }).notNull(),
    collectionRunId: uuid("collection_run_id").references(
      () => providerCollectionRuns.id,
      { onDelete: "set null" },
    ),
    contentItemId: uuid("content_item_id").references(() => contentItems.id, {
      onDelete: "set null",
    }),
    articleUrl: text("article_url").notNull(),
    publisherName: varchar("publisher_name", { length: 300 }).notNull(),
    publisherDomain: varchar("publisher_domain", { length: 300 }),
    disposition: varchar("disposition", { length: 40 }).notNull(),
    relevanceClassification: varchar("relevance_classification", {
      length: 40,
    }),
    rawPayload: jsonb("raw_payload")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    fetchedAt: timestamp("fetched_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("provider_article_provenance_unique_idx").on(
      table.providerKey,
      table.providerArticleId,
    ),
    index("provider_article_provenance_url_idx").on(table.articleUrl),
    index("provider_article_provenance_item_idx").on(table.contentItemId),
  ],
);

export const articleRelevanceReviews = pgTable(
  "article_relevance_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contentItemId: uuid("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    previousClassification: varchar("previous_classification", { length: 40 }),
    nextClassification: varchar("next_classification", {
      length: 40,
    }).notNull(),
    rationale: text("rationale").notNull(),
    evidenceReferences: jsonb("evidence_references")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    methodologyVersion: varchar("methodology_version", {
      length: 80,
    }).notNull(),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewerLabel: varchar("reviewer_label", { length: 200 }).notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("article_relevance_reviews_item_idx").on(table.contentItemId),
    index("article_relevance_reviews_time_idx").on(table.reviewedAt),
  ],
);

export const sourceMetadataVerifications = pgTable(
  "source_metadata_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entityId: uuid("entity_id")
      .notNull()
      .references(() => entities.id, { onDelete: "cascade" }),
    sourceEndpointId: uuid("source_endpoint_id").references(
      () => sourceEndpoints.id,
      { onDelete: "cascade" },
    ),
    field: varchar("field", { length: 80 }).notNull(),
    previousValue: jsonb("previous_value").$type<unknown>(),
    nextValue: jsonb("next_value").$type<unknown>(),
    decision: varchar("decision", { length: 40 }).notNull(),
    valueStatus: varchar("value_status", { length: 40 }).notNull(),
    provenance: varchar("provenance", { length: 40 }).notNull(),
    rationale: text("rationale").notNull(),
    evidenceReferences: jsonb("evidence_references")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewerLabel: varchar("reviewer_label", { length: 200 }).notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("source_metadata_verifications_entity_idx").on(table.entityId),
    index("source_metadata_verifications_field_idx").on(table.field),
    index("source_metadata_verifications_time_idx").on(table.verifiedAt),
  ],
);

export const entityRelationshipReviews = pgTable(
  "entity_relationship_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    relationshipId: uuid("relationship_id")
      .notNull()
      .references(() => entityRelationships.id, { onDelete: "cascade" }),
    previousStatus: relationshipStatusEnum("previous_status").notNull(),
    nextStatus: relationshipStatusEnum("next_status").notNull(),
    decision: varchar("decision", { length: 40 }).notNull(),
    rationale: text("rationale").notNull(),
    evidenceReferences: jsonb("evidence_references")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewerLabel: varchar("reviewer_label", { length: 200 }).notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("entity_relationship_reviews_relationship_idx").on(
      table.relationshipId,
    ),
    index("entity_relationship_reviews_time_idx").on(table.reviewedAt),
  ],
);

export const agentDefinitions = pgTable(
  "agent_definitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentKey: varchar("agent_key", { length: 80 }).notNull(),
    name: varchar("name", { length: 200 }).notNull(),
    description: text("description").notNull(),
    role: varchar("role", { length: 80 }).notNull(),
    version: varchar("version", { length: 40 }).notNull().default("1.0.0"),
    active: boolean("active").notNull().default(false),
    autonomyLevel: agentAutonomyLevelEnum("autonomy_level")
      .notNull()
      .default("propose"),
    allowedCapabilities: jsonb("allowed_capabilities")
      .$type<string[]>()
      .notNull()
      .default([]),
    allowedTools: jsonb("allowed_tools")
      .$type<string[]>()
      .notNull()
      .default([]),
    permissionScope: jsonb("permission_scope")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    modelConfig: jsonb("model_config")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("agent_definitions_key_version_idx").on(
      table.agentKey,
      table.version,
    ),
    index("agent_definitions_active_idx").on(table.active),
  ],
);

export const agentTasks = pgTable(
  "agent_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskType: varchar("task_type", { length: 120 }).notNull(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentDefinitions.id),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    output: jsonb("output").$type<Record<string, unknown>>(),
    status: agentTaskStatusEnum("status").notNull().default("pending"),
    priority: integer("priority").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    queuedAt: timestamp("queued_at", { withTimezone: true }),
    availableAt: timestamp("available_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    retryCount: integer("retry_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    executionTimeoutSeconds: integer("execution_timeout_seconds")
      .notNull()
      .default(60),
    idempotencyKey: varchar("idempotency_key", { length: 200 }),
    correlationId: varchar("correlation_id", { length: 200 }).notNull(),
    cancellationRequestedAt: timestamp("cancellation_requested_at", {
      withTimezone: true,
    }),
    errorCategory: varchar("error_category", { length: 80 }),
    errorMessage: text("error_message"),
    executionMetadata: jsonb("execution_metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    leaseTokenHash: varchar("lease_token_hash", { length: 64 }),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("agent_tasks_idempotency_key_idx").on(table.idempotencyKey),
    index("agent_tasks_status_idx").on(table.status, table.createdAt),
    index("agent_tasks_agent_idx").on(table.agentId),
    index("agent_tasks_lease_idx").on(table.leaseExpiresAt),
  ],
);

export const agentTaskAttempts = pgTable(
  "agent_task_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => agentTasks.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentDefinitions.id),
    attemptNumber: integer("attempt_number").notNull(),
    modelProvider: varchar("model_provider", { length: 80 }).notNull(),
    modelIdentifier: varchar("model_identifier", { length: 200 }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    resultStatus: varchar("result_status", { length: 40 }).notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    totalTokens: integer("total_tokens"),
    cachedTokens: integer("cached_tokens"),
    requestMetadata: jsonb("request_metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    responseMetadata: jsonb("response_metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    errorCategory: varchar("error_category", { length: 80 }),
    retryDecision: varchar("retry_decision", { length: 40 }),
    durationMs: integer("duration_ms"),
  },
  (table) => [
    uniqueIndex("agent_task_attempts_task_number_idx").on(
      table.taskId,
      table.attemptNumber,
    ),
    index("agent_task_attempts_agent_idx").on(table.agentId),
  ],
);

export const agentUsageRecords = pgTable(
  "agent_usage_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: varchar("provider", { length: 80 }).notNull(),
    modelIdentifier: varchar("model_identifier", { length: 200 }).notNull(),
    taskId: uuid("task_id").references(() => agentTasks.id, {
      onDelete: "set null",
    }),
    attemptId: uuid("attempt_id").references(() => agentTaskAttempts.id, {
      onDelete: "set null",
    }),
    agentId: uuid("agent_id").references(() => agentDefinitions.id, {
      onDelete: "set null",
    }),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    totalTokens: integer("total_tokens"),
    cachedTokens: integer("cached_tokens"),
    requestCount: integer("request_count").notNull().default(1),
    durationMs: integer("duration_ms"),
    estimatedCostMicros: integer("estimated_cost_micros").notNull().default(0),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("agent_usage_provider_time_idx").on(table.provider, table.recordedAt),
    index("agent_usage_agent_time_idx").on(table.agentId, table.recordedAt),
  ],
);

export const agentCallReservations = pgTable(
  "agent_call_reservations",
  {
    slot: integer("slot").primaryKey(),
    holder: varchar("holder", { length: 200 }).notNull(),
    taskId: uuid("task_id").references(() => agentTasks.id, {
      onDelete: "cascade",
    }),
    acquiredAt: timestamp("acquired_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("agent_call_reservations_expiry_idx").on(table.expiresAt),
    index("agent_call_reservations_holder_idx").on(table.holder),
  ],
);

export const researchFindingTypeEnum = pgEnum("research_finding_type", [
  "ownership",
  "affiliation",
  "funding",
  "syndication",
  "conflict_disclosure",
  "identity",
  "other",
]);

export const researchFindingStatusEnum = pgEnum("research_finding_status", [
  "proposed",
  "needs_more_evidence",
  "escalated",
  "verified",
  "rejected",
]);

// Research findings are proposals, never confirmed relationships. Evidence
// items link back through their provenance JSON (`researchFindingId`), and a
// finding is superseded by appending a revision rather than editing history.
export const researchFindings = pgTable(
  "research_findings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subjectEntityId: uuid("subject_entity_id")
      .notNull()
      .references(() => entities.id),
    findingType: researchFindingTypeEnum("finding_type").notNull(),
    proposedRelationshipType: varchar("proposed_relationship_type", {
      length: 100,
    }),
    proposedRelatedEntityId: uuid("proposed_related_entity_id").references(
      () => entities.id,
    ),
    summary: text("summary").notNull(),
    methodologyVersion: varchar("methodology_version", {
      length: 80,
    }).notNull(),
    researcherLabel: varchar("researcher_label", { length: 200 }).notNull(),
    researcherUserId: uuid("researcher_user_id").references(() => users.id),
    status: researchFindingStatusEnum("status").notNull().default("proposed"),
    statusReason: text("status_reason"),
    supersedesId: uuid("supersedes_id").references(
      (): AnyPgColumn => researchFindings.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("research_findings_subject_idx").on(table.subjectEntityId),
    index("research_findings_status_idx").on(table.status),
    index("research_findings_type_idx").on(table.findingType),
    index("research_findings_related_idx").on(table.proposedRelatedEntityId),
    uniqueIndex("research_findings_supersedes_unique_idx")
      .on(table.supersedesId)
      .where(sql`${table.supersedesId} is not null`),
  ],
);

export const researchFindingDependencies = pgTable(
  "research_finding_dependencies",
  {
    findingId: uuid("finding_id")
      .notNull()
      .references(() => researchFindings.id, { onDelete: "cascade" }),
    dependsOnFindingId: uuid("depends_on_finding_id")
      .notNull()
      .references(() => researchFindings.id, { onDelete: "cascade" }),
    reason: varchar("reason", { length: 40 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("research_finding_dependencies_pk").on(
      table.findingId,
      table.dependsOnFindingId,
      table.reason,
    ),
    index("research_finding_dependencies_finding_idx").on(table.findingId),
    index("research_finding_dependencies_depends_idx").on(
      table.dependsOnFindingId,
    ),
  ],
);

// Reader personal library. These tables store a reader's own selections only;
// they never change publisher records or analytical evidence.

export const savedContentItems = pgTable(
  "saved_content_items",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    contentItemId: uuid("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    savedAt: timestamp("saved_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "saved_content_items_pk",
      columns: [table.userId, table.contentItemId],
    }),
    index("saved_content_items_user_saved_idx").on(table.userId, table.savedAt),
    index("saved_content_items_content_idx").on(table.contentItemId),
  ],
);

export const savedStories = pgTable(
  "saved_stories",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    storyClusterId: uuid("story_cluster_id")
      .notNull()
      .references(() => storyClusters.id, { onDelete: "cascade" }),
    savedAt: timestamp("saved_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "saved_stories_pk",
      columns: [table.userId, table.storyClusterId],
    }),
    index("saved_stories_user_saved_idx").on(table.userId, table.savedAt),
    index("saved_stories_story_idx").on(table.storyClusterId),
  ],
);

/**
 * Follows a publisher-supplied category label as stored on `content_items`.
 * Categories are free text, not a controlled taxonomy, so the value is kept
 * trimmed but otherwise as the reader supplied it and compared case-insensitively.
 */
export const followedCategories = pgTable(
  "followed_categories",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    category: varchar("category", { length: 200 }).notNull(),
    followedAt: timestamp("followed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "followed_categories_pk",
      columns: [table.userId, table.category],
    }),
    index("followed_categories_user_followed_idx").on(
      table.userId,
      table.followedAt,
    ),
    uniqueIndex("followed_categories_user_lower_category_idx").on(
      table.userId,
      sql`lower(${table.category})`,
    ),
  ],
);

/**
 * Follows a publisher attribution name. The name is whatever the stored sample
 * attributes an article to (provider provenance first, then the collection
 * endpoint owner); it is not a verified legal identity or ownership record.
 * Compare case-insensitively.
 */
export const followedPublishers = pgTable(
  "followed_publishers",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    publisherName: varchar("publisher_name", { length: 300 }).notNull(),
    followedAt: timestamp("followed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "followed_publishers_pk",
      columns: [table.userId, table.publisherName],
    }),
    index("followed_publishers_user_followed_idx").on(
      table.userId,
      table.followedAt,
    ),
    uniqueIndex("followed_publishers_user_lower_name_idx").on(
      table.userId,
      sql`lower(${table.publisherName})`,
    ),
  ],
);
