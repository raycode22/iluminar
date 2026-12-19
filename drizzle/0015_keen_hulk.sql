CREATE TABLE "entity_relationship_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"relationship_id" uuid NOT NULL,
	"previous_status" "relationship_status" NOT NULL,
	"next_status" "relationship_status" NOT NULL,
	"decision" varchar(40) NOT NULL,
	"rationale" text NOT NULL,
	"evidence_references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reviewer_user_id" uuid,
	"reviewer_label" varchar(200) NOT NULL,
	"reviewed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source_metadata_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"source_endpoint_id" uuid,
	"field" varchar(80) NOT NULL,
	"previous_value" jsonb,
	"next_value" jsonb,
	"decision" varchar(40) NOT NULL,
	"value_status" varchar(40) NOT NULL,
	"provenance" varchar(40) NOT NULL,
	"rationale" text NOT NULL,
	"evidence_references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reviewer_user_id" uuid,
	"reviewer_label" varchar(200) NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entity_relationship_reviews" ADD CONSTRAINT "entity_relationship_reviews_relationship_id_entity_relationships_id_fk" FOREIGN KEY ("relationship_id") REFERENCES "public"."entity_relationships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_relationship_reviews" ADD CONSTRAINT "entity_relationship_reviews_reviewer_user_id_users_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_metadata_verifications" ADD CONSTRAINT "source_metadata_verifications_entity_id_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_metadata_verifications" ADD CONSTRAINT "source_metadata_verifications_source_endpoint_id_source_endpoints_id_fk" FOREIGN KEY ("source_endpoint_id") REFERENCES "public"."source_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_metadata_verifications" ADD CONSTRAINT "source_metadata_verifications_reviewer_user_id_users_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entity_relationship_reviews_relationship_idx" ON "entity_relationship_reviews" USING btree ("relationship_id");--> statement-breakpoint
CREATE INDEX "entity_relationship_reviews_time_idx" ON "entity_relationship_reviews" USING btree ("reviewed_at");--> statement-breakpoint
CREATE INDEX "source_metadata_verifications_entity_idx" ON "source_metadata_verifications" USING btree ("entity_id");--> statement-breakpoint
CREATE INDEX "source_metadata_verifications_field_idx" ON "source_metadata_verifications" USING btree ("field");--> statement-breakpoint
CREATE INDEX "source_metadata_verifications_time_idx" ON "source_metadata_verifications" USING btree ("verified_at");