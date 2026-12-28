import { describe, it, expect } from 'vitest';
import type { AgentColumn, AgentColumnFinding } from '@devdigest/shared';
import { buildMatchGroups } from '../src/modules/reviews/domain/match-groups.js';

/** SPEC-008 "Where agents disagree": AC-101…109, AC-112, AC-115, AC-127, NFR-3, NFR-10. */

function finding(id: string, over: Partial<AgentColumnFinding> = {}): AgentColumnFinding {
  return {
    id,
    severity: 'WARNING',
    category: 'bug',
    title: `title ${id}`,
    file: 'src/a.ts',
    start_line: 1,
    end_line: 1,
    confidence: 0.9,
    rationale: 'r',
    suggestion: null,
    state: 'pending',
    ...over,
  };
}

function column(name: string, over: Partial<AgentColumn> = {}): AgentColumn {
  return {
    run_id: `run-${name}`,
    agent_id: `agent-${name}`,
    agent_name: name,
    provider: 'openai',
    model: 'gpt-4.1',
    status: 'done',
    error: null,
    verdict: 'comment',
    score: 60,
    summary: 's',
    duration_ms: 1000,
    cost_usd: 0.001,
    tokens_in: 100,
    tokens_out: 50,
    findings: [],
    ...over,
  };
}

const lines = (start: number, end = start) => ({ start_line: start, end_line: end });
const ids = (groups: ReturnType<typeof buildMatchGroups>) =>
  groups.map((g) => g.findings.map((f) => f.finding_id).sort());

describe('buildMatchGroups — location grouping', () => {
  it('joins overlapping inclusive ranges transitively and keeps disjoint ranges and other files apart (AC-101, AC-102)', () => {
    const groups = buildMatchGroups([
      column('A', {
        findings: [
          finding('a1', lines(1, 5)),
          finding('a2', lines(8, 10)),
          finding('a3', lines(11, 12)), // adjacent to 8-10, shares no line
          finding('a4', { ...lines(1, 5), file: 'src/other.ts' }),
        ],
      }),
      column('B', { findings: [finding('b1', lines(5, 8))] }), // shares line 5 and line 8
    ]);

    expect(ids(groups)).toEqual([['a1', 'a2', 'b1'], ['a3'], ['a4']]);
    expect(groups[0]).toMatchObject({ file: 'src/a.ts', start_line: 1, end_line: 10 });
  });

  it('treats two spellings of one path as the same file (AC-101)', () => {
    const groups = buildMatchGroups([
      column('A', { findings: [finding('a1', { file: './src/a.ts' })] }),
      column('B', { findings: [finding('b1', { file: 'src/a.ts' })] }),
    ]);
    expect(groups).toHaveLength(1);
  });

  it('gives the same groups in the same order for shuffled input, sorted by path then first line (AC-103, AC-104)', () => {
    const a = [
      finding('a1', { file: 'src/z.ts', ...lines(3) }),
      finding('a2', lines(40, 42)),
      finding('a3', lines(2, 4)),
    ];
    const b = [finding('b1', lines(4, 6)), finding('b2', { file: 'src/b.ts', ...lines(9) })];
    const straight = buildMatchGroups([column('A', { findings: a }), column('B', { findings: b })]);
    const shuffled = buildMatchGroups([
      column('A', { findings: [a[2]!, a[0]!, a[1]!] }),
      column('B', { findings: [b[1]!, b[0]!] }),
    ]);

    expect(shuffled).toEqual(straight);
    expect(straight.map((g) => [g.file, g.start_line])).toEqual([
      ['src/a.ts', 2],
      ['src/a.ts', 40],
      ['src/b.ts', 9],
      ['src/z.ts', 3],
    ]);
  });

  it('leaves a finding with an invalid line range out of every group (AC-115, EC-8)', () => {
    const groups = buildMatchGroups([
      column('A', { findings: [finding('zero', lines(0, 3)), finding('ok', lines(2))] }),
      column('B', { findings: [finding('reversed', lines(5, 2))] }),
    ]);
    expect(ids(groups)).toEqual([['ok']]);
    // B's only finding was invalid, so B did not flag the location.
    expect(groups[0]!.takes[1]).toMatchObject({ agent_name: 'B', state: 'did_not_flag' });
  });
});

