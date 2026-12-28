ALTER TABLE "agent_runs" ADD COLUMN "multi_run_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "multi_run_position" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "finished_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "multi_agent_runs" ADD COLUMN "finished_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "multi_agent_runs" ADD COLUMN "intent_cost_usd" double precision;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_multi_run_id_multi_agent_runs_id_fk" FOREIGN KEY ("multi_run_id") REFERENCES "public"."multi_agent_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_runs_multi_run_idx" ON "agent_runs" USING btree ("multi_run_id");--> statement-breakpoint
CREATE INDEX "agent_runs_agent_status_ran_idx" ON "agent_runs" USING btree ("agent_id","status","ran_at");--> statement-breakpoint
CREATE UNIQUE INDEX "multi_agent_runs_pr_active_uq" ON "multi_agent_runs" USING btree ("pr_id") WHERE "multi_agent_runs"."finished_at" is null;--> statement-breakpoint
CREATE INDEX "multi_agent_runs_ws_pr_ran_idx" ON "multi_agent_runs" USING btree ("workspace_id","pr_id","ran_at");