import { z } from 'zod';
import { Verdict, Finding, Severity, FindingCategory } from './findings.js';
import {
  EvalRun,
  EvalOwnerKind,
  Conformance,
  Provider,
  CiFailOn,
  ReviewStrategy,
} from './knowledge.js';

/**
 * A4 — Eval / CI / Compose / Conformance API contracts (L06).
 *
 * These EXTEND the barrel; they do not modify existing contract files. The base
 * `EvalRun`, `EvalCase`, `EvalOwnerKind`, `Conformance` live in `knowledge.ts`;
 * here we add the *API-facing* request/response shapes (records persisted in
 * `eval_runs`, `composed_reviews`, `ci_installations`, `ci_runs`,
 * `conformance_checks`) plus the eval-dashboard aggregate.
 */

// ===========================================================================
// Eval — case input + persisted run record + dashboard
// ===========================================================================

/** Create/update payload for an eval case (id + owner resolved by the route). */
export const EvalCaseInput = z.object({
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  name: z.string().min(1),
  input_diff: z.string().default(''),
  input_files: z.unknown().nullish(),
  input_meta: z.unknown().nullish(),
  expected_output: z.unknown(),
  notes: z.string().nullish(),
});
export type EvalCaseInput = z.infer<typeof EvalCaseInput>;

