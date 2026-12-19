CREATE TYPE "public"."collection_authorization_status" AS ENUM('not_reviewed', 'research_required', 'permission_requested', 'awaiting_response', 'authorized_metadata', 'authorized_licensed', 'restricted', 'declined', 'expired', 'under_legal_review');--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "language_source" varchar(40);--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "language_confidence" integer;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD COLUMN "authorization_status" "collection_authorization_status" DEFAULT 'not_reviewed' NOT NULL;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD COLUMN "approved_scope" text;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD COLUMN "approved_metadata_fields" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD COLUMN "retention_restriction" text;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD COLUMN "attribution_requirement" text;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD COLUMN "excerpt_restriction" text;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD COLUMN "commercial_use_restriction" text;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD COLUMN "review_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD COLUMN "supporting_evidence" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "source_collection_policy_reviews" ADD COLUMN "contact_history" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE INDEX "source_policy_reviews_authorization_idx" ON "source_collection_policy_reviews" USING btree ("authorization_status");--> statement-breakpoint
UPDATE "source_collection_policy_reviews"
SET "authorization_status" = CASE "approval_status"
	WHEN 'approved' THEN 'authorized_metadata'::"public"."collection_authorization_status"
	WHEN 'rejected' THEN 'declined'::"public"."collection_authorization_status"
	ELSE 'permission_requested'::"public"."collection_authorization_status"
END
WHERE "authorization_status" = 'not_reviewed';
