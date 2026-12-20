CREATE TYPE "public"."agent_autonomy_level" AS ENUM('propose', 'act_with_audit', 'act_and_self_correct', 'restricted');--> statement-breakpoint
CREATE TYPE "public"."agent_task_status" AS ENUM('pending', 'queued', 'running', 'succeeded', 'failed', 'retry_wait', 'cancelled', 'quota_exhausted');--> statement-breakpoint
CREATE TABLE "agent_definitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_key" varchar(80) NOT NULL,
	"name" varchar(200) NOT NULL,
	"description" text NOT NULL,
	"role" varchar(80) NOT NULL,
	"version" varchar(40) DEFAULT '1.0.0' NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"autonomy_level" "agent_autonomy_level" DEFAULT 'propose' NOT NULL,
	"allowed_capabilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"allowed_tools" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"permission_scope" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"model_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_task_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"attempt_number" integer NOT NULL,
	"model_provider" varchar(80) NOT NULL,
	"model_identifier" varchar(200) NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"result_status" varchar(40) NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"total_tokens" integer,
	"cached_tokens" integer,
	"request_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"response_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_category" varchar(80),
	"retry_decision" varchar(40),
	"duration_ms" integer
);
--> statement-breakpoint
CREATE TABLE "agent_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_type" varchar(120) NOT NULL,
	"agent_id" uuid NOT NULL,
	"input" jsonb NOT NULL,
	"output" jsonb,
	"status" "agent_task_status" DEFAULT 'pending' NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"queued_at" timestamp with time zone,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"execution_timeout_seconds" integer DEFAULT 60 NOT NULL,
	"idempotency_key" varchar(200),
	"correlation_id" varchar(200) NOT NULL,
	"cancellation_requested_at" timestamp with time zone,
	"error_category" varchar(80),
	"error_message" text,
	"execution_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"lease_token_hash" varchar(64),
	"lease_expires_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_usage_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" varchar(80) NOT NULL,
	"model_identifier" varchar(200) NOT NULL,
	"task_id" uuid,
	"attempt_id" uuid,
	"agent_id" uuid,
	"input_tokens" integer,
	"output_tokens" integer,
	"total_tokens" integer,
	"cached_tokens" integer,
	"request_count" integer DEFAULT 1 NOT NULL,
	"duration_ms" integer,
	"estimated_cost_micros" integer DEFAULT 0 NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_task_attempts" ADD CONSTRAINT "agent_task_attempts_task_id_agent_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."agent_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_task_attempts" ADD CONSTRAINT "agent_task_attempts_agent_id_agent_definitions_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_tasks" ADD CONSTRAINT "agent_tasks_agent_id_agent_definitions_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_usage_records" ADD CONSTRAINT "agent_usage_records_task_id_agent_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."agent_tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_usage_records" ADD CONSTRAINT "agent_usage_records_attempt_id_agent_task_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."agent_task_attempts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_usage_records" ADD CONSTRAINT "agent_usage_records_agent_id_agent_definitions_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent_definitions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_definitions_key_version_idx" ON "agent_definitions" USING btree ("agent_key","version");--> statement-breakpoint
CREATE INDEX "agent_definitions_active_idx" ON "agent_definitions" USING btree ("active");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_task_attempts_task_number_idx" ON "agent_task_attempts" USING btree ("task_id","attempt_number");--> statement-breakpoint
CREATE INDEX "agent_task_attempts_agent_idx" ON "agent_task_attempts" USING btree ("agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_tasks_idempotency_key_idx" ON "agent_tasks" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "agent_tasks_status_idx" ON "agent_tasks" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "agent_tasks_agent_idx" ON "agent_tasks" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "agent_tasks_lease_idx" ON "agent_tasks" USING btree ("lease_expires_at");--> statement-breakpoint
CREATE INDEX "agent_usage_provider_time_idx" ON "agent_usage_records" USING btree ("provider","recorded_at");--> statement-breakpoint
CREATE INDEX "agent_usage_agent_time_idx" ON "agent_usage_records" USING btree ("agent_id","recorded_at");