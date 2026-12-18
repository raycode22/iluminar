CREATE TYPE "public"."analytical_dimension" AS ENUM('political_alignment', 'institutional_orientation', 'editorial_perspective', 'ownership_interests', 'issue_perspective', 'geographic_perspective', 'coverage_diversity', 'article_framing');--> statement-breakpoint
CREATE TYPE "public"."analytical_layer" AS ENUM('media_landscape', 'coverage_comparison', 'claim_analysis');--> statement-breakpoint
CREATE TYPE "public"."evidence_relation" AS ENUM('supports', 'contradicts', 'qualifies', 'inconclusive');--> statement-breakpoint
CREATE TYPE "public"."ingestion_run_status" AS ENUM('running', 'succeeded', 'partial', 'failed');--> statement-breakpoint
CREATE TABLE "analytical_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_entity_id" uuid,
	"content_item_id" uuid,
	"story_cluster_id" uuid,
	"layer" "analytical_layer" NOT NULL,
	"dimension" "analytical_dimension" NOT NULL,
	"scope" text NOT NULL,
	"period_start" timestamp with time zone,
	"period_end" timestamp with time zone,
	"method_version" varchar(80) NOT NULL,
	"payload" jsonb NOT NULL,
	"confidence" integer,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claim_evidence" (
	"claim_id" uuid NOT NULL,
	"evidence_item_id" uuid NOT NULL,
	"relation" "evidence_relation" NOT NULL,
	"rationale" text NOT NULL,
	"confidence" integer,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"normalized_claim" text NOT NULL,
	"source_content_item_id" uuid,
	"claim_span" text,
	"scope" text,
	"method_version" varchar(80) NOT NULL,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "content_item_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_item_id" uuid NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" text NOT NULL,
	"permitted_excerpt" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_url" text NOT NULL,
	"source_entity_id" uuid,
	"content_item_id" uuid,
	"evidence_type" varchar(80) NOT NULL,
	"publication_date" timestamp with time zone,
	"permitted_excerpt" text,
	"provenance" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"independence" varchar(80),
	"directness" varchar(80),
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ingestion_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"status" "ingestion_run_status" DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"http_status" integer,
	"items_seen" integer DEFAULT 0 NOT NULL,
	"items_created" integer DEFAULT 0 NOT NULL,
	"items_updated" integer DEFAULT 0 NOT NULL,
	"duplicates_found" integer DEFAULT 0 NOT NULL,
	"error_code" varchar(100),
	"error_message" text,
	"extraction_version" varchar(80) NOT NULL,
	"retry_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "story_cluster_corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"story_cluster_id" uuid,
	"content_item_id" uuid,
	"action" varchar(40) NOT NULL,
	"rationale" text NOT NULL,
	"evidence_references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"method_version" varchar(80) NOT NULL,
	"match_confidence" integer,
	"reviewer_state" "review_status" DEFAULT 'under_review' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "poll_interval_seconds" integer DEFAULT 3600 NOT NULL;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "last_polled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "next_poll_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "policy_reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "robots_directive" varchar(40);--> statement-breakpoint
ALTER TABLE "analytical_assessments" ADD CONSTRAINT "analytical_assessments_subject_entity_id_entities_id_fk" FOREIGN KEY ("subject_entity_id") REFERENCES "public"."entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analytical_assessments" ADD CONSTRAINT "analytical_assessments_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analytical_assessments" ADD CONSTRAINT "analytical_assessments_story_cluster_id_story_clusters_id_fk" FOREIGN KEY ("story_cluster_id") REFERENCES "public"."story_clusters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_evidence" ADD CONSTRAINT "claim_evidence_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_evidence" ADD CONSTRAINT "claim_evidence_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_source_content_item_id_content_items_id_fk" FOREIGN KEY ("source_content_item_id") REFERENCES "public"."content_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_item_revisions" ADD CONSTRAINT "content_item_revisions_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_source_entity_id_entities_id_fk" FOREIGN KEY ("source_entity_id") REFERENCES "public"."entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingestion_runs" ADD CONSTRAINT "ingestion_runs_endpoint_id_source_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."source_endpoints"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_cluster_corrections" ADD CONSTRAINT "story_cluster_corrections_story_cluster_id_story_clusters_id_fk" FOREIGN KEY ("story_cluster_id") REFERENCES "public"."story_clusters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_cluster_corrections" ADD CONSTRAINT "story_cluster_corrections_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analytical_assessments_subject_idx" ON "analytical_assessments" USING btree ("subject_entity_id");--> statement-breakpoint
CREATE INDEX "analytical_assessments_dimension_idx" ON "analytical_assessments" USING btree ("dimension");--> statement-breakpoint
CREATE UNIQUE INDEX "claim_evidence_pk" ON "claim_evidence" USING btree ("claim_id","evidence_item_id");--> statement-breakpoint
CREATE INDEX "content_item_revisions_item_idx" ON "content_item_revisions" USING btree ("content_item_id");--> statement-breakpoint
CREATE INDEX "evidence_items_source_idx" ON "evidence_items" USING btree ("source_entity_id");--> statement-breakpoint
CREATE INDEX "ingestion_runs_endpoint_idx" ON "ingestion_runs" USING btree ("endpoint_id");--> statement-breakpoint
CREATE INDEX "ingestion_runs_started_idx" ON "ingestion_runs" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "story_cluster_corrections_story_idx" ON "story_cluster_corrections" USING btree ("story_cluster_id");