CREATE TYPE "public"."entity_type" AS ENUM('organization', 'publisher', 'newsroom', 'program', 'podcast', 'creator', 'channel', 'agency', 'company', 'political_actor', 'institution', 'other');--> statement-breakpoint
CREATE TYPE "public"."relationship_status" AS ENUM('verified', 'attributed', 'disputed', 'alleged', 'historical', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('draft', 'under_review', 'reviewed', 'disputed', 'corrected', 'superseded');--> statement-breakpoint
CREATE TABLE "content_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"canonical_url" text NOT NULL,
	"platform_id" varchar(300),
	"title" text NOT NULL,
	"author" varchar(300),
	"content_mode" varchar(80),
	"language" varchar(40),
	"published_at" timestamp with time zone,
	"updated_at" timestamp with time zone,
	"collected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"permitted_excerpt" text,
	"fingerprint" varchar(128) NOT NULL,
	"extraction_version" varchar(80) NOT NULL,
	"rights_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_type" "entity_type" NOT NULL,
	"canonical_name" varchar(300) NOT NULL,
	"aliases" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar(40) DEFAULT 'active' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entity_relationships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_entity_id" uuid NOT NULL,
	"related_entity_id" uuid NOT NULL,
	"relationship_type" varchar(100) NOT NULL,
	"status" "relationship_status" DEFAULT 'unknown' NOT NULL,
	"valid_from" timestamp with time zone,
	"valid_to" timestamp with time zone,
	"evidence_status" varchar(40) DEFAULT 'unresolved' NOT NULL,
	"evidence_references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "methodology_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(200) NOT NULL,
	"version" varchar(80) NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"change_rationale" text,
	"publication_state" varchar(40) DEFAULT 'draft' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source_endpoint_facets" (
	"endpoint_id" uuid NOT NULL,
	"facet_id" uuid NOT NULL,
	"valid_from" timestamp with time zone,
	"valid_to" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "source_endpoints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_entity_id" uuid NOT NULL,
	"platform" varchar(80) NOT NULL,
	"endpoint_type" varchar(80) NOT NULL,
	"url" text NOT NULL,
	"external_id" varchar(300),
	"terms_reviewed" boolean DEFAULT false NOT NULL,
	"status" varchar(40) DEFAULT 'active' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source_facets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"facet_type" varchar(80) NOT NULL,
	"facet_key" varchar(120) NOT NULL,
	"label" varchar(200) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "story_cluster_items" (
	"story_cluster_id" uuid NOT NULL,
	"content_item_id" uuid NOT NULL,
	"match_confidence" integer,
	"method_version" varchar(80) NOT NULL,
	"inclusion_status" varchar(40) NOT NULL,
	"rationale" text
);
--> statement-breakpoint
CREATE TABLE "story_clusters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(300) NOT NULL,
	"summary" text,
	"status" varchar(40) DEFAULT 'draft' NOT NULL,
	"topic_tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"location_tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_endpoint_id_source_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."source_endpoints"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_relationships" ADD CONSTRAINT "entity_relationships_subject_entity_id_entities_id_fk" FOREIGN KEY ("subject_entity_id") REFERENCES "public"."entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_relationships" ADD CONSTRAINT "entity_relationships_related_entity_id_entities_id_fk" FOREIGN KEY ("related_entity_id") REFERENCES "public"."entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_endpoint_facets" ADD CONSTRAINT "source_endpoint_facets_endpoint_id_source_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."source_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_endpoint_facets" ADD CONSTRAINT "source_endpoint_facets_facet_id_source_facets_id_fk" FOREIGN KEY ("facet_id") REFERENCES "public"."source_facets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD CONSTRAINT "source_endpoints_owner_entity_id_entities_id_fk" FOREIGN KEY ("owner_entity_id") REFERENCES "public"."entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_cluster_items" ADD CONSTRAINT "story_cluster_items_story_cluster_id_story_clusters_id_fk" FOREIGN KEY ("story_cluster_id") REFERENCES "public"."story_clusters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_cluster_items" ADD CONSTRAINT "story_cluster_items_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "content_items_canonical_url_idx" ON "content_items" USING btree ("canonical_url");--> statement-breakpoint
CREATE UNIQUE INDEX "content_items_fingerprint_idx" ON "content_items" USING btree ("fingerprint");--> statement-breakpoint
CREATE INDEX "content_items_published_idx" ON "content_items" USING btree ("published_at");--> statement-breakpoint
CREATE INDEX "entities_type_idx" ON "entities" USING btree ("entity_type");--> statement-breakpoint
CREATE UNIQUE INDEX "entities_canonical_name_idx" ON "entities" USING btree ("canonical_name");--> statement-breakpoint
CREATE INDEX "entity_relationships_subject_idx" ON "entity_relationships" USING btree ("subject_entity_id");--> statement-breakpoint
CREATE INDEX "entity_relationships_related_idx" ON "entity_relationships" USING btree ("related_entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "methodology_name_version_idx" ON "methodology_versions" USING btree ("name","version");--> statement-breakpoint
CREATE UNIQUE INDEX "source_endpoint_facets_pk" ON "source_endpoint_facets" USING btree ("endpoint_id","facet_id");--> statement-breakpoint
CREATE INDEX "source_endpoints_owner_idx" ON "source_endpoints" USING btree ("owner_entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "source_endpoints_url_idx" ON "source_endpoints" USING btree ("url");--> statement-breakpoint
CREATE UNIQUE INDEX "source_facets_type_key_idx" ON "source_facets" USING btree ("facet_type","facet_key");--> statement-breakpoint
CREATE UNIQUE INDEX "story_cluster_items_pk" ON "story_cluster_items" USING btree ("story_cluster_id","content_item_id");