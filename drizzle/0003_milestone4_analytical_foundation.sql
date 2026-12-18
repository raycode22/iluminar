CREATE TYPE "public"."assessment_evidence_role" AS ENUM('supports', 'counterevidence', 'context');--> statement-breakpoint
CREATE TYPE "public"."claim_assessment_outcome" AS ENUM('supported', 'contradicted', 'mixed', 'unresolved', 'insufficient_evidence');--> statement-breakpoint
CREATE TYPE "public"."coverage_gap_type" AS ENUM('establishment', 'mainstream', 'cross_spectrum');--> statement-breakpoint
CREATE TYPE "public"."editorial_orientation_category" AS ENUM('grassroots_progressive_left', 'opposition_administration_critical', 'institutional_corporate_center', 'establishment_pro_administration', 'populist_factional_partisan', 'mixed_issue_dependent');--> statement-breakpoint
CREATE TYPE "public"."orientation_assessment_state" AS ENUM('category_assigned', 'unclassified', 'insufficient_evidence', 'under_review');--> statement-breakpoint
CREATE TABLE "claim_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"outcome" "claim_assessment_outcome" NOT NULL,
	"rationale" text NOT NULL,
	"methodology_version_id" uuid NOT NULL,
	"confidence" integer,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"reviewed_by_user_id" uuid,
	"supersedes_assessment_id" uuid,
	"assessed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claim_assessment_confidence_check" CHECK ("claim_assessments"."confidence" IS NULL OR ("claim_assessments"."confidence" BETWEEN 0 AND 100))
);
--> statement-breakpoint
CREATE TABLE "coverage_gap_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"story_cluster_id" uuid NOT NULL,
	"gap_type" "coverage_gap_type" NOT NULL,
	"source_sets" jsonb NOT NULL,
	"baseline" jsonb NOT NULL,
	"threshold_policy" jsonb NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"window_end" timestamp with time zone NOT NULL,
	"methodology_version_id" uuid NOT NULL,
	"sample_size" integer NOT NULL,
	"unique_source_count" integer NOT NULL,
	"confidence" integer,
	"rationale" text NOT NULL,
	"limitations" text NOT NULL,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"reviewed_by_user_id" uuid,
	"supersedes_assessment_id" uuid,
	"assessed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coverage_gap_assessment_window_check" CHECK ("coverage_gap_assessments"."window_end" > "coverage_gap_assessments"."window_start"),
	CONSTRAINT "coverage_gap_assessment_sample_check" CHECK ("coverage_gap_assessments"."sample_size" >= 0 AND "coverage_gap_assessments"."unique_source_count" >= 0),
	CONSTRAINT "coverage_gap_assessment_confidence_check" CHECK ("coverage_gap_assessments"."confidence" IS NULL OR ("coverage_gap_assessments"."confidence" BETWEEN 0 AND 100))
);
--> statement-breakpoint
CREATE TABLE "editorial_practice_assessment_evidence" (
	"assessment_id" uuid NOT NULL,
	"evidence_item_id" uuid NOT NULL,
	"role" "assessment_evidence_role" NOT NULL,
	"rationale" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "editorial_practice_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_entity_id" uuid NOT NULL,
	"scope" varchar(200) NOT NULL,
	"verification_transparency" text,
	"reporting_opinion_separation" text,
	"advocacy_partisanship" text,
	"period_start" timestamp with time zone,
	"period_end" timestamp with time zone,
	"methodology_version_id" uuid NOT NULL,
	"rationale" text NOT NULL,
	"confidence" integer,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"reviewed_by_user_id" uuid,
	"supersedes_assessment_id" uuid,
	"assessed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "editorial_practice_assessment_confidence_check" CHECK ("editorial_practice_assessments"."confidence" IS NULL OR ("editorial_practice_assessments"."confidence" BETWEEN 0 AND 100))
);
--> statement-breakpoint
CREATE TABLE "entity_relationship_evidence" (
	"relationship_id" uuid NOT NULL,
	"evidence_item_id" uuid NOT NULL,
	"role" "assessment_evidence_role" NOT NULL,
	"rationale" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entity_relationship_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"relationship_id" uuid NOT NULL,
	"reviewer_user_id" uuid,
	"action" varchar(40) NOT NULL,
	"rationale" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"methodology_version_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "framing_assessment_evidence" (
	"assessment_id" uuid NOT NULL,
	"evidence_item_id" uuid NOT NULL,
	"role" "assessment_evidence_role" NOT NULL,
	"rationale" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "framing_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_item_id" uuid NOT NULL,
	"story_cluster_id" uuid NOT NULL,
	"observations" jsonb NOT NULL,
	"comparison_context" text NOT NULL,
	"methodology_version_id" uuid NOT NULL,
	"confidence" integer,
	"limitations" text NOT NULL,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"reviewed_by_user_id" uuid,
	"supersedes_assessment_id" uuid,
	"assessed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "framing_assessment_confidence_check" CHECK ("framing_assessments"."confidence" IS NULL OR ("framing_assessments"."confidence" BETWEEN 0 AND 100))
);
--> statement-breakpoint
CREATE TABLE "orientation_assessment_evidence" (
	"assessment_id" uuid NOT NULL,
	"evidence_item_id" uuid NOT NULL,
	"role" "assessment_evidence_role" NOT NULL,
	"rationale" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orientation_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_entity_id" uuid NOT NULL,
	"category" "editorial_orientation_category",
	"state" "orientation_assessment_state" NOT NULL,
	"scope" varchar(200) NOT NULL,
	"issue_context" varchar(300),
	"period_start" timestamp with time zone,
	"period_end" timestamp with time zone,
	"effective_from" timestamp with time zone,
	"effective_to" timestamp with time zone,
	"methodology_version_id" uuid NOT NULL,
	"rationale" text NOT NULL,
	"confidence" integer,
	"review_status" "review_status" DEFAULT 'draft' NOT NULL,
	"reviewed_by_user_id" uuid,
	"supersedes_assessment_id" uuid,
	"assessed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orientation_assessment_category_state_check" CHECK (("orientation_assessments"."state" = 'category_assigned' AND "orientation_assessments"."category" IS NOT NULL) OR ("orientation_assessments"."state" <> 'category_assigned' AND "orientation_assessments"."category" IS NULL)),
	CONSTRAINT "orientation_assessment_confidence_check" CHECK ("orientation_assessments"."confidence" IS NULL OR ("orientation_assessments"."confidence" BETWEEN 0 AND 100))
);
--> statement-breakpoint
ALTER TABLE "entity_relationships" ADD COLUMN "methodology_version_id" uuid;--> statement-breakpoint
ALTER TABLE "entity_relationships" ADD COLUMN "confidence" integer;--> statement-breakpoint
ALTER TABLE "entity_relationships" ADD COLUMN "rationale" text;--> statement-breakpoint
ALTER TABLE "claim_assessments" ADD CONSTRAINT "claim_assessments_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_assessments" ADD CONSTRAINT "claim_assessments_methodology_version_id_methodology_versions_id_fk" FOREIGN KEY ("methodology_version_id") REFERENCES "public"."methodology_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_assessments" ADD CONSTRAINT "claim_assessments_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coverage_gap_assessments" ADD CONSTRAINT "coverage_gap_assessments_story_cluster_id_story_clusters_id_fk" FOREIGN KEY ("story_cluster_id") REFERENCES "public"."story_clusters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coverage_gap_assessments" ADD CONSTRAINT "coverage_gap_assessments_methodology_version_id_methodology_versions_id_fk" FOREIGN KEY ("methodology_version_id") REFERENCES "public"."methodology_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coverage_gap_assessments" ADD CONSTRAINT "coverage_gap_assessments_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_practice_assessment_evidence" ADD CONSTRAINT "editorial_practice_assessment_evidence_assessment_id_editorial_practice_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."editorial_practice_assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_practice_assessment_evidence" ADD CONSTRAINT "editorial_practice_assessment_evidence_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_practice_assessments" ADD CONSTRAINT "editorial_practice_assessments_subject_entity_id_entities_id_fk" FOREIGN KEY ("subject_entity_id") REFERENCES "public"."entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_practice_assessments" ADD CONSTRAINT "editorial_practice_assessments_methodology_version_id_methodology_versions_id_fk" FOREIGN KEY ("methodology_version_id") REFERENCES "public"."methodology_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "editorial_practice_assessments" ADD CONSTRAINT "editorial_practice_assessments_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_relationship_evidence" ADD CONSTRAINT "entity_relationship_evidence_relationship_id_entity_relationships_id_fk" FOREIGN KEY ("relationship_id") REFERENCES "public"."entity_relationships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_relationship_evidence" ADD CONSTRAINT "entity_relationship_evidence_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_relationship_revisions" ADD CONSTRAINT "entity_relationship_revisions_relationship_id_entity_relationships_id_fk" FOREIGN KEY ("relationship_id") REFERENCES "public"."entity_relationships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_relationship_revisions" ADD CONSTRAINT "entity_relationship_revisions_reviewer_user_id_users_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_relationship_revisions" ADD CONSTRAINT "entity_relationship_revisions_methodology_version_id_methodology_versions_id_fk" FOREIGN KEY ("methodology_version_id") REFERENCES "public"."methodology_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "framing_assessment_evidence" ADD CONSTRAINT "framing_assessment_evidence_assessment_id_framing_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."framing_assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "framing_assessment_evidence" ADD CONSTRAINT "framing_assessment_evidence_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "framing_assessments" ADD CONSTRAINT "framing_assessments_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "framing_assessments" ADD CONSTRAINT "framing_assessments_story_cluster_id_story_clusters_id_fk" FOREIGN KEY ("story_cluster_id") REFERENCES "public"."story_clusters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "framing_assessments" ADD CONSTRAINT "framing_assessments_methodology_version_id_methodology_versions_id_fk" FOREIGN KEY ("methodology_version_id") REFERENCES "public"."methodology_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "framing_assessments" ADD CONSTRAINT "framing_assessments_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orientation_assessment_evidence" ADD CONSTRAINT "orientation_assessment_evidence_assessment_id_orientation_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."orientation_assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orientation_assessment_evidence" ADD CONSTRAINT "orientation_assessment_evidence_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orientation_assessments" ADD CONSTRAINT "orientation_assessments_subject_entity_id_entities_id_fk" FOREIGN KEY ("subject_entity_id") REFERENCES "public"."entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orientation_assessments" ADD CONSTRAINT "orientation_assessments_methodology_version_id_methodology_versions_id_fk" FOREIGN KEY ("methodology_version_id") REFERENCES "public"."methodology_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orientation_assessments" ADD CONSTRAINT "orientation_assessments_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claim_assessments_claim_idx" ON "claim_assessments" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "claim_assessments_method_idx" ON "claim_assessments" USING btree ("methodology_version_id");--> statement-breakpoint
CREATE INDEX "coverage_gap_assessments_story_idx" ON "coverage_gap_assessments" USING btree ("story_cluster_id");--> statement-breakpoint
CREATE INDEX "coverage_gap_assessments_method_idx" ON "coverage_gap_assessments" USING btree ("methodology_version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "editorial_practice_assessment_evidence_pk" ON "editorial_practice_assessment_evidence" USING btree ("assessment_id","evidence_item_id");--> statement-breakpoint
CREATE INDEX "editorial_practice_assessment_evidence_evidence_idx" ON "editorial_practice_assessment_evidence" USING btree ("evidence_item_id");--> statement-breakpoint
CREATE INDEX "editorial_practice_assessments_subject_idx" ON "editorial_practice_assessments" USING btree ("subject_entity_id");--> statement-breakpoint
CREATE INDEX "editorial_practice_assessments_method_idx" ON "editorial_practice_assessments" USING btree ("methodology_version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "entity_relationship_evidence_pk" ON "entity_relationship_evidence" USING btree ("relationship_id","evidence_item_id");--> statement-breakpoint
CREATE INDEX "entity_relationship_evidence_evidence_idx" ON "entity_relationship_evidence" USING btree ("evidence_item_id");--> statement-breakpoint
CREATE INDEX "entity_relationship_revisions_relationship_idx" ON "entity_relationship_revisions" USING btree ("relationship_id");--> statement-breakpoint
CREATE UNIQUE INDEX "framing_assessment_evidence_pk" ON "framing_assessment_evidence" USING btree ("assessment_id","evidence_item_id");--> statement-breakpoint
CREATE INDEX "framing_assessment_evidence_evidence_idx" ON "framing_assessment_evidence" USING btree ("evidence_item_id");--> statement-breakpoint
CREATE INDEX "framing_assessments_story_idx" ON "framing_assessments" USING btree ("story_cluster_id");--> statement-breakpoint
CREATE INDEX "framing_assessments_content_idx" ON "framing_assessments" USING btree ("content_item_id");--> statement-breakpoint
CREATE INDEX "framing_assessments_method_idx" ON "framing_assessments" USING btree ("methodology_version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "orientation_assessment_evidence_pk" ON "orientation_assessment_evidence" USING btree ("assessment_id","evidence_item_id");--> statement-breakpoint
CREATE INDEX "orientation_assessment_evidence_evidence_idx" ON "orientation_assessment_evidence" USING btree ("evidence_item_id");--> statement-breakpoint
CREATE INDEX "orientation_assessments_subject_idx" ON "orientation_assessments" USING btree ("subject_entity_id");--> statement-breakpoint
CREATE INDEX "orientation_assessments_method_idx" ON "orientation_assessments" USING btree ("methodology_version_id");--> statement-breakpoint
ALTER TABLE "entity_relationships" ADD CONSTRAINT "entity_relationships_methodology_version_id_methodology_versions_id_fk" FOREIGN KEY ("methodology_version_id") REFERENCES "public"."methodology_versions"("id") ON DELETE no action ON UPDATE no action;