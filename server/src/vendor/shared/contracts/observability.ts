import { z } from 'zod';
import { FindingCategory, Severity, Verdict } from './findings.js';

/**
 * A5 — Observability / Multi-agent contracts (L07).
 *
 * These are NEW contracts (A5 owns this file; the barrel re-exports it). They
 * sit alongside A2's `review-api.ts`:
 *   - MultiAgentRun        the response of GET /multi-agent-runs/:id
 *   - MultiAgentRunSummary one item of GET /pulls/:id/multi-agent-runs
 *   - AgentColumn          one agent's column in the multi-agent view
 *   - MatchGroup / MatchGroupTake  findings grouped by code location
 *   - AgentStats          per-agent quality aggregates (GET /agents/:id/stats)
 *   - CuratorResult        the cross-session memory curator outcome
 *
 * The single-document run trace itself stays in `contracts/trace.ts` (RunTrace).
 */

// ---------------------------------------------------------------------------
// Multi-Agent Review
// ---------------------------------------------------------------------------

export const AgentColumnStatus = z.enum(['running', 'done', 'failed', 'cancelled']);
export type AgentColumnStatus = z.infer<typeof AgentColumnStatus>;

/** Derived from the columns; `partial` = some done, some failed or cancelled. */
export const MultiAgentRunStatus = z.enum(['running', 'done', 'partial', 'failed']);
export type MultiAgentRunStatus = z.infer<typeof MultiAgentRunStatus>;

export const AgentColumnFindingState = z.enum(['pending', 'accepted', 'dismissed']);
export type AgentColumnFindingState = z.infer<typeof AgentColumnFindingState>;

/** A finding as surfaced in a multi-agent column (subset of FindingRecord). */
export const AgentColumnFinding = z.object({
  id: z.string(),
  severity: Severity,
  category: FindingCategory,
  title: z.string(),
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  confidence: z.number(),
  rationale: z.string(),
  suggestion: z.string().nullable(),
  state: AgentColumnFindingState,
});
export type AgentColumnFinding = z.infer<typeof AgentColumnFinding>;

/** One agent's result column in the multi-agent review. */
export const AgentColumn = z.object({
  run_id: z.string(),
  /** null when the agent was deleted. */
  agent_id: z.string().nullable(),
  /** null when the agent was deleted and the trace holds no name. */
  agent_name: z.string().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  status: AgentColumnStatus,
  error: z.string().nullable(),
  verdict: Verdict.nullable(),
  score: z.number().int().nullable(),
  summary: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  findings: z.array(AgentColumnFinding),
});
export type AgentColumn = z.infer<typeof AgentColumn>;

export const MatchGroupTakeState = z.enum(['flagged', 'did_not_flag', 'did_not_run', 'pending']);
export type MatchGroupTakeState = z.infer<typeof MatchGroupTakeState>;

/** One agent's stance on a match group's location. */
export const MatchGroupTake = z.object({
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  state: MatchGroupTakeState,
  severity: Severity.nullable(),
  note: z.string().nullable(),
});
export type MatchGroupTake = z.infer<typeof MatchGroupTake>;

/** An original finding that belongs to a match group. */
export const MatchGroupFinding = z.object({
  finding_id: z.string(),
  agent_name: z.string().nullable(),
  severity: Severity,
  title: z.string(),
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
});
export type MatchGroupFinding = z.infer<typeof MatchGroupFinding>;

/**
 * Findings of different agents on overlapping lines of one file.
 * Computed from persisted findings; not stored.
 */
export const MatchGroup = z.object({
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  title: z.string(),
  is_conflict: z.boolean(),
  takes: z.array(MatchGroupTake),
  findings: z.array(MatchGroupFinding),
});
export type MatchGroup = z.infer<typeof MatchGroup>;

/** Response of GET /multi-agent-runs/:id. */
export const MultiAgentRun = z.object({
  id: z.string(),
  pr_id: z.string(),
  pr_number: z.number().int(),
  pr_title: z.string(),
  ran_at: z.string(),
  status: MultiAgentRunStatus,
  agent_count: z.number().int(),
  /** null while the run is still running. */
  elapsed_ms: z.number().int().nullable(),
  total_cost_usd: z.number().nullable(),
  /** true when any column failed or was cancelled, so the cost sum is partial. */
  cost_incomplete: z.boolean(),
  /** 0 when the stored intent was reused; null when unknown. */
  intent_cost_usd: z.number().nullable(),
  total_tokens_in: z.number().int(),
  total_tokens_out: z.number().int(),
  columns: z.array(AgentColumn),
  groups: z.array(MatchGroup),
});
export type MultiAgentRun = z.infer<typeof MultiAgentRun>;

/** One item of GET /pulls/:id/multi-agent-runs. */
export const MultiAgentRunSummary = z.object({
  id: z.string(),
  ran_at: z.string(),
  status: MultiAgentRunStatus,
  agent_count: z.number().int(),
});
export type MultiAgentRunSummary = z.infer<typeof MultiAgentRunSummary>;

// ---------------------------------------------------------------------------
// Per-agent Stats (GET /agents/:id/stats)
// ---------------------------------------------------------------------------

/** A single (date, value) point for a sparkline/trend. */
export const StatPoint = z.object({ label: z.string(), value: z.number() });
export type StatPoint = z.infer<typeof StatPoint>;

export const AgentStats = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  runs: z.number().int(),
  findings_total: z.number().int(),
  /** accept-rate is the headline quality signal. 0..1 over acted findings. */
  accepted: z.number().int(),
  dismissed: z.number().int(),
  pending: z.number().int(),
  accept_rate: z.number().nullable(),
  dismiss_rate: z.number().nullable(),
  avg_findings_per_run: z.number().nullable(),
  total_cost_usd: z.number().nullable(),
  avg_cost_usd: z.number().nullable(),
  avg_latency_ms: z.number().nullable(),
  findings_by_severity: z.object({
    CRITICAL: z.number().int(),
    WARNING: z.number().int(),
    SUGGESTION: z.number().int(),
  }),
  /** recent runs for a small trend chart (oldest→newest). */
  trend: z.array(StatPoint),
});
export type AgentStats = z.infer<typeof AgentStats>;

// ---------------------------------------------------------------------------
// Cross-session memory curator
// ---------------------------------------------------------------------------

/** A merge the curator performed (or would perform in dry-run). */
export const CuratorMerge = z.object({
  kept_id: z.string(),
  merged_ids: z.array(z.string()),
  content: z.string(),
  similarity: z.number(),
});
export type CuratorMerge = z.infer<typeof CuratorMerge>;

export const CuratorResult = z.object({
  scanned: z.number().int(),
  merges: z.array(CuratorMerge),
  removed: z.number().int(),
  dry_run: z.boolean(),
});
export type CuratorResult = z.infer<typeof CuratorResult>;
