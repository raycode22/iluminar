CREATE TYPE "public"."correspondence_direction" AS ENUM('inbound', 'outbound', 'internal');--> statement-breakpoint
CREATE TYPE "public"."correspondence_kind" AS ENUM('research_note', 'request_prepared', 'request_submitted', 'publisher_response', 'clarification', 'permission_granted', 'permission_declined', 'permission_withdrawn', 'internal_note');--> statement-breakpoint
CREATE TABLE "publisher_correspondence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_endpoint_id" uuid NOT NULL,
	"direction" "correspondence_direction" NOT NULL,
	"kind" "correspondence_kind" NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"contact_label" varchar(300),
	"subject" varchar(500) NOT NULL,
	"reference" varchar(500),
	"summary" text NOT NULL,
	"evidence_url" text,
	"recorded_by_label" varchar(200) NOT NULL,
	"reviewer_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "publisher_correspondence" ADD CONSTRAINT "publisher_correspondence_source_endpoint_id_source_endpoints_id_fk" FOREIGN KEY ("source_endpoint_id") REFERENCES "public"."source_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publisher_correspondence" ADD CONSTRAINT "publisher_correspondence_reviewer_user_id_users_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "publisher_correspondence_endpoint_idx" ON "publisher_correspondence" USING btree ("source_endpoint_id");--> statement-breakpoint
CREATE INDEX "publisher_correspondence_kind_idx" ON "publisher_correspondence" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "publisher_correspondence_occurred_idx" ON "publisher_correspondence" USING btree ("occurred_at");