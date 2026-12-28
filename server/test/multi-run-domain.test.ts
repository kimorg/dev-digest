import { describe, it, expect } from 'vitest';
import type { AgentColumn, RunRequest } from '@devdigest/shared';
import {
  assertMultiRunRequest,
  deriveMultiRunStatus,
  resolveFinishedAt,
  toMultiAgentRun,
} from '../src/modules/reviews/domain/multi-run.js';
import type { MultiRunSource } from '../src/modules/reviews/types.js';

/** SPEC-008 multi-run rules: AC-3…AC-6, AC-27…AC-30, EC-1, EC-18, EC-22, NFR-10. */

type Status = AgentColumn['status'];

function column(status: Status, over: Partial<AgentColumn> = {}): AgentColumn {
  const done = status === 'done';
  return {
    run_id: `run-${status}`,
    agent_id: 'agent',
    agent_name: 'Agent',
    provider: 'openai',
    model: 'gpt-4.1',
    status,
    error: null,
    verdict: null,
    score: null,
    summary: null,
    duration_ms: 1000,
    cost_usd: done ? 0.002 : null,
    tokens_in: done ? 100 : 0,
    tokens_out: done ? 40 : 0,
    findings: [
      {
        id: 'f1',
        severity: 'WARNING',
        category: 'bug',
        title: 't',
        file: 'src/a.ts',
        start_line: 1,
        end_line: 1,
        confidence: 0.5,
        rationale: 'r',
        suggestion: null,
        state: 'pending',
      },
    ],
    ...over,
  };
}

const RAN_AT = new Date('2026-12-01T10:00:00.000Z');

function source(columns: AgentColumn[], over: Partial<MultiRunSource> = {}): MultiRunSource {
  return {
    id: 'm1',
    prId: 'pr1',
    prNumber: 482,
    prTitle: 'Add rate limiting',
    ranAt: RAN_AT,
    finishedAt: new Date(RAN_AT.getTime() + 12_345),
    intentCostUsd: 0,
    columns,
    ...over,
  };
}

describe('deriveMultiRunStatus (AC-27)', () => {
  it.each<[Status[], string]>([
    [['done', 'running', 'failed'], 'running'],
    [['done', 'done'], 'done'],
    [['done', 'failed'], 'partial'],
    [['done', 'cancelled'], 'partial'],
    [['failed', 'failed'], 'failed'], // EC-1
    [['cancelled', 'cancelled'], 'failed'], // EC-22
    [[], 'failed'],
  ])('columns %j → %s', (statuses, expected) => {
    expect(deriveMultiRunStatus(statuses.map((status) => ({ status })))).toBe(expected);
  });
});

describe('toMultiAgentRun', () => {
  it('reports the elapsed time from creation to the last terminal column (AC-28)', () => {
    const run = toMultiAgentRun(source([column('done'), column('done')]));
    expect(run.elapsed_ms).toBe(12_345);
    expect(run).toMatchObject({ pr_number: 482, agent_count: 2, ran_at: RAN_AT.toISOString() });
  });

  it('has no elapsed time while a column is running (AC-28)', () => {
    const run = toMultiAgentRun(source([column('done'), column('running')]));
    expect(run.status).toBe('running');
    expect(run.elapsed_ms).toBeNull();
    // A running column is not terminal, so its unknown cost does not mark the sum incomplete.
    expect(run.cost_incomplete).toBe(false);
  });

  it('sums the known costs and tokens; complete when every terminal column has a cost (AC-29)', () => {
    const run = toMultiAgentRun(source([column('done'), column('done', { cost_usd: 0.003 })]));
    expect(run.total_cost_usd).toBeCloseTo(0.005);
    expect(run.cost_incomplete).toBe(false);
    expect(run.total_tokens_in).toBe(200);
    expect(run.total_tokens_out).toBe(80);
  });

  it.each<[string, AgentColumn]>([
    ['failed', column('failed')],
    ['cancelled', column('cancelled')],
    ['done with an unknown price', column('done', { cost_usd: null })],
  ])('marks the cost incomplete for a %s column and still sums the known ones (AC-29, EC-18)', (_name, other) => {
    const run = toMultiAgentRun(source([column('done'), other]));
    expect(run.total_cost_usd).toBeCloseTo(0.002);
    expect(run.cost_incomplete).toBe(true);
  });

  it('has no total cost when no column cost is known (AC-29, AC-71)', () => {
    const run = toMultiAgentRun(source([column('failed'), column('cancelled')]));
    expect(run.total_cost_usd).toBeNull();
    expect(run.cost_incomplete).toBe(true);
  });

  it.each([0, 0.0042, null])('passes the intent cost %s through unchanged (AC-30)', (intentCostUsd) => {
    const run = toMultiAgentRun(source([column('done')], { intentCostUsd }));
    expect(run.intent_cost_usd).toBe(intentCostUsd);
  });

  it('shows findings only for done columns (AC-20)', () => {
    const run = toMultiAgentRun(
      source([column('done'), column('cancelled'), column('failed'), column('running')]),
    );
    expect(run.columns.map((c) => c.findings.length)).toEqual([1, 0, 0, 0]);
  });
});

