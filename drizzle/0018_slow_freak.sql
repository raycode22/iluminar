CREATE TYPE "public"."framing_review_decision" AS ENUM('accept', 'dispute', 'correct');--> statement-breakpoint
CREATE TABLE "framing_assessment_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"decision" "framing_review_decision" NOT NULL,
	"rationale" text NOT NULL,
	"reviewer_user_id" uuid,
	"reviewer_label" varchar(200) NOT NULL,
	"evidence_references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"corrected_observations" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "framing_review_corrected_observations_check" CHECK ("framing_assessment_reviews"."decision" <> 'correct' OR "framing_assessment_reviews"."corrected_observations" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "framing_assessment_reviews" ADD CONSTRAINT "framing_assessment_reviews_assessment_id_framing_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."framing_assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "framing_assessment_reviews" ADD CONSTRAINT "framing_assessment_reviews_reviewer_user_id_users_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "framing_assessment_reviews_assessment_idx" ON "framing_assessment_reviews" USING btree ("assessment_id");--> statement-breakpoint
CREATE INDEX "framing_assessment_reviews_created_idx" ON "framing_assessment_reviews" USING btree ("created_at");