CREATE INDEX "claim_evidence_evidence_idx" ON "claim_evidence" USING btree ("evidence_item_id");--> statement-breakpoint
CREATE INDEX "claims_created_idx" ON "claims" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "evidence_items_created_idx" ON "evidence_items" USING btree ("created_at");