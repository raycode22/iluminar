CREATE TYPE "public"."provider_credential_status" AS ENUM('active', 'disabled', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."provider_credential_type" AS ENUM('ai_model', 'news_api');--> statement-breakpoint
CREATE TABLE "configuration_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"namespace" varchar(120) NOT NULL,
	"key" varchar(160) NOT NULL,
	"value" jsonb NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "configuration_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry_id" uuid NOT NULL,
	"previous_value" jsonb,
	"next_value" jsonb NOT NULL,
	"change_reason" text NOT NULL,
	"actor_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_credentials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_type" "provider_credential_type" NOT NULL,
	"provider_key" varchar(80) NOT NULL,
	"label" varchar(200) NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"nonce" varchar(24) NOT NULL,
	"auth_tag" varchar(32) NOT NULL,
	"key_version" integer DEFAULT 1 NOT NULL,
	"masked_hint" varchar(40) NOT NULL,
	"status" "provider_credential_status" DEFAULT 'active' NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rotated_at" timestamp with time zone,
	"disabled_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "configuration_entries" ADD CONSTRAINT "configuration_entries_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "configuration_history" ADD CONSTRAINT "configuration_history_entry_id_configuration_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."configuration_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "configuration_history" ADD CONSTRAINT "configuration_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_credentials" ADD CONSTRAINT "provider_credentials_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "configuration_entries_namespace_key_idx" ON "configuration_entries" USING btree ("namespace","key");--> statement-breakpoint
CREATE INDEX "configuration_history_entry_idx" ON "configuration_history" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "configuration_history_created_idx" ON "configuration_history" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "provider_credentials_type_key_idx" ON "provider_credentials" USING btree ("provider_type","provider_key");--> statement-breakpoint
CREATE INDEX "provider_credentials_status_idx" ON "provider_credentials" USING btree ("status");