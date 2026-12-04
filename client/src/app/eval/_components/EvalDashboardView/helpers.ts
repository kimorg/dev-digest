/* Pure helpers for the Eval Dashboard. */
import type { EvalDashboardAgent, EvalRunAllSkipReason, EvalSuiteRun } from "@devdigest/shared";
import { definedValues } from "@/lib/eval-format";

export interface SkippedAgent {
  agent_id: string;
  reason: EvalRunAllSkipReason;
}

const REASONS: readonly string[] = ["disabled", "no_eval_cases", "eval_run_in_progress", "provider_key_missing"];

/** `details.skipped` of a 422 `no_eligible_agents` error; anything malformed is dropped. */
export function extractSkipped(details: unknown): SkippedAgent[] {
  const raw = (details as { skipped?: unknown } | null | undefined)?.skipped;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (x): x is SkippedAgent =>
      typeof x === "object" && x !== null && typeof x.agent_id === "string" && REASONS.includes(x.reason),
  );
}

/** One line per skipped agent, joined: "Security Reviewer — no eval cases; …". */
export function describeSkipped(
  skipped: readonly SkippedAgent[],
  agents: readonly EvalDashboardAgent[],
  line: (agentName: string, reason: EvalRunAllSkipReason) => string,
): string {
  const names = new Map(agents.map((a) => [a.agent_id, a.agent_name]));
  return skipped.map((x) => line(names.get(x.agent_id) ?? x.agent_id, x.reason)).join("; ");
}

/** The run whose metrics an agent row shows: its latest run when completed, else the last completed one. */
export function shownRun(agent: EvalDashboardAgent): EvalSuiteRun | null {
  return agent.latest_run?.status === "completed" ? agent.latest_run : agent.previous_completed;
}

/** Recall points of an agent row's sparkline (nulls dropped). */
export function recallPoints(agent: EvalDashboardAgent): number[] {
  return definedValues(agent.recall_trend);
}
