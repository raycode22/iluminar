CREATE TYPE "public"."content_role" AS ENUM('journalism_reporting', 'government_announcement', 'official_statistical_release', 'weather_disaster_advisory', 'regulatory_institutional_document', 'fact_check', 'media_monitoring_report', 'commentary_opinion', 'aggregated_republished_content');--> statement-breakpoint
CREATE TYPE "public"."feed_verification_status" AS ENUM('not_checked', 'live_verified', 'third_party_listed_not_tested', 'not_found', 'invalid_feed', 'blocked', 'robots_disallowed', 'temporarily_unavailable', 'under_review');--> statement-breakpoint
CREATE TYPE "public"."source_role" AS ENUM('news_publisher', 'broadcast_newsroom', 'radio_newsroom', 'state_broadcaster', 'regional_local_publisher', 'government_communications_agency', 'official_data_public_information_agency', 'investigative_organization', 'fact_checking_organization', 'media_watchdog', 'alternative_grassroots_media', 'news_aggregator', 'international_news_organization', 'diaspora_publication', 'other_unclassified');--> statement-breakpoint
CREATE TYPE "public"."source_role_review_status" AS ENUM('suggested', 'reviewed', 'rejected', 'superseded', 'synthetic_fixture');--> statement-breakpoint
CREATE TABLE "entity_source_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"role" "source_role" NOT NULL,
	"review_status" "source_role_review_status" DEFAULT 'suggested' NOT NULL,
	"rationale" text,
	"source_directory_entry_id" uuid,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feed_verification_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_endpoint_id" uuid NOT NULL,
	"initiated_by_user_id" uuid,
	"status" "feed_verification_status" NOT NULL,
	"robots_status" varchar(24),
	"http_status" integer,
	"parser_result" jsonb DEFAULT 'null'::jsonb,
	"error" text,
	"method" varchar(100) NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source_directory_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stable_key" varchar(300) NOT NULL,
	"entity_id" uuid NOT NULL,
	"endpoint_id" uuid,
	"last_import_run_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"display_name" text NOT NULL,
	"source_type" text,
	"coverage_focus" text,
	"website_url" text,
	"candidate_feed_url" text,
	"feed_status_claim" text,
	"social_presence_notes" text,
	"verification_notes" text,
	"notes" text,
	"raw_headers" text[] NOT NULL,
	"raw_cells" text[] NOT NULL,
	"normalized_name" varchar(300) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source_directory_import_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_filename" varchar(300) NOT NULL,
	"source_sha256" varchar(64) NOT NULL,
	"requested_by_user_id" uuid,
	"status" varchar(24) NOT NULL,
	"parsed_rows" integer DEFAULT 0 NOT NULL,
	"blank_rows" integer DEFAULT 0 NOT NULL,
	"named_records" integer DEFAULT 0 NOT NULL,
	"inserted_records" integer DEFAULT 0 NOT NULL,
	"updated_records" integer DEFAULT 0 NOT NULL,
	"skipped_records" integer DEFAULT 0 NOT NULL,
	"rejected_records" integer DEFAULT 0 NOT NULL,
	"report" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "content_role" "content_role";--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "feed_verification_status" "feed_verification_status" DEFAULT 'not_checked' NOT NULL;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "feed_last_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "feed_last_successful_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "feed_last_error" text;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "feed_http_status" integer;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "feed_parser_result" jsonb DEFAULT 'null'::jsonb;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "feed_verification_method" varchar(100);--> statement-breakpoint
ALTER TABLE "entity_source_roles" ADD CONSTRAINT "entity_source_roles_entity_id_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_source_roles" ADD CONSTRAINT "entity_source_roles_source_directory_entry_id_source_directory_entries_id_fk" FOREIGN KEY ("source_directory_entry_id") REFERENCES "public"."source_directory_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_source_roles" ADD CONSTRAINT "entity_source_roles_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_verification_attempts" ADD CONSTRAINT "feed_verification_attempts_source_endpoint_id_source_endpoints_id_fk" FOREIGN KEY ("source_endpoint_id") REFERENCES "public"."source_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feed_verification_attempts" ADD CONSTRAINT "feed_verification_attempts_initiated_by_user_id_users_id_fk" FOREIGN KEY ("initiated_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_directory_entries" ADD CONSTRAINT "source_directory_entries_entity_id_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_directory_entries" ADD CONSTRAINT "source_directory_entries_endpoint_id_source_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."source_endpoints"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_directory_entries" ADD CONSTRAINT "source_directory_entries_last_import_run_id_source_directory_import_runs_id_fk" FOREIGN KEY ("last_import_run_id") REFERENCES "public"."source_directory_import_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_directory_import_runs" ADD CONSTRAINT "source_directory_import_runs_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "entity_source_roles_entity_role_idx" ON "entity_source_roles" USING btree ("entity_id","role");--> statement-breakpoint
CREATE INDEX "entity_source_roles_review_status_idx" ON "entity_source_roles" USING btree ("review_status");--> statement-breakpoint
CREATE INDEX "feed_verification_attempts_endpoint_idx" ON "feed_verification_attempts" USING btree ("source_endpoint_id","checked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "source_directory_entries_stable_key_idx" ON "source_directory_entries" USING btree ("stable_key");--> statement-breakpoint
CREATE UNIQUE INDEX "source_directory_entries_entity_idx" ON "source_directory_entries" USING btree ("entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "source_directory_entries_normalized_name_idx" ON "source_directory_entries" USING btree ("normalized_name");--> statement-breakpoint
CREATE INDEX "source_directory_entries_import_run_idx" ON "source_directory_entries" USING btree ("last_import_run_id");--> statement-breakpoint
CREATE INDEX "source_directory_import_runs_created_idx" ON "source_directory_import_runs" USING btree ("created_at");