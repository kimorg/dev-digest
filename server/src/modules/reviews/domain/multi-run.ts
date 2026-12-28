import type {
  AgentColumn,
  MultiAgentRun,
  MultiAgentRunStatus,
  MultiAgentRunSummary,
  RunRequest,
} from '@devdigest/shared';
import { MAX_MULTI_RUN_AGENTS, MIN_MULTI_RUN_AGENTS } from '../constants.js';
import type { MultiRunListItem, MultiRunSource } from '../types.js';
import { MultiRunRequestError } from './errors.js';
import { buildMatchGroups } from './match-groups.js';

/** Rules of a schema-valid `agentIds` request: exclusivity, then count, then duplicates. */
export function assertMultiRunRequest(body: RunRequest): void {
  const agentIds = body.agentIds ?? [];
  if (body.agentId !== undefined || body.all !== undefined) {
    throw new MultiRunRequestError('invalid_run_request');
  }
  if (agentIds.length < MIN_MULTI_RUN_AGENTS) {
    throw new MultiRunRequestError('multi_run_too_few_agents');
  }
  if (agentIds.length > MAX_MULTI_RUN_AGENTS) {
    throw new MultiRunRequestError('multi_run_too_many_agents');
  }
  if (new Set(agentIds).size !== agentIds.length) {
    throw new MultiRunRequestError('duplicate_agent_ids');
  }
}

/** No columns (all deleted) counts as `failed`. */
export function deriveMultiRunStatus(
  columns: Pick<AgentColumn, 'status'>[],
): MultiAgentRunStatus {
  if (columns.some((c) => c.status === 'running')) return 'running';
  const done = columns.filter((c) => c.status === 'done').length;
  if (done === 0) return 'failed';
  return done === columns.length ? 'done' : 'partial';
}

const sum = (values: (number | null)[]): number =>
  values.reduce<number>((total, v) => total + (v ?? 0), 0);

/**
 * When a multi-run with no running column ended: the stored settle time, or the
 * latest column end when the settle was missed.
 */
export function resolveFinishedAt(
  source: Pick<MultiRunSource, 'finishedAt' | 'columnEnds'>,
): Date | null {
  if (source.finishedAt) return source.finishedAt;
  const ends = (source.columnEnds ?? []).map((end) => end.getTime());
  return ends.length > 0 ? new Date(Math.max(...ends)) : null;
}

export function toMultiAgentRun(source: MultiRunSource): MultiAgentRun {
  const columns = source.columns.map((c) => (c.status === 'done' ? c : { ...c, findings: [] }));
  const status = deriveMultiRunStatus(columns);
  const costs = columns.flatMap((c) => (c.cost_usd === null ? [] : [c.cost_usd]));
  const finishedAt = status === 'running' ? null : resolveFinishedAt(source);
  return {
    id: source.id,
    pr_id: source.prId,
    pr_number: source.prNumber,
    pr_title: source.prTitle,
    ran_at: source.ranAt.toISOString(),
    status,
    agent_count: columns.length,
    elapsed_ms: finishedAt
      ? Math.max(0, Math.round(finishedAt.getTime() - source.ranAt.getTime()))
      : null,
    total_cost_usd: costs.length > 0 ? sum(costs) : null,
    cost_incomplete: columns.some(
      (c) =>
        c.status === 'failed' ||
        c.status === 'cancelled' ||
        (c.status === 'done' && c.cost_usd === null),
    ),
    intent_cost_usd: source.intentCostUsd,
    total_tokens_in: sum(columns.map((c) => c.tokens_in)),
    total_tokens_out: sum(columns.map((c) => c.tokens_out)),
    columns,
    groups: buildMatchGroups(columns),
  };
}

export function toMultiRunSummary(item: MultiRunListItem): MultiAgentRunSummary {
  return {
    id: item.id,
    ran_at: item.ranAt.toISOString(),
    status: deriveMultiRunStatus(item.columnStatuses.map((status) => ({ status }))),
    agent_count: item.columnStatuses.length,
  };
}
