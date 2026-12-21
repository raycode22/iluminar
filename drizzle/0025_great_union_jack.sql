CREATE TABLE "followed_categories" (
	"user_id" uuid NOT NULL,
	"category" varchar(200) NOT NULL,
	"followed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "followed_categories_pk" PRIMARY KEY("user_id","category")
);
--> statement-breakpoint
CREATE TABLE "followed_publishers" (
	"user_id" uuid NOT NULL,
	"publisher_name" varchar(300) NOT NULL,
	"followed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "followed_publishers_pk" PRIMARY KEY("user_id","publisher_name")
);
--> statement-breakpoint
CREATE TABLE "saved_content_items" (
	"user_id" uuid NOT NULL,
	"content_item_id" uuid NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_content_items_pk" PRIMARY KEY("user_id","content_item_id")
);
--> statement-breakpoint
CREATE TABLE "saved_stories" (
	"user_id" uuid NOT NULL,
	"story_cluster_id" uuid NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_stories_pk" PRIMARY KEY("user_id","story_cluster_id")
);
--> statement-breakpoint
ALTER TABLE "followed_categories" ADD CONSTRAINT "followed_categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "followed_publishers" ADD CONSTRAINT "followed_publishers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_content_items" ADD CONSTRAINT "saved_content_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_content_items" ADD CONSTRAINT "saved_content_items_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_stories" ADD CONSTRAINT "saved_stories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_stories" ADD CONSTRAINT "saved_stories_story_cluster_id_story_clusters_id_fk" FOREIGN KEY ("story_cluster_id") REFERENCES "public"."story_clusters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "followed_categories_user_followed_idx" ON "followed_categories" USING btree ("user_id","followed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "followed_categories_user_lower_category_idx" ON "followed_categories" USING btree ("user_id",lower("category"));--> statement-breakpoint
CREATE INDEX "followed_publishers_user_followed_idx" ON "followed_publishers" USING btree ("user_id","followed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "followed_publishers_user_lower_name_idx" ON "followed_publishers" USING btree ("user_id",lower("publisher_name"));--> statement-breakpoint
CREATE INDEX "saved_content_items_user_saved_idx" ON "saved_content_items" USING btree ("user_id","saved_at");--> statement-breakpoint
CREATE INDEX "saved_content_items_content_idx" ON "saved_content_items" USING btree ("content_item_id");--> statement-breakpoint
CREATE INDEX "saved_stories_user_saved_idx" ON "saved_stories" USING btree ("user_id","saved_at");--> statement-breakpoint
CREATE INDEX "saved_stories_story_idx" ON "saved_stories" USING btree ("story_cluster_id");