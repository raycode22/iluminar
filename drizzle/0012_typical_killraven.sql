CREATE TABLE "ingestion_providers" (
	"provider_key" varchar(80) PRIMARY KEY NOT NULL,
	"display_name" varchar(200) NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"eligibility" varchar(40) DEFAULT 'development_only' NOT NULL,
	"docs_url" text NOT NULL,
	"last_configured_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_article_provenance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_key" varchar(80) NOT NULL,
	"provider_article_id" varchar(1000) NOT NULL,
	"collection_run_id" uuid,
	"content_item_id" uuid,
	"article_url" text NOT NULL,
	"publisher_name" varchar(300) NOT NULL,
	"publisher_domain" varchar(300),
	"disposition" varchar(40) NOT NULL,
	"relevance_classification" varchar(40),
	"raw_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_collection_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_key" varchar(80) NOT NULL,
	"ingestion_run_id" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"status" varchar(40) DEFAULT 'running' NOT NULL,
	"http_status" integer,
	"articles_discovered" integer DEFAULT 0 NOT NULL,
	"articles_accepted" integer DEFAULT 0 NOT NULL,
	"articles_rejected" integer DEFAULT 0 NOT NULL,
	"duplicates_found" integer DEFAULT 0 NOT NULL,
	"relevance_counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"quota" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_code" varchar(100),
	"error_message" text
);
--> statement-breakpoint
CREATE TABLE "provider_collection_state" (
	"provider_key" varchar(80) PRIMARY KEY NOT NULL,
	"page_cursor" varchar(2000),
	"last_window_start" timestamp with time zone,
	"last_window_end" timestamp with time zone,
	"last_successful_at" timestamp with time zone,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"circuit_state" varchar(20) DEFAULT 'closed' NOT NULL,
	"circuit_opened_at" timestamp with time zone,
	"cooldown_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_quota_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_key" varchar(80) NOT NULL,
	"collection_run_id" uuid,
	"captured_at" timestamp with time zone DEFAULT now() NOT NULL,
	"daily_used" integer,
	"monthly_used" integer,
	"credits_used" integer,
	"remaining" integer,
	"quota_limit" integer,
	"reset_at" timestamp with time zone,
	"rate_limited" boolean DEFAULT false NOT NULL,
	"raw_headers" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "relevance_classification" varchar(40);--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "relevance_confidence" integer;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "relevance_classifier_version" varchar(80);--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "relevance_evidence" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "provider_article_provenance" ADD CONSTRAINT "provider_article_provenance_collection_run_id_provider_collection_runs_id_fk" FOREIGN KEY ("collection_run_id") REFERENCES "public"."provider_collection_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_article_provenance" ADD CONSTRAINT "provider_article_provenance_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_collection_runs" ADD CONSTRAINT "provider_collection_runs_ingestion_run_id_ingestion_runs_id_fk" FOREIGN KEY ("ingestion_run_id") REFERENCES "public"."ingestion_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_quota_snapshots" ADD CONSTRAINT "provider_quota_snapshots_collection_run_id_provider_collection_runs_id_fk" FOREIGN KEY ("collection_run_id") REFERENCES "public"."provider_collection_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "provider_article_provenance_unique_idx" ON "provider_article_provenance" USING btree ("provider_key","provider_article_id");--> statement-breakpoint
CREATE INDEX "provider_article_provenance_url_idx" ON "provider_article_provenance" USING btree ("article_url");--> statement-breakpoint
CREATE INDEX "provider_article_provenance_item_idx" ON "provider_article_provenance" USING btree ("content_item_id");--> statement-breakpoint
CREATE INDEX "provider_collection_runs_provider_idx" ON "provider_collection_runs" USING btree ("provider_key","started_at");--> statement-breakpoint
CREATE INDEX "provider_collection_runs_status_idx" ON "provider_collection_runs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "provider_quota_snapshots_provider_idx" ON "provider_quota_snapshots" USING btree ("provider_key","captured_at");