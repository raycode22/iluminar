CREATE TABLE "entity_source_role_review_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_source_role_id" uuid NOT NULL,
	"reviewer_user_id" uuid,
	"previous_status" "source_role_review_status",
	"next_status" "source_role_review_status" NOT NULL,
	"rationale" text NOT NULL,
	"evidence_references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entity_source_roles" ADD COLUMN "evidence_references" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "entity_source_role_review_history" ADD CONSTRAINT "entity_source_role_review_history_entity_source_role_id_entity_source_roles_id_fk" FOREIGN KEY ("entity_source_role_id") REFERENCES "public"."entity_source_roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_source_role_review_history" ADD CONSTRAINT "entity_source_role_review_history_reviewer_user_id_users_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entity_source_role_review_history_role_idx" ON "entity_source_role_review_history" USING btree ("entity_source_role_id","created_at");