CREATE TYPE "public"."research_finding_status" AS ENUM('proposed', 'needs_more_evidence', 'escalated', 'verified', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."research_finding_type" AS ENUM('ownership', 'affiliation', 'funding', 'syndication', 'conflict_disclosure', 'identity', 'other');--> statement-breakpoint
CREATE TABLE "research_finding_dependencies" (
	"finding_id" uuid NOT NULL,
	"depends_on_finding_id" uuid NOT NULL,
	"reason" varchar(40) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "research_findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_entity_id" uuid NOT NULL,
	"finding_type" "research_finding_type" NOT NULL,
	"proposed_relationship_type" varchar(100),
	"proposed_related_entity_id" uuid,
	"summary" text NOT NULL,
	"methodology_version" varchar(80) NOT NULL,
	"researcher_label" varchar(200) NOT NULL,
	"researcher_user_id" uuid,
	"status" "research_finding_status" DEFAULT 'proposed' NOT NULL,
	"status_reason" text,
	"supersedes_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "research_finding_dependencies" ADD CONSTRAINT "research_finding_dependencies_finding_id_research_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."research_findings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_finding_dependencies" ADD CONSTRAINT "research_finding_dependencies_depends_on_finding_id_research_findings_id_fk" FOREIGN KEY ("depends_on_finding_id") REFERENCES "public"."research_findings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_findings" ADD CONSTRAINT "research_findings_subject_entity_id_entities_id_fk" FOREIGN KEY ("subject_entity_id") REFERENCES "public"."entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_findings" ADD CONSTRAINT "research_findings_proposed_related_entity_id_entities_id_fk" FOREIGN KEY ("proposed_related_entity_id") REFERENCES "public"."entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_findings" ADD CONSTRAINT "research_findings_researcher_user_id_users_id_fk" FOREIGN KEY ("researcher_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_findings" ADD CONSTRAINT "research_findings_supersedes_id_research_findings_id_fk" FOREIGN KEY ("supersedes_id") REFERENCES "public"."research_findings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "research_finding_dependencies_pk" ON "research_finding_dependencies" USING btree ("finding_id","depends_on_finding_id","reason");--> statement-breakpoint
CREATE INDEX "research_finding_dependencies_finding_idx" ON "research_finding_dependencies" USING btree ("finding_id");--> statement-breakpoint
CREATE INDEX "research_finding_dependencies_depends_idx" ON "research_finding_dependencies" USING btree ("depends_on_finding_id");--> statement-breakpoint
CREATE INDEX "research_findings_subject_idx" ON "research_findings" USING btree ("subject_entity_id");--> statement-breakpoint
CREATE INDEX "research_findings_status_idx" ON "research_findings" USING btree ("status");--> statement-breakpoint
CREATE INDEX "research_findings_type_idx" ON "research_findings" USING btree ("finding_type");--> statement-breakpoint
CREATE INDEX "research_findings_related_idx" ON "research_findings" USING btree ("proposed_related_entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "research_findings_supersedes_unique_idx" ON "research_findings" USING btree ("supersedes_id") WHERE "research_findings"."supersedes_id" is not null;