describe('end of a multi-run (AC-28, AC-129)', () => {
  const at = (ms: number) => new Date(RAN_AT.getTime() + ms);

  it('takes the stored settle time over the column ends', () => {
    expect(resolveFinishedAt({ finishedAt: at(5_000), columnEnds: [at(9_000)] })).toEqual(at(5_000));
  });

  it('falls back to the latest column end when the settle was missed', () => {
    const missed = source([column('done'), column('failed')], {
      finishedAt: null,
      columnEnds: [at(30_000), at(20_000)],
    });
    expect(resolveFinishedAt(missed)).toEqual(at(30_000));
    expect(toMultiAgentRun(missed).elapsed_ms).toBe(30_000);
  });

  it('has no elapsed time while a column is running, whatever the other columns ended at', () => {
    const active = source([column('done'), column('running')], {
      finishedAt: null,
      columnEnds: [at(20_000)],
    });
    expect(toMultiAgentRun(active).elapsed_ms).toBeNull();
  });

  it.each<[string, Date[] | undefined]>([
    ['an empty list of column ends', []],
    ['no column ends at all', undefined],
  ])('is unknown with %s', (_name, columnEnds) => {
    const unknown = source([column('done')], { finishedAt: null, columnEnds });
    expect(resolveFinishedAt(unknown)).toBeNull();
    expect(toMultiAgentRun(unknown).elapsed_ms).toBeNull();
  });
});

describe('assertMultiRunRequest (AC-3…AC-6)', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `id-${i}`);
  const codeOf = (body: RunRequest) => {
    try {
      assertMultiRunRequest(body);
      return 'accepted';
    } catch (err) {
      const e = err as { code: string; statusCode: number };
      return `${e.statusCode} ${e.code}`;
    }
  };

  it.each<[string, RunRequest, string]>([
    ['no id', { agentIds: [] }, '400 multi_run_too_few_agents'],
    ['1 id', { agentIds: ids(1) }, '400 multi_run_too_few_agents'],
    ['2 ids', { agentIds: ids(2) }, 'accepted'],
    ['8 ids', { agentIds: ids(8) }, 'accepted'],
    ['9 ids', { agentIds: ids(9) }, '400 multi_run_too_many_agents'],
    ['a duplicate', { agentIds: ['a', 'b', 'a'] }, '400 duplicate_agent_ids'],
    ['agentIds + agentId', { agentIds: ids(2), agentId: 'a' }, '400 invalid_run_request'],
    ['agentIds + all', { agentIds: ids(2), all: true }, '400 invalid_run_request'],
  ])('%s', (_name, body, expected) => {
    expect(codeOf(body)).toBe(expected);
  });
});
