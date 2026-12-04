import { describe, it, expect } from 'vitest';
import type { EvalExpectation, Finding } from '@devdigest/shared';
import { aggregateRun, findingMatches, scoreCase } from '../src/modules/evals/domain/scoring.js';
import type { CaseOutcome } from '../src/modules/evals/types.js';

/** Scoring is code only (SPEC-007 AC-78…AC-90): the expected values come from the spec formulas. */

function finding(file: string, start: number, end = start, title = 't'): Finding {
  return {
    id: `${file}:${start}:${title}`,
    severity: 'WARNING',
    category: 'bug',
    title,
    file,
    start_line: start,
    end_line: end,
    rationale: 'r',
    confidence: 0.9,
  } as Finding;
}

const exp = (file: string, start: number, end = start): EvalExpectation => ({
  file,
  start_line: start,
  end_line: end,
});

describe('findingMatches (AC-78)', () => {
  it('needs the same file and intersecting inclusive ranges', () => {
    expect(findingMatches(finding('a.ts', 5, 8), exp('a.ts', 8, 12))).toBe(true); // touch at 8
    expect(findingMatches(finding('a.ts', 1, 20), exp('a.ts', 5, 6))).toBe(true); // contains
    expect(findingMatches(finding('a.ts', 5, 7), exp('a.ts', 8, 12))).toBe(false); // adjacent, no overlap
    expect(findingMatches(finding('b.ts', 5), exp('a.ts', 5))).toBe(false); // other file
  });
});

describe('scoreCase (AC-80…AC-82)', () => {
  it('must_find passes only when every expectation is matched', () => {
    const e = [exp('a.ts', 5, 6), exp('b.ts', 10)];
    const hit = scoreCase('must_find', e, [finding('a.ts', 6), finding('b.ts', 10)], 0);
    expect(hit).toMatchObject({ status: 'passed', matched: 2, expectedCount: 2 });

    const miss = scoreCase('must_find', e, [finding('a.ts', 6), finding('b.ts', 40)], 0);
    expect(miss).toMatchObject({ status: 'failed', matched: 1 });
    expect(miss.unexpected).toBe(1); // b.ts:40 matches nothing
  });

  it('must_not_flag with ranges passes when no kept finding hits a range', () => {
    const e = [exp('a.ts', 5, 6)];
    expect(scoreCase('must_not_flag', e, [finding('a.ts', 50)], 0)).toMatchObject({
      status: 'passed',
      falsePositives: 0,
      unexpected: 1, // kept but matches no expectation and is not FP
    });
    expect(scoreCase('must_not_flag', e, [finding('a.ts', 6)], 0)).toMatchObject({
      status: 'failed',
      falsePositives: 1,
    });
  });

  it('must_not_flag with [] passes at 0 kept; every kept finding is an FP', () => {
    expect(scoreCase('must_not_flag', [], [], 3)).toMatchObject({ status: 'passed', falsePositives: 0 });
    const two = scoreCase('must_not_flag', [], [finding('a.ts', 1), finding('b.ts', 2)], 0);
    expect(two).toMatchObject({ status: 'failed', falsePositives: 2, unexpected: 0 });
  });
});

function outcome(over: Partial<CaseOutcome>): CaseOutcome {
  return {
    caseId: 'c',
    caseName: 'c',
    kind: 'must_find',
    status: 'passed',
    expectedCount: 0,
    matched: 0,
    truePositives: 0,
    falsePositives: 0,
    unexpected: 0,
    keptCount: 0,
    droppedCount: 0,
    costUsd: null,
    ...over,
  };
}

describe('aggregateRun (AC-79, AC-83…AC-90, EC-13, NFR-1)', () => {
  const outcomes: CaseOutcome[] = [
    // recall 3/4 over must_find; 3 kept, 3 TP
    outcome({ caseId: '1', kind: 'must_find', status: 'failed', expectedCount: 2, matched: 1, truePositives: 1, keptCount: 1, costUsd: 0.01 }),
    outcome({ caseId: '2', kind: 'must_find', status: 'passed', expectedCount: 2, matched: 2, truePositives: 2, keptCount: 2, droppedCount: 2, costUsd: 0.02 }),
    // must_not_flag: 1 FP of 3 kept, 1 unexpected
    outcome({ caseId: '3', kind: 'must_not_flag', status: 'failed', expectedCount: 1, falsePositives: 1, unexpected: 1, keptCount: 2, costUsd: null }),
    // errored case: excluded from every metric
    outcome({ caseId: '4', kind: 'must_find', status: 'errored', expectedCount: 5, keptCount: 9, droppedCount: 9, costUsd: null }),
  ];

  it('computes recall, precision, strict precision, citation, unexpected, pass counts and cost', () => {
    const m = aggregateRun(outcomes);
    expect(m.status).toBe('completed');
    expect(m.recall).toBeCloseTo(3 / 4);
    // kept = 1 + 2 + 2 = 5; FP = 1; TP = 3
    expect(m.precision).toBeCloseTo(1 - 1 / 5);
    expect(m.strictPrecision).toBeCloseTo(3 / 5);
    expect(m.unexpectedFindings).toBe(1);
    expect(m.falsePositives).toBe(1);
    // citation = kept / (kept + dropped) = 5 / 7, errored case's 9 + 9 ignored
    expect(m.citationAccuracy).toBeCloseTo(5 / 7);
    expect(m.casesPassed).toBe(1);
    expect(m.casesErrored).toBe(1);
    expect(m.casesTotal).toBe(4);
    expect(m.costUsd).toBeCloseTo(0.03); // sum of known costs
  });

  it('is deterministic: the same outcomes give the same metrics', () => {
    expect(aggregateRun(outcomes)).toEqual(aggregateRun(structuredClone(outcomes)));
  });

  it('returns null for every metric with a zero denominator', () => {
    // only must_not_flag, nothing kept: recall (no must_find), precision, strict, citation (0 kept+dropped) all n/a
    const m = aggregateRun([outcome({ kind: 'must_not_flag', status: 'passed' })]);
    expect(m.status).toBe('completed');
    expect(m.recall).toBeNull();
    expect(m.precision).toBeNull();
    expect(m.strictPrecision).toBeNull();
    expect(m.citationAccuracy).toBeNull();
    expect(m.costUsd).toBeNull(); // no known cost
  });

  it('fails the run with null metrics when every case errored', () => {
    const m = aggregateRun([outcome({ status: 'errored' }), outcome({ caseId: '2', status: 'errored' })]);
    expect(m.status).toBe('failed');
    expect(m).toMatchObject({ recall: null, precision: null, strictPrecision: null, citationAccuracy: null });
    expect(m.casesErrored).toBe(2);
  });
});
