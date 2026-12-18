import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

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

export const entities = pgTable(
  "entities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entityType: entityTypeEnum("entity_type").notNull(),
    canonicalName: varchar("canonical_name", { length: 300 }).notNull(),
    aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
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
    reviewStatus: reviewStatusEnum("review_status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("entity_relationships_subject_idx").on(table.subjectEntityId),
    index("entity_relationships_related_idx").on(table.relatedEntityId),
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
  },
  (table) => [
    uniqueIndex("content_items_canonical_url_idx").on(table.canonicalUrl),
    uniqueIndex("content_items_fingerprint_idx").on(table.fingerprint),
    index("content_items_published_idx").on(table.publishedAt),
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
  },
  (table) => [
    uniqueIndex("story_cluster_items_pk").on(
      table.storyClusterId,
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
