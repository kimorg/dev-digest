CREATE TABLE "eval_suite_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"agent_version" integer NOT NULL,
	"config_snapshot" jsonb NOT NULL,
	"status" text NOT NULL,
	"trigger" text NOT NULL,
	"cases_total" integer DEFAULT 0 NOT NULL,
	"cases_done" integer DEFAULT 0 NOT NULL,
	"cases_passed" integer DEFAULT 0 NOT NULL,
	"cases_errored" integer DEFAULT 0 NOT NULL,
	"recall" double precision,
	"precision" double precision,
	"strict_precision" double precision,
	"citation_accuracy" double precision,
	"false_positives" integer DEFAULT 0 NOT NULL,
	"unexpected_findings" integer DEFAULT 0 NOT NULL,
	"expected_total" integer DEFAULT 0 NOT NULL,
	"matched_total" integer DEFAULT 0 NOT NULL,
	"kept_total" integer DEFAULT 0 NOT NULL,
	"dropped_total" integer DEFAULT 0 NOT NULL,
	"cost_usd" double precision,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"last_progress_at" timestamp with time zone,
	"error" text,
	CONSTRAINT "eval_suite_runs_status_check" CHECK ("eval_suite_runs"."status" in ('queued','running','completed','failed')),
	CONSTRAINT "eval_suite_runs_trigger_check" CHECK ("eval_suite_runs"."trigger" in ('agent','run_all'))
);
--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "case_kind" text DEFAULT 'must_find' NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "source_finding_id" uuid;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "suite_run_id" uuid;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "status" text DEFAULT 'running' NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "case_content_hash" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "agent_version" integer;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "last_progress_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "expected_count" integer;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "matched" integer;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "true_positives" integer;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "false_positives" integer;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "unexpected" integer;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "kept_count" integer;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "dropped_count" integer;--> statement-breakpoint
ALTER TABLE "eval_suite_runs" ADD CONSTRAINT "eval_suite_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_suite_runs" ADD CONSTRAINT "eval_suite_runs_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "eval_suite_runs_agent_created_idx" ON "eval_suite_runs" USING btree ("agent_id","created_at");--> statement-breakpoint
CREATE INDEX "eval_suite_runs_ws_created_idx" ON "eval_suite_runs" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "eval_suite_runs_agent_in_progress_uq" ON "eval_suite_runs" USING btree ("agent_id") WHERE "eval_suite_runs"."status" in ('queued','running');--> statement-breakpoint
ALTER TABLE "eval_cases" ADD CONSTRAINT "eval_cases_source_finding_id_findings_id_fk" FOREIGN KEY ("source_finding_id") REFERENCES "public"."findings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD CONSTRAINT "eval_runs_suite_run_id_eval_suite_runs_id_fk" FOREIGN KEY ("suite_run_id") REFERENCES "public"."eval_suite_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "eval_cases_ws_owner_idx" ON "eval_cases" USING btree ("workspace_id","owner_kind","owner_id");--> statement-breakpoint
CREATE INDEX "eval_cases_source_finding_idx" ON "eval_cases" USING btree ("source_finding_id");--> statement-breakpoint
CREATE UNIQUE INDEX "eval_cases_owner_name_active_uq" ON "eval_cases" USING btree ("owner_kind","owner_id","name") WHERE "eval_cases"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "eval_cases_finding_owner_active_uq" ON "eval_cases" USING btree ("source_finding_id","owner_kind","owner_id") WHERE "eval_cases"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "eval_runs_suite_run_idx" ON "eval_runs" USING btree ("suite_run_id");--> statement-breakpoint
CREATE INDEX "eval_runs_case_ran_at_idx" ON "eval_runs" USING btree ("case_id","ran_at");--> statement-breakpoint
CREATE UNIQUE INDEX "eval_runs_case_single_running_uq" ON "eval_runs" USING btree ("case_id") WHERE "eval_runs"."status" = 'running' and "eval_runs"."suite_run_id" is null;--> statement-breakpoint
ALTER TABLE "eval_cases" ADD CONSTRAINT "eval_cases_case_kind_check" CHECK ("eval_cases"."case_kind" in ('must_find','must_not_flag'));--> statement-breakpoint
ALTER TABLE "eval_cases" ADD CONSTRAINT "eval_cases_source_check" CHECK ("eval_cases"."source" in ('finding','manual'));--> statement-breakpoint
ALTER TABLE "eval_runs" ADD CONSTRAINT "eval_runs_status_check" CHECK ("eval_runs"."status" in ('passed','failed','errored','running'));