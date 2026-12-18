CREATE TABLE "claim_assessment_evidence" (
	"assessment_id" uuid NOT NULL,
	"evidence_item_id" uuid NOT NULL,
	"relation" "evidence_relation" NOT NULL,
	"rationale" text NOT NULL,
	"confidence" integer,
	CONSTRAINT "claim_assessment_evidence_confidence_check" CHECK ("claim_assessment_evidence"."confidence" IS NULL OR ("claim_assessment_evidence"."confidence" BETWEEN 0 AND 100))
);
--> statement-breakpoint
ALTER TABLE "claim_assessment_evidence" ADD CONSTRAINT "claim_assessment_evidence_assessment_id_claim_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."claim_assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_assessment_evidence" ADD CONSTRAINT "claim_assessment_evidence_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "claim_assessment_evidence_pk" ON "claim_assessment_evidence" USING btree ("assessment_id","evidence_item_id");--> statement-breakpoint
CREATE INDEX "claim_assessment_evidence_evidence_idx" ON "claim_assessment_evidence" USING btree ("evidence_item_id");