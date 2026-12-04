import { describe, it, expect } from 'vitest';
import { compareRuns, diffLines } from '../src/modules/evals/domain/compare.js';
import type { CompareCase, CompareSide, EvalSnapshot } from '../src/modules/evals/types.js';

/** SPEC-007 AC-118…AC-125, AC-130…AC-134, EC-5, EC-6, EC-8 on fixed run pairs. */

const snap = (over: Partial<EvalSnapshot> = {}): EvalSnapshot => ({
  provider: 'openai',
  model: 'gpt-4.1',
  system_prompt: 'line one\nline two',
  output_schema: null,
  strategy: 'single-pass',
  skills: [],
  ...over,
});

function kase(id: string, over: Partial<CompareCase> = {}): CompareCase {
  return {
    caseId: id,
    caseName: `case-${id}`,
    kind: 'must_find',
    status: 'passed',
    expectedCount: 1,
    matched: 1,
    truePositives: 1,
    falsePositives: 0,
    unexpected: 0,
    keptCount: 1,
    droppedCount: 0,
    costUsd: 0.01,
    contentHash: `h-${id}`,
    ...over,
  };
}

const side = (cases: CompareCase[], snapshot = snap(), configHash = 'cfg'): CompareSide => ({
  snapshot,
  configHash,
  cases,
});

describe('compareRuns — case sets (AC-118, AC-119, EC-5, EC-6)', () => {
  it('counts common / only / changed cases and scores both runs over the common set only', () => {
    const base = side([kase('1'), kase('2'), kase('3', { contentHash: 'old' }), kase('4')]);
    const head = side([
      kase('1'),
      kase('2', { status: 'failed', matched: 0, truePositives: 0 }),
      kase('3', { contentHash: 'new' }), // edited between runs
      kase('5'), // new case
    ]);
    const r = compareRuns(base, head);
    expect(r).toMatchObject({ common_cases: 2, only_in_base: 1, only_in_head: 1, changed_cases: 1 });
    expect(r.newly_failing).toEqual(['case-2']);
    expect(r.newly_passing).toEqual([]);
    // recall over the common set {1,2}: base 2/2, head 1/2
    expect(r.base_metrics.recall).toBe(1);
    expect(r.head_metrics.recall).toBe(0.5);
  });

  it('drops a case errored in either run from the common set', () => {
    const r = compareRuns(
      side([kase('1'), kase('2')]),
      side([kase('1', { status: 'errored' }), kase('2')]),
    );
    expect(r.common_cases).toBe(1);
  });

  it('lists newly passing cases', () => {
    const r = compareRuns(
      side([kase('1', { status: 'failed' })]),
      side([kase('1', { status: 'passed' })]),
    );
    expect(r.newly_passing).toEqual(['case-1']);
  });
});

describe('compareRuns — config (AC-122…AC-125)', () => {
  it('reports skills added / removed / body_changed, the model change and same_config', () => {
    const skill = (name: string, body: string) => ({ name, description: '', version: 1, body });
    const base = side(
      [kase('1')],
      snap({ skills: [skill('A', 'x'), skill('B', 'same'), skill('C', 'y')] }),
      'cfg-1',
    );
    const head = side(
      [kase('1')],
      snap({ model: 'gpt-5', skills: [skill('B', 'same'), skill('C', 'y2'), skill('D', 'z')] }),
      'cfg-2',
    );
    const r = compareRuns(base, head);
    expect(r.skills_changes).toEqual({ added: ['D'], removed: ['A'], body_changed: ['C'] });
    expect(r.model_change).toEqual({
      from: { provider: 'openai', model: 'gpt-4.1' },
      to: { provider: 'openai', model: 'gpt-5' },
    });
    expect(r.same_config).toBe(false);
  });

  it('same config → no model change, no skill changes, empty prompt diff, same_config', () => {
    const r = compareRuns(side([kase('1')]), side([kase('1')]));
    expect(r.same_config).toBe(true);
    expect(r.model_change).toBeNull();
    expect(r.prompt_diff).toEqual([]);
    expect(r.skills_changes).toEqual({ added: [], removed: [], body_changed: [] });
  });
});

describe('compareRuns — experiment (AC-130…AC-134)', () => {
  it('a new FP on a must_not_flag range lowers precision and strict precision and fails the case', () => {
    const neg = (over: Partial<CompareCase>) =>
      kase('n', { kind: 'must_not_flag', expectedCount: 1, matched: 0, truePositives: 0, ...over });
    const base = side([kase('p'), neg({ status: 'passed', keptCount: 0 })]);
    const head = side([
      kase('p'),
      neg({ status: 'failed', falsePositives: 1, keptCount: 1 }),
    ]);
    const r = compareRuns(base, head);
    expect(r.newly_failing).toEqual(['case-n']);
    expect(r.head_metrics.precision!).toBeLessThan(r.base_metrics.precision!); // 1/2 vs 1
    expect(r.head_metrics.strict_precision!).toBeLessThan(r.base_metrics.strict_precision!);
  });

  it('one extra unexpected finding: unexpected +1, precision equal, strict precision lower', () => {
    const base = side([kase('1', { keptCount: 1, truePositives: 1 })]);
    const head = side([kase('1', { keptCount: 2, truePositives: 1, unexpected: 1 })]);
    const r = compareRuns(base, head);
    expect(r.head_metrics.unexpected_findings - r.base_metrics.unexpected_findings).toBe(1);
    expect(r.head_metrics.precision).toBe(r.base_metrics.precision); // both 1 - 0/kept
    expect(r.head_metrics.strict_precision!).toBeLessThan(r.base_metrics.strict_precision!);
  });
});

describe('diffLines (AC-117, AC-124)', () => {
  it('marks removed, added and unchanged lines in order', () => {
    expect(diffLines('a\nb\nc', 'a\nB\nc\nd')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'B' },
      { kind: 'same', text: 'c' },
      { kind: 'added', text: 'd' },
    ]);
  });
});
