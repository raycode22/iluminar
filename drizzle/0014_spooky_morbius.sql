ALTER TABLE "entities" ADD COLUMN "identity_role" varchar(40) DEFAULT 'publisher' NOT NULL;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "canonical_domain" varchar(300);--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "public_documentation_url" text;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "geographic_coverage_provenance" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "source_endpoints" ADD COLUMN "language_provenance" varchar(40);