describe('buildMatchGroups — titles and takes', () => {
  it('titles the group after the most severe finding; ties go to the lower start line, then the lower id (AC-105)', () => {
    const bySeverity = buildMatchGroups([
      column('A', { findings: [finding('a', { ...lines(1, 9), title: 'minor', severity: 'SUGGESTION' })] }),
      column('B', { findings: [finding('b', { ...lines(5), title: 'major', severity: 'CRITICAL' })] }),
    ]);
    expect(bySeverity[0]!.title).toBe('major');

    const byLine = buildMatchGroups([
      column('A', { findings: [finding('a', { ...lines(4, 9), title: 'later' })] }),
      column('B', { findings: [finding('b', { ...lines(2, 5), title: 'earlier' })] }),
    ]);
    expect(byLine[0]!.title).toBe('earlier');

    const byId = buildMatchGroups([
      column('A', { findings: [finding('id-2', { title: 'second' })] }),
      column('B', { findings: [finding('id-1', { title: 'first' })] }),
    ]);
    expect(byId[0]!.title).toBe('first');
  });

  it('gives every agent exactly one take: flagged, did_not_flag, did_not_run or pending (AC-106…AC-109)', () => {
    const [group] = buildMatchGroups([
      column('flagger', {
        findings: [
          finding('f1', { severity: 'SUGGESTION', title: 'small' }),
          finding('f2', { severity: 'CRITICAL', title: 'big' }),
        ],
      }),
      column('silent'),
      column('broken', { status: 'failed', findings: [finding('x')] }),
      column('stopped', { status: 'cancelled' }),
      column('busy', { status: 'running', agent_id: null, agent_name: null }),
    ]);

    expect(group!.takes).toEqual([
      { agent_id: 'agent-flagger', agent_name: 'flagger', state: 'flagged', severity: 'CRITICAL', note: 'big' },
      { agent_id: 'agent-silent', agent_name: 'silent', state: 'did_not_flag', severity: null, note: null },
      { agent_id: 'agent-broken', agent_name: 'broken', state: 'did_not_run', severity: null, note: null },
      { agent_id: 'agent-stopped', agent_name: 'stopped', state: 'did_not_run', severity: null, note: null },
      { agent_id: null, agent_name: null, state: 'pending', severity: null, note: null },
    ]);
    // The failed column's finding is not part of the group.
    expect(ids([group!])).toEqual([['f1', 'f2']]);
  });

  it('truncates the group title and the take note to 120 characters but keeps the originals full (AC-105, AC-107, EC-21)', () => {
    const long = 'x'.repeat(300);
    const [group] = buildMatchGroups([column('A', { findings: [finding('a1', { title: long })] }), column('B')]);

    expect(group!.title).toBe('x'.repeat(120));
    expect(group!.takes[0]!.note).toBe('x'.repeat(120));
    expect(group!.findings[0]).toEqual({
      finding_id: 'a1',
      agent_name: 'A',
      severity: 'WARNING',
      title: long,
      file: 'src/a.ts',
      start_line: 1,
      end_line: 1,
    });
  });

  it.each([
    ['every done agent gives the same severity (EC-6)', 'WARNING', 'done', false],
    ['the done severities differ', 'CRITICAL', 'done', true],
    ['the other agent failed, which is not "did not flag"', null, 'failed', false],
    ['a done agent did not flag', null, 'done', true],
  ] as const)('marks a conflict correctly when %s (AC-109, AC-112)', (_case, otherSeverity, otherStatus, conflict) => {
    const [group] = buildMatchGroups([
      column('A', { findings: [finding('a1', { severity: 'WARNING' })] }),
      column('B', {
        status: otherStatus,
        findings: otherSeverity ? [finding('b1', { severity: otherSeverity })] : [],
      }),
    ]);
    expect(group!.is_conflict).toBe(conflict);
  });
});

describe('buildMatchGroups — performance', () => {
  it('groups 500 findings from 8 agents in under 50 ms (NFR-3)', () => {
    const columns = Array.from({ length: 8 }, (_, agent) =>
      column(`agent${agent}`, {
        findings: Array.from({ length: agent < 4 ? 63 : 62 }, (_, i) =>
          finding(`${agent}-${i}`, { file: `src/f${i % 25}.ts`, ...lines(1 + ((i * 7) % 300), 4 + ((i * 7) % 300)) }),
        ),
      }),
    );
    expect(columns.reduce((n, c) => n + c.findings.length, 0)).toBe(500);

    // Best of five: the bound is on the algorithm, not on a busy test machine.
    const times = Array.from({ length: 5 }, () => {
      const start = performance.now();
      buildMatchGroups(columns);
      return performance.now() - start;
    });
    expect(Math.min(...times)).toBeLessThan(50);
  });
});
