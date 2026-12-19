CREATE TABLE "article_relevance_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_item_id" uuid NOT NULL,
	"previous_classification" varchar(40),
	"next_classification" varchar(40) NOT NULL,
	"rationale" text NOT NULL,
	"evidence_references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"methodology_version" varchar(80) NOT NULL,
	"reviewer_user_id" uuid,
	"reviewer_label" varchar(200) NOT NULL,
	"reviewed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "article_relevance_reviews" ADD CONSTRAINT "article_relevance_reviews_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "article_relevance_reviews" ADD CONSTRAINT "article_relevance_reviews_reviewer_user_id_users_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "article_relevance_reviews_item_idx" ON "article_relevance_reviews" USING btree ("content_item_id");--> statement-breakpoint
CREATE INDEX "article_relevance_reviews_time_idx" ON "article_relevance_reviews" USING btree ("reviewed_at");