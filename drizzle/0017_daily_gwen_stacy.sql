CREATE TABLE "agent_call_reservations" (
	"slot" integer PRIMARY KEY NOT NULL,
	"holder" varchar(200) NOT NULL,
	"task_id" uuid,
	"acquired_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_call_reservations" ADD CONSTRAINT "agent_call_reservations_task_id_agent_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."agent_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_call_reservations_expiry_idx" ON "agent_call_reservations" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "agent_call_reservations_holder_idx" ON "agent_call_reservations" USING btree ("holder");