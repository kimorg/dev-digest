/* Fixtures for the eval-pipeline (SPEC-007) component tests. Plain objects typed by the shared contracts. */
import type {
  EvalCaseListItem,
  EvalCaseResult,
  EvalCompareResult,
  EvalSuiteRun,
} from "@devdigest/shared";

export function makeRun(over: Partial<EvalSuiteRun> = {}): EvalSuiteRun {
  return {
    id: "run1",
    agent_id: "a1",
    agent_name: "Security Reviewer",
    agent_version: 1,
    status: "completed",
    trigger: "agent",
    queue_ahead: 0,
    cases_total: 5,
    cases_done: 5,
    cases_passed: 4,
    cases_errored: 0,
    recall: 0.8,
    precision: 0.9,
    strict_precision: 0.7,
    citation_accuracy: 0.95,
    false_positives: 1,
    unexpected_findings: 2,
    expected_total: 10,
    matched_total: 8,
    kept_total: 10,
    dropped_total: 1,
    cost_usd: 0.0123,
    duration_ms: 42000,
    config_hash: "h1",
    created_at: "2026-11-01T10:00:00.000Z",
    started_at: "2026-11-01T10:00:01.000Z",
    finished_at: "2026-11-01T10:01:00.000Z",
    last_progress_at: "2026-11-01T10:01:00.000Z",
    error: null,
    ...over,
  };
}

export function makeResult(over: Partial<EvalCaseResult> = {}): EvalCaseResult {
  return {
    id: "res1",
    case_id: "c1",
    case_name: "stripe-key-leak",
    status: "passed",
    source: "suite",
    agent_version: 3,
    suite_run_id: "run1",
    expected_count: 1,
    kept: [],
    dropped_count: 0,
    matched: 1,
    fp: 0,
    unexpected: 0,
    error: null,
    duration_ms: 1500,
    cost_usd: 0.002,
    ran_at: "2026-11-01T10:00:00.000Z",
    ...over,
  };
}

export const DIFF = [
  "diff --git a/src/config.ts b/src/config.ts",
  "--- a/src/config.ts",
  "+++ b/src/config.ts",
  "@@ -10,2 +10,3 @@",
  " const a = 1;",
  "-const old = 2;",
  "+const key = 'sk_live_x';",
  "+const b = 3;",
  "",
].join("\n");

export function makeCase(over: Partial<EvalCaseListItem> = {}): EvalCaseListItem {
  return {
    id: "c1",
    agent_id: "a1",
    name: "stripe-key-leak",
    case_kind: "must_find",
    source: "manual",
    source_finding_id: null,
    input_diff: DIFF,
    input_meta: { title: "Add stripe", body: "Adds stripe" },
    expected_output: [
      { file: "src/config.ts", start_line: 11, end_line: 11, severity: "CRITICAL", category: "security", title: "Key" },
    ],
    created_at: "2026-11-01T10:00:00.000Z",
    updated_at: "2026-11-01T10:00:00.000Z",
    latest_result: null,
    ...over,
  };
}

export function makeCompare(over: Partial<EvalCompareResult> = {}): EvalCompareResult {
  const base = makeRun({ id: "rb", agent_version: 6 });
  const head = makeRun({ id: "rh", agent_version: 7, config_hash: "h2" });
  return {
    base,
    head,
    common_cases: 5,
    only_in_base: 0,
    only_in_head: 0,
    changed_cases: 0,
    base_metrics: {
      recall: 0.8,
      precision: 0.9,
      strict_precision: 0.7,
      citation_accuracy: 0.95,
      unexpected_findings: 2,
      cost_usd: 0.01,
    },
    head_metrics: {
      recall: 0.85,
      precision: 0.88,
      strict_precision: 0.6,
      citation_accuracy: 0.95,
      unexpected_findings: 3,
      cost_usd: 0.02,
    },
    newly_failing: ["no-secret-in-logs"],
    newly_passing: ["sql-injection"],
    prompt_diff: [
      { kind: "same", text: "You are a security reviewer." },
      { kind: "removed", text: "Be concise." },
      { kind: "added", text: "Report every issue." },
    ],
    skills_changes: { added: [], removed: [], body_changed: [] },
    model_change: null,
    same_config: false,
    ...over,
  };
}