/** A persisted eval run row (one execution of a case), returned by the API. */
export const EvalRunRecord = z.object({
  id: z.string(),
  case_id: z.string(),
  case_name: z.string().nullish(),
  ran_at: z.string(),
  actual_output: z.unknown(),
  pass: z.boolean().nullable(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
});
export type EvalRunRecord = z.infer<typeof EvalRunRecord>;

/** Result of running a single case: the metrics (EvalRun) + the persisted row id. */
export const EvalRunResult = z.object({
  run_id: z.string(),
  case_id: z.string(),
  result: EvalRun,
});
export type EvalRunResult = z.infer<typeof EvalRunResult>;

/** One point on the dashboard trend (per run, chronological). */
export const EvalTrendPoint = z.object({
  ran_at: z.string(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  strict_precision: z.number().nullable(),
  unexpected_findings: z.number().int(),
  citation_accuracy: z.number().nullable(),
  pass_rate: z.number().nullable(),
  cost_usd: z.number().nullable(),
});
export type EvalTrendPoint = z.infer<typeof EvalTrendPoint>;

/** Aggregate dashboard for an owner (agent/skill) or the whole workspace. */
export const EvalDashboard = z.object({
  owner_kind: EvalOwnerKind.nullable(),
  owner_id: z.string().nullable(),
  cases_total: z.number().int(),
  current: z.object({
    recall: z.number().nullable(),
    precision: z.number().nullable(),
    strict_precision: z.number().nullable(),
    unexpected_findings: z.number().int(),
    citation_accuracy: z.number().nullable(),
    traces_passed: z.number().int(),
    traces_total: z.number().int(),
    cost_usd: z.number().nullable(),
  }),
  delta: z.object({
    recall: z.number(),
    precision: z.number(),
    citation_accuracy: z.number(),
  }),
  trend: z.array(EvalTrendPoint),
  recent_runs: z.array(EvalRunRecord),
  alert: z.string().nullable(),
});
export type EvalDashboard = z.infer<typeof EvalDashboard>;

// ---- SPEC-007 eval pipeline: cases, suite runs, dashboard, compare ----------

export const EvalCaseKind = z.enum(['must_find', 'must_not_flag']);
export type EvalCaseKind = z.infer<typeof EvalCaseKind>;

export const EvalCaseSource = z.enum(['finding', 'manual']);
export type EvalCaseSource = z.infer<typeof EvalCaseSource>;

/** One expected finding location in a case (file + inclusive new-side line range). */
export const EvalExpectation = z
  .object({
    file: z.string().min(1),
    start_line: z.number().int().min(1),
    end_line: z.number().int().min(1),
    severity: Severity.optional(),
    category: FindingCategory.optional(),
    title: z.string().optional(),
  })
  .refine((e) => e.end_line >= e.start_line, {
    message: 'end_line must be >= start_line',
    path: ['end_line'],
  });
export type EvalExpectation = z.infer<typeof EvalExpectation>;

export const EvalCasePrMeta = z.object({
  title: z.string().max(200),
  body: z.string().max(4000),
  pr_number: z.number().int().nullish(),
  author: z.string().nullish(),
});
export type EvalCasePrMeta = z.infer<typeof EvalCasePrMeta>;

export const EvalCaseRecord = z.object({
  id: z.string(),
  agent_id: z.string(),
  name: z.string(),
  case_kind: EvalCaseKind,
  source: EvalCaseSource,
  source_finding_id: z.string().nullable(),
  input_diff: z.string(),
  input_meta: EvalCasePrMeta,
  expected_output: z.array(EvalExpectation),
  created_at: z.string(),
  updated_at: z.string(),
});
export type EvalCaseRecord = z.infer<typeof EvalCaseRecord>;

/** Create / edit payload of a hand-authored case. */
export const EvalCaseUpsertInput = z.object({
  name: z.string().min(1).max(200),
  case_kind: EvalCaseKind,
  input_diff: z.string(),
  input_meta: EvalCasePrMeta,
  expected_output: z.array(EvalExpectation),
});
export type EvalCaseUpsertInput = z.infer<typeof EvalCaseUpsertInput>;

/** Dry run of unsaved modal content (nothing is stored). */
export const EvalCaseDryRunInput = z.object({
  case_kind: EvalCaseKind,
  input_diff: z.string(),
  input_meta: EvalCasePrMeta,
  expected_output: z.array(EvalExpectation),
});
export type EvalCaseDryRunInput = z.infer<typeof EvalCaseDryRunInput>;

export const EvalCaseResultStatus = z.enum(['passed', 'failed', 'errored', 'running']);
export type EvalCaseResultStatus = z.infer<typeof EvalCaseResultStatus>;

export const EvalCaseResult = z.object({
  id: z.string(),
  case_id: z.string(),
  case_name: z.string(),
  status: EvalCaseResultStatus,
  source: z.enum(['suite', 'single']),
  agent_version: z.number().int().nullable(),
  suite_run_id: z.string().nullable(),
  expected_count: z.number().int().nullable(),
  kept: z.array(Finding),
  dropped_count: z.number().int().nullable(),
  matched: z.number().int().nullable(),
  fp: z.number().int().nullable(),
  unexpected: z.number().int().nullable(),
  error: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  ran_at: z.string(),
});
export type EvalCaseResult = z.infer<typeof EvalCaseResult>;

/** A case plus its latest result of any kind (suite or single). */
export const EvalCaseListItem = EvalCaseRecord.extend({
  latest_result: EvalCaseResult.nullable(),
});
export type EvalCaseListItem = z.infer<typeof EvalCaseListItem>;

export const EvalSuiteRunStatus = z.enum(['queued', 'running', 'completed', 'failed']);
export type EvalSuiteRunStatus = z.infer<typeof EvalSuiteRunStatus>;

export const EvalSuiteRunTrigger = z.enum(['agent', 'run_all']);
export type EvalSuiteRunTrigger = z.infer<typeof EvalSuiteRunTrigger>;

export const EvalSuiteRun = z.object({
  id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
  agent_version: z.number().int(),
  status: EvalSuiteRunStatus,
  trigger: EvalSuiteRunTrigger,
  queue_ahead: z.number().int(),
  cases_total: z.number().int(),
  cases_done: z.number().int(),
  cases_passed: z.number().int(),
  cases_errored: z.number().int(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  strict_precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  false_positives: z.number().int(),
  unexpected_findings: z.number().int(),
  expected_total: z.number().int(),
  matched_total: z.number().int(),
  kept_total: z.number().int(),
  dropped_total: z.number().int(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().nullable(),
  config_hash: z.string(),
  created_at: z.string(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  last_progress_at: z.string().nullable(),
  error: z.string().nullable(),
});
export type EvalSuiteRun = z.infer<typeof EvalSuiteRun>;

export const EvalSuiteRunDetail = EvalSuiteRun.extend({
  case_results: z.array(EvalCaseResult),
});
export type EvalSuiteRunDetail = z.infer<typeof EvalSuiteRunDetail>;

export const EvalSuiteRunStarted = z.object({
  id: z.string(),
  status: EvalSuiteRunStatus,
  cases_total: z.number().int(),
});
export type EvalSuiteRunStarted = z.infer<typeof EvalSuiteRunStarted>;

export const EvalCaseRunStarted = z.object({ result_id: z.string() });
export type EvalCaseRunStarted = z.infer<typeof EvalCaseRunStarted>;

export const EvalRunAllSkipReason = z.enum([
  'disabled',
  'no_eval_cases',
  'eval_run_in_progress',
  'provider_key_missing',
]);
export type EvalRunAllSkipReason = z.infer<typeof EvalRunAllSkipReason>;

export const EvalRunAllResult = z.object({
  started: z.array(EvalSuiteRunStarted.extend({ agent_id: z.string() })),
  skipped: z.array(z.object({ agent_id: z.string(), reason: EvalRunAllSkipReason })),
});
export type EvalRunAllResult = z.infer<typeof EvalRunAllResult>;

/** Per-agent history: runs (newest first), trend, and the two latest completed runs for tiles. */
export const EvalAgentRunsView = z.object({
  agent_id: z.string(),
  active_cases: z.number().int(),
  runs: z.array(EvalSuiteRun),
  trend: z.array(EvalTrendPoint),
  latest_completed: EvalSuiteRun.nullable(),
  previous_completed: EvalSuiteRun.nullable(),
});
export type EvalAgentRunsView = z.infer<typeof EvalAgentRunsView>;

export const EvalDashboardAgent = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  provider: Provider,
  model: z.string(),
  strategy: ReviewStrategy,
  enabled: z.boolean(),
  active_cases: z.number().int(),
  latest_run: EvalSuiteRun.nullable(),
  previous_completed: EvalSuiteRun.nullable(),
  recall_trend: z.array(z.number().nullable()),
});
export type EvalDashboardAgent = z.infer<typeof EvalDashboardAgent>;

export const EvalDashboardView = z.object({
  agents: z.array(EvalDashboardAgent),
  recent_runs: z.array(EvalSuiteRun),
});
export type EvalDashboardView = z.infer<typeof EvalDashboardView>;

export const EvalCompareMetrics = z.object({
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  strict_precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  unexpected_findings: z.number().int(),
  cost_usd: z.number().nullable(),
});
export type EvalCompareMetrics = z.infer<typeof EvalCompareMetrics>;

export const EvalPromptDiffLine = z.object({
  kind: z.enum(['same', 'added', 'removed']),
  text: z.string(),
});
export type EvalPromptDiffLine = z.infer<typeof EvalPromptDiffLine>;

export const EvalCompareResult = z.object({
  base: EvalSuiteRun,
  head: EvalSuiteRun,
  common_cases: z.number().int(),
  only_in_base: z.number().int(),
  only_in_head: z.number().int(),
  changed_cases: z.number().int(),
  base_metrics: EvalCompareMetrics,
  head_metrics: EvalCompareMetrics,
  newly_failing: z.array(z.string()),
  newly_passing: z.array(z.string()),
  prompt_diff: z.array(EvalPromptDiffLine),
  skills_changes: z.object({
    added: z.array(z.string()),
    removed: z.array(z.string()),
    body_changed: z.array(z.string()),
  }),
  model_change: z
    .object({
      from: z.object({ provider: Provider, model: z.string() }),
      to: z.object({ provider: Provider, model: z.string() }),
    })
    .nullable(),
  same_config: z.boolean(),
});
export type EvalCompareResult = z.infer<typeof EvalCompareResult>;

// ===========================================================================
// Compose Review
// ===========================================================================

export const ComposeReviewInput = z.object({
  /** Finding ids to fold into the draft (optional — body may be hand-written). */
  finding_ids: z.array(z.string()).default([]),
  /** Editable markdown body. If omitted, the server composes one from findings. */
  body: z.string().nullish(),
  verdict: Verdict.default('comment'),
  /** When true, attach selected findings as inline comments (path+line+body). */
  inline_comments: z.boolean().default(false),
});
export type ComposeReviewInput = z.infer<typeof ComposeReviewInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type ComposeReviewInputBody = z.input<typeof ComposeReviewInput>;

/** A persisted composed review (mirrors the `composed_reviews` row). */
export const ComposedReview = z.object({
  id: z.string(),
  pr_id: z.string(),
  body: z.string(),
  verdict: Verdict.nullable(),
  posted_at: z.string().nullable(),
  github_review_id: z.string().nullable(),
});
export type ComposedReview = z.infer<typeof ComposedReview>;

/** A preview (no GitHub side-effect) of what would be posted. */
export const ComposeReviewPreview = z.object({
  body: z.string(),
  verdict: Verdict,
  inline_comments: z.array(
    z.object({ path: z.string(), line: z.number().int(), body: z.string() }),
  ),
});
export type ComposeReviewPreview = z.infer<typeof ComposeReviewPreview>;

// ===========================================================================
// Export-to-CI + CI Runs
// ===========================================================================

export const CiTarget = z.enum(['gha', 'circle', 'jenkins', 'cli']);
export type CiTarget = z.infer<typeof CiTarget>;

/** One generated file in the CI bundle (path + editable contents). */
export const CiFile = z.object({
  path: z.string(),
  contents: z.string(),
  editable: z.boolean().default(true),
});
export type CiFile = z.infer<typeof CiFile>;

/**
 * AgentManifest — the agent contract shared by the studio and the CI runner.
 *
 * The studio (`CiService.agentYaml`) WRITES this shape to
 * `.devdigest/agents/<slug>.yaml`; the agent-runner READS it. Keeping one Zod
 * schema for both ends guarantees the formats never drift. `skills` are slugs
 * resolved to `.devdigest/skills/<slug>.md`.
 */
export const AgentManifest = z.object({
  name: z.string().min(1),
  provider: Provider.default('openrouter'),
  model: z.string().min(1),
  system_prompt: z.string(),
  // Tolerate both a missing key and an explicit `null` (YAML `skills:` with no
  // value parses to null, which `.default([])` does NOT catch) — normalize both
  // to an empty array so manifests without skills validate cleanly.
  skills: z
    .array(z.string())
    .nullish()
    .transform((v) => v ?? []),
  strategy: z.enum(['auto', 'single-pass', 'map-reduce']).default('auto'),
  // CI gate policy (see CiFailOn) — when the posted review should BLOCK
  // (REQUEST_CHANGES + fail the check) vs just comment. Default: block on critical.
  ci_fail_on: CiFailOn.default('critical'),
});
export type AgentManifest = z.infer<typeof AgentManifest>;
/** Caller-facing input type — `.default()` fields stay optional. */
export type AgentManifestInput = z.input<typeof AgentManifest>;

/** Request body for `POST /agents/:id/export-ci`. */
export const CiExportInput = z.object({
  repo: z.string().min(1), // "owner/name"
  target: CiTarget.default('gha'),
  /** "open_pr" opens a PR with the files; "files" just returns/persists them. */
  action: z.enum(['open_pr', 'files']).default('open_pr'),
  post_as: z.enum(['github_review', 'pr_comment', 'none']).default('github_review'),
  triggers: z.array(z.string()).default(['opened', 'synchronize', 'reopened']),
  base: z.string().default('main'),
});
export type CiExportInput = z.infer<typeof CiExportInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type CiExportInputBody = z.input<typeof CiExportInput>;

/** A persisted CI installation (mirrors `ci_installations`). */
export const CiInstallation = z.object({
  id: z.string(),
  agent_id: z.string(),
  repo: z.string(),
  target_type: CiTarget,
  installed_at: z.string(),
});
export type CiInstallation = z.infer<typeof CiInstallation>;

/** Response of `POST /agents/:id/export-ci`. */
export const CiExport = z.object({
  installation: CiInstallation,
  files: z.array(CiFile),
  pr_url: z.string().nullable(),
});
export type CiExport = z.infer<typeof CiExport>;

export const CiRunStatus = z.enum(['succeeded', 'failed', 'no_findings', 'running']);
export type CiRunStatus = z.infer<typeof CiRunStatus>;

/** A CI run row (mirrors `ci_runs`) — ingested from GitHub Actions artifacts. */
export const CiRun = z.object({
  id: z.string(),
  ci_installation_id: z.string().nullable(),
  pr_number: z.number().int().nullable(),
  ran_at: z.string().nullable(),
  status: z.string().nullable(),
  findings_count: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  github_url: z.string().nullable(),
  source: z.string().nullable(),
  agent: z.string().nullish(),
  duration_s: z.number().nullish(),
});
export type CiRun = z.infer<typeof CiRun>;

/**
 * The artifact shape uploaded by the CI action (`devdigest-result.json`).
 * Ingested back on refresh to populate `ci_runs` (L06).
 */
export const CiResultArtifact = z.object({
  findings_count: z.number().int(),
  critical: z.number().int().nullish(),
  warning: z.number().int().nullish(),
  suggestion: z.number().int().nullish(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().nullish(),
  agent: z.string(),
  version: z.string().nullish(),
  pr_number: z.number().int().nullish(),
});
export type CiResultArtifact = z.infer<typeof CiResultArtifact>;

// ===========================================================================
// Conformance (PRD ↔ PR) — API record (the analysis shape is `Conformance`)
// ===========================================================================

/** Request body for `POST /pulls/:id/conformance`. */
export const ConformanceInput = z.object({
  /** Spec path/id to compare against; if omitted, the first available spec. */
  spec: z.string().nullish(),
  provider: z.enum(['openai', 'anthropic', 'openrouter']).nullish(),
  model: z.string().nullish(),
});
export type ConformanceInput = z.infer<typeof ConformanceInput>;

/** A persisted conformance check (mirrors `conformance_checks` + the report). */
export const ConformanceReport = z.object({
  id: z.string(),
  pr_id: z.string(),
  report: Conformance,
});
export type ConformanceReport = z.infer<typeof ConformanceReport>;

// ===========================================================================
// Hooks (Secret-Leak + Phantom-API detectors) — emit grounding-exempt findings
// ===========================================================================

export const HookKind = z.enum(['secret_leak', 'phantom']);
export type HookKind = z.infer<typeof HookKind>;

/** Result of running the built-in detectors over a PR. */
export const HookScanResult = z.object({
  pr_id: z.string(),
  review_id: z.string().nullable(),
  findings: z.array(Finding),
});
export type HookScanResult = z.infer<typeof HookScanResult>;
