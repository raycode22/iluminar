CREATE TYPE "public"."collection_policy_approval" AS ENUM('approved', 'rejected', 'pending');--> statement-breakpoint
CREATE TYPE "public"."collection_policy_method" AS ENUM('rss_metadata_only', 'prohibited', 'unclear');--> statement-breakpoint
CREATE TYPE "public"."duplicate_decision" AS ENUM('exact_duplicate', 'same_canonical_article', 'updated_article', 'near_duplicate', 'separate_reporting');--> statement-breakpoint
CREATE TYPE "public"."source_activation_state" AS ENUM('active', 'inactive', 'suspended');--> statement-breakpoint
CREATE TYPE "public"."story_inclusion_review_status" AS ENUM('automatic', 'needs_review', 'reviewed', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."story_match_decision" AS ENUM('auto_assigned', 'needs_review', 'rejected');--> statement-breakpoint
CREATE TABLE "ingestion_duplicate_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"ingestion_run_id" uuid,
	"content_item_id" uuid,
	"incoming_canonical_url" text NOT NULL,
	"incoming_title" text NOT NULL,
	"decision" "duplicate_decision" NOT NULL,
	"similarity" integer,
	"method_version" varchar(80) NOT NULL,
	"rationale" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingestion_duplicate_similarity_check" CHECK ("ingestion_duplicate_decisions"."similarity" IS NULL OR ("ingestion_duplicate_decisions"."similarity" BETWEEN 0 AND 100))
);
--> statement-breakpoint
CREATE TABLE "source_activation_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_endpoint_id" uuid NOT NULL,
	"previous_state" "source_activation_state" NOT NULL,
	"next_state" "source_activation_state" NOT NULL,
	"reason" text NOT NULL,
	"reviewer_user_id" uuid,
	"reviewer_label" varchar(200) NOT NULL,
	"policy_review_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source_collection_policy_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_endpoint_id" uuid NOT NULL,
	"terms_url" text NOT NULL,
	"reviewed_at" timestamp with time zone NOT NULL,
	"reviewed_by_label" varchar(200) NOT NULL,
	"reviewer_user_id" uuid,
	"collection_method" "collection_policy_method" NOT NULL,
	"approval_status" "collection_policy_approval" NOT NULL,
	"restrictions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"unresolved_questions" text,
	"evidence_notes" text,
	"method_version" varchar(80) DEFAULT 'manual-policy-review-v1' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "story_cluster_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"story_cluster_id" uuid NOT NULL,
	"action" varchar(60) NOT NULL,
	"previous_values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"next_values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"actor_user_id" uuid,
	"actor_label" varchar(200) NOT NULL,
	"rationale" text,
	"method_version" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "story_match_candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_item_id" uuid NOT NULL,
	"candidate_story_id" uuid NOT NULL,
	"score" integer NOT NULL,
	"signals" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"decision" "story_match_decision" NOT NULL,
	"method_version" varchar(80) NOT NULL,
	"rationale" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_match_candidates_score_check" CHECK ("story_match_candidates"."score" BETWEEN 0 AND 100)
);
--> statement-breakpoint
ALTER TABLE "content_item_revisions" ADD COLUMN "canonical_url" text;--> statement-breakpoint
ALTER TABLE "content_item_revisions" ADD COLUMN "fingerprint" varchar(128);--> statement-breakpoint
ALTER TABLE "content_item_revisions" ADD COLUMN "author" varchar(300);--> statement-breakpoint
ALTER TABLE "content_item_revisions" ADD COLUMN "language" varchar(40);--> statement-breakpoint
ALTER TABLE "content_item_revisions" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "content_item_revisions" ADD COLUMN "change_type" varchar(60) DEFAULT 'metadata_update' NOT NULL;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "ingestion_run_id" uuid;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "external_guid" varchar(1000);--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "category" varchar(200);--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "acquisition_method" varchar(100) DEFAULT 'rss_atom' NOT NULL;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "provenance" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "last_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ingestion_runs" ADD COLUMN "items_rejected" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "story_cluster_corrections" ADD COLUMN "target_story_cluster_id" uuid;--> statement-breakpoint
ALTER TABLE "story_cluster_corrections" ADD COLUMN "applied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "story_cluster_corrections" ADD COLUMN "applied_by_label" varchar(200);--> statement-breakpoint
ALTER TABLE "story_cluster_items" ADD COLUMN "review_status" "story_inclusion_review_status" DEFAULT 'automatic' NOT NULL;--> statement-breakpoint
ALTER TABLE "story_cluster_items" ADD COLUMN "assigned_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "story_clusters" ADD COLUMN "method_version" varchar(80) DEFAULT 'manual-v1' NOT NULL;--> statement-breakpoint
ALTER TABLE "story_clusters" ADD COLUMN "origin" varchar(40) DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "story_clusters" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "story_clusters" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "ingestion_duplicate_decisions" ADD CONSTRAINT "ingestion_duplicate_decisions_endpoint_id_source_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."source_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingestion_duplicate_decisions" ADD CONSTRAINT "ingestion_duplicate_decisions_ingestion_run_id_ingestion_runs_id_fk" FOREIGN KEY ("ingestion_run_id") REFERENCES "public"."ingestion_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingestion_duplicate_decisions" ADD CONSTRAINT "ingestion_duplicate_decisions_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_activation_history" ADD CONSTRAINT "source_activation_history_source_endpoint_id_source_endpoints_id_fk" FOREIGN KEY ("source_endpoint_id") REFERENCES "public"."source_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_activation_history" ADD CONSTRAINT "source_activation_history_reviewer_user_id_users_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_activation_history" ADD CONSTRAINT "source_activation_history_policy_review_id_source_collection_policy_reviews_id_fk" FOREIGN KEY ("policy_review_id") REFERENCES "public"."source_collection_policy_reviews"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD CONSTRAINT "source_collection_policy_reviews_source_endpoint_id_source_endpoints_id_fk" FOREIGN KEY ("source_endpoint_id") REFERENCES "public"."source_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD CONSTRAINT "source_collection_policy_reviews_reviewer_user_id_users_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_cluster_revisions" ADD CONSTRAINT "story_cluster_revisions_story_cluster_id_story_clusters_id_fk" FOREIGN KEY ("story_cluster_id") REFERENCES "public"."story_clusters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_cluster_revisions" ADD CONSTRAINT "story_cluster_revisions_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_match_candidates" ADD CONSTRAINT "story_match_candidates_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_match_candidates" ADD CONSTRAINT "story_match_candidates_candidate_story_id_story_clusters_id_fk" FOREIGN KEY ("candidate_story_id") REFERENCES "public"."story_clusters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ingestion_duplicate_endpoint_idx" ON "ingestion_duplicate_decisions" USING btree ("endpoint_id");--> statement-breakpoint
CREATE INDEX "ingestion_duplicate_run_idx" ON "ingestion_duplicate_decisions" USING btree ("ingestion_run_id");--> statement-breakpoint
CREATE INDEX "ingestion_duplicate_item_idx" ON "ingestion_duplicate_decisions" USING btree ("content_item_id");--> statement-breakpoint
CREATE INDEX "ingestion_duplicate_decision_idx" ON "ingestion_duplicate_decisions" USING btree ("decision");--> statement-breakpoint
CREATE INDEX "source_activation_history_endpoint_idx" ON "source_activation_history" USING btree ("source_endpoint_id");--> statement-breakpoint
CREATE INDEX "source_activation_history_created_idx" ON "source_activation_history" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "source_policy_reviews_endpoint_idx" ON "source_collection_policy_reviews" USING btree ("source_endpoint_id");--> statement-breakpoint
CREATE INDEX "source_policy_reviews_approval_idx" ON "source_collection_policy_reviews" USING btree ("approval_status");--> statement-breakpoint
CREATE INDEX "story_cluster_revisions_story_idx" ON "story_cluster_revisions" USING btree ("story_cluster_id");--> statement-breakpoint
CREATE INDEX "story_cluster_revisions_created_idx" ON "story_cluster_revisions" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "story_match_candidates_unique_idx" ON "story_match_candidates" USING btree ("content_item_id","candidate_story_id","method_version");--> statement-breakpoint
CREATE INDEX "story_match_candidates_story_idx" ON "story_match_candidates" USING btree ("candidate_story_id");--> statement-breakpoint
CREATE INDEX "story_match_candidates_decision_idx" ON "story_match_candidates" USING btree ("decision");--> statement-breakpoint
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_ingestion_run_id_ingestion_runs_id_fk" FOREIGN KEY ("ingestion_run_id") REFERENCES "public"."ingestion_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_cluster_corrections" ADD CONSTRAINT "story_cluster_corrections_target_story_cluster_id_story_clusters_id_fk" FOREIGN KEY ("target_story_cluster_id") REFERENCES "public"."story_clusters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_item_revisions_observed_idx" ON "content_item_revisions" USING btree ("observed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "content_items_endpoint_guid_idx" ON "content_items" USING btree ("endpoint_id","external_guid");--> statement-breakpoint
CREATE INDEX "content_items_endpoint_idx" ON "content_items" USING btree ("endpoint_id");--> statement-breakpoint
CREATE INDEX "content_items_endpoint_published_idx" ON "content_items" USING btree ("endpoint_id","published_at");--> statement-breakpoint
CREATE UNIQUE INDEX "story_cluster_items_content_unique_idx" ON "story_cluster_items" USING btree ("content_item_id");