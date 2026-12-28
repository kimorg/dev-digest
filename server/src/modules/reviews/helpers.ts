/**
 * Pure helpers for the review service (side-effect free; operate purely on
 * their arguments — no DB / network / `this`).
 */
import type {
  AgentColumn,
  AgentColumnFinding,
  Finding,
  PromptAssembly,
  PromptTokens,
} from '@devdigest/shared';
import type { AgentRunRow, FindingRow, ReviewRow } from '../../db/rows.js';

// reduceReviews + sliceDiff live in @devdigest/reviewer-core (pure engine logic
// shared with the CI runner); re-exported here for backward-compatible imports.
export { reduceReviews, sliceDiff } from '@devdigest/reviewer-core';

export interface ReviewDtoFinding extends Finding {
  review_id: string;
  accepted_at: string | null;
  dismissed_at: string | null;
}

export interface ReviewDto {
  id: string;
  pr_id: string;
  agent_id: string | null;
  run_id: string | null;
  agent_name?: string | null;
  kind: 'summary' | 'review';
  verdict: string | null;
  summary: string | null;
  score: number | null;
  model: string | null;
  grounding?: string | null;
  created_at: string;
  findings: ReviewDtoFinding[];
}

export function findingRowToDto(row: FindingRow): ReviewDtoFinding {
  return {
    id: row.id,
    severity: row.severity as Finding['severity'],
    category: row.category as Finding['category'],
    title: row.title,
    file: row.file,
    start_line: row.startLine,
    end_line: row.endLine,
    rationale: row.rationale,
    suggestion: row.suggestion ?? null,
    confidence: row.confidence,
    kind: (row.kind as Finding['kind']) ?? 'finding',
    trifecta_components: (row.trifectaComponents as Finding['trifecta_components']) ?? null,
    evidence: null,
    review_id: row.reviewId,
    accepted_at: row.acceptedAt?.toISOString() ?? null,
    dismissed_at: row.dismissedAt?.toISOString() ?? null,
  };
}

export function reviewToDto(
  review: ReviewRow,
  findings: FindingRow[],
  agentName?: string | null,
): ReviewDto {
  return {
    id: review.id,
    pr_id: review.prId,
    agent_id: review.agentId,
    run_id: review.runId,
    agent_name: agentName ?? null,
    kind: review.kind as 'summary' | 'review',
    verdict: review.verdict,
    summary: review.summary,
    score: review.score,
    model: review.model,
    created_at: review.createdAt.toISOString(),
    findings: findings.map(findingRowToDto),
  };
}

// taskLine + renderSkillBlock moved to platform/review-task.ts so eval runs
// build the same task text; re-exported for backward-compatible imports.
export { taskLine, renderSkillBlock } from '../../platform/review-task.js';

export function toAgentColumnFinding(row: FindingRow): AgentColumnFinding {
  return {
    id: row.id,
    severity: row.severity as AgentColumnFinding['severity'],
    category: row.category as AgentColumnFinding['category'],
    title: row.title,
    file: row.file,
    start_line: row.startLine,
    end_line: row.endLine,
    confidence: row.confidence,
    rationale: row.rationale,
    suggestion: row.suggestion ?? null,
    state: row.acceptedAt ? 'accepted' : row.dismissedAt ? 'dismissed' : 'pending',
  };
}

/** One column of a multi-agent run: the run, its review (if any) and that review's findings. */
export function toAgentColumn(
  run: AgentRunRow,
  agentName: string | null,
  review: ReviewRow | null,
  findings: FindingRow[],
): AgentColumn {
  return {
    run_id: run.id,
    agent_id: run.agentId,
    agent_name: agentName,
    provider: run.provider,
    model: run.model,
    status: run.status as AgentColumn['status'],
    error: run.error,
    verdict: (review?.verdict ?? null) as AgentColumn['verdict'],
    score: run.score,
    summary: review?.summary ?? null,
    duration_ms: run.durationMs,
    cost_usd: run.costUsd,
    tokens_in: run.tokensIn,
    tokens_out: run.tokensOut,
    findings: findings.map(toAgentColumnFinding),
  };
}

/** Token weight of each prompt slot for the run trace; null = slot absent. */
export function countPromptTokens(
  assembly: PromptAssembly,
  count: (text: string) => number,
): PromptTokens {
  const n = (text: string | null | undefined) => (text ? count(text) : null);
  return {
    system: n(assembly.system),
    skills: n(assembly.skills),
    memory: n(assembly.memory),
    specs: n(assembly.specs),
    callers: n(assembly.callers),
    repo_map: n(assembly.repo_map),
    pr_description: n(assembly.pr_description),
    intent: n(assembly.intent),
    user: n(assembly.user),
  };
}
