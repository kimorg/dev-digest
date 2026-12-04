/**
 * Pure helpers of the evals module: row → DTO mappers, hashes, the config snapshot.
 */
import { createHash, randomUUID } from 'node:crypto';
import type {
  EvalCasePrMeta,
  EvalCaseRecord,
  EvalCaseResult,
  EvalExpectation,
  EvalSuiteRun,
  EvalTrendPoint,
  Finding,
} from '@devdigest/shared';
import type { EvalCaseRow, EvalRunRow, EvalSuiteRunRow } from '../../db/rows.js';
import type { AgentSource } from './ports.js';
import type { EvalCaseContent, EvalSnapshot, EvalSnapshotSkill } from './types.js';

/** JSON with object keys sorted at every depth, so equal values hash equally. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Hash of what a case feeds the model and is scored against (the name is not part of it). */
export function caseContentHash(c: EvalCaseContent): string {
  return sha256(
    canonicalJson({
      case_kind: c.case_kind,
      input_diff: c.input_diff,
      input_meta: c.input_meta,
      expected_output: c.expected_output,
    }),
  );
}

export function configHash(snapshot: unknown): string {
  return sha256(canonicalJson(snapshot));
}

/** The agent config a run is executed with. Only the listed fields: never keys. */
export function buildConfigSnapshot(
  agent: Pick<AgentSource, 'provider' | 'model' | 'systemPrompt' | 'outputSchema' | 'strategy'>,
  skills: EvalSnapshotSkill[],
): EvalSnapshot {
  return {
    provider: agent.provider,
    model: agent.model,
    system_prompt: agent.systemPrompt,
    output_schema: agent.outputSchema ?? null,
    strategy: agent.strategy,
    skills: skills.map((s) => ({
      name: s.name,
      description: s.description,
      version: s.version,
      body: s.body,
    })),
  };
}

export function newId(): string {
  return randomUUID();
}

export function truncate(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

/** Name of the unique constraint a Postgres error violated, or null when it is another error. */
export function uniqueViolationOf(err: unknown): string | null {
  const e = err as {
    code?: unknown;
    constraint_name?: unknown;
    cause?: { code?: unknown; constraint_name?: unknown };
  } | null;
  const code = e?.code ?? e?.cause?.code;
  if (code !== '23505') return null;
  const name = e?.constraint_name ?? e?.cause?.constraint_name;
  return typeof name === 'string' ? name : '';
}

const EMPTY_META: EvalCasePrMeta = { title: '', body: '' };

export function toCaseRecord(row: EvalCaseRow): EvalCaseRecord {
  return {
    id: row.id,
    agent_id: row.ownerId,
    name: row.name,
    case_kind: row.caseKind,
    source: row.source,
    source_finding_id: row.sourceFindingId ?? null,
    input_diff: row.inputDiff ?? '',
    input_meta: (row.inputMeta as EvalCasePrMeta | null) ?? EMPTY_META,
    expected_output: Array.isArray(row.expectedOutput)
      ? (row.expectedOutput as EvalExpectation[])
      : [],
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export function toCaseResult(row: EvalRunRow, caseName: string): EvalCaseResult {
  return {
    id: row.id,
    case_id: row.caseId,
    case_name: caseName,
    status: row.status,
    source: row.suiteRunId ? 'suite' : 'single',
    agent_version: row.agentVersion ?? null,
    suite_run_id: row.suiteRunId ?? null,
    expected_count: row.expectedCount ?? null,
    kept: Array.isArray(row.actualOutput) ? (row.actualOutput as Finding[]) : [],
    dropped_count: row.droppedCount ?? null,
    matched: row.matched ?? null,
    fp: row.falsePositives ?? null,
    unexpected: row.unexpected ?? null,
    error: row.error ?? null,
    duration_ms: row.durationMs ?? null,
    cost_usd: row.costUsd ?? null,
    ran_at: row.ranAt.toISOString(),
  };
}

export function toSuiteRun(
  row: EvalSuiteRunRow,
  agentName: string,
  queueAhead: number,
): EvalSuiteRun {
  return {
    id: row.id,
    agent_id: row.agentId,
    agent_name: agentName,
    agent_version: row.agentVersion,
    status: row.status,
    trigger: row.trigger,
    queue_ahead: queueAhead,
    cases_total: row.casesTotal,
    cases_done: row.casesDone,
    cases_passed: row.casesPassed,
    cases_errored: row.casesErrored,
    recall: row.recall ?? null,
    precision: row.precision ?? null,
    strict_precision: row.strictPrecision ?? null,
    citation_accuracy: row.citationAccuracy ?? null,
    false_positives: row.falsePositives,
    unexpected_findings: row.unexpectedFindings,
    expected_total: row.expectedTotal,
    matched_total: row.matchedTotal,
    kept_total: row.keptTotal,
    dropped_total: row.droppedTotal,
    cost_usd: row.costUsd ?? null,
    duration_ms: row.durationMs ?? null,
    config_hash: configHash(row.configSnapshot),
    created_at: row.createdAt.toISOString(),
    started_at: row.startedAt?.toISOString() ?? null,
    finished_at: row.finishedAt?.toISOString() ?? null,
    last_progress_at: row.lastProgressAt?.toISOString() ?? null,
    error: row.error ?? null,
  };
}

/** One trend point of a completed run. `pass_rate` is passed cases over all cases of the run. */
export function toTrendPoint(run: EvalSuiteRun): EvalTrendPoint {
  return {
    ran_at: run.finished_at ?? run.created_at,
    recall: run.recall,
    precision: run.precision,
    strict_precision: run.strict_precision,
    unexpected_findings: run.unexpected_findings,
    citation_accuracy: run.citation_accuracy,
    pass_rate: run.cases_total > 0 ? run.cases_passed / run.cases_total : null,
    cost_usd: run.cost_usd,
  };
}
