CREATE TYPE "public"."ingestion_job_status" AS ENUM('pending', 'claimed', 'running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TABLE "ingestion_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"idempotency_key" varchar(200) NOT NULL,
	"status" "ingestion_job_status" DEFAULT 'pending' NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"claim_token_hash" varchar(64),
	"claimed_at" timestamp with time zone,
	"lease_expires_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"last_error_code" varchar(100),
	"last_error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ingestion_rate_limit_windows" (
	"bucket_key" varchar(200) NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"request_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ingestion_runs" ADD COLUMN "job_id" uuid;--> statement-breakpoint
ALTER TABLE "ingestion_jobs" ADD CONSTRAINT "ingestion_jobs_endpoint_id_source_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."source_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ingestion_jobs_idempotency_key_idx" ON "ingestion_jobs" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "ingestion_jobs_due_idx" ON "ingestion_jobs" USING btree ("status","available_at");--> statement-breakpoint
CREATE INDEX "ingestion_jobs_endpoint_idx" ON "ingestion_jobs" USING btree ("endpoint_id","status");--> statement-breakpoint
CREATE INDEX "ingestion_jobs_lease_idx" ON "ingestion_jobs" USING btree ("lease_expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ingestion_rate_limit_windows_pk" ON "ingestion_rate_limit_windows" USING btree ("bucket_key","window_start");--> statement-breakpoint
INSERT INTO "ingestion_rate_limit_windows" ("bucket_key", "window_start", "request_count")
SELECT 'source:' || "endpoint_id"::text, "window_start", "request_count"
FROM "ingestion_rate_windows"
ON CONFLICT ("bucket_key", "window_start") DO NOTHING;--> statement-breakpoint
ALTER TABLE "ingestion_runs" ADD CONSTRAINT "ingestion_runs_job_id_ingestion_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."ingestion_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ingestion_runs_job_idx" ON "ingestion_runs" USING btree ("job_id");