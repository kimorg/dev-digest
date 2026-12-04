import { describe, it, expect } from 'vitest';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import {
  assertCaseInput,
  caseKindFromDecision,
  diffByteLength,
  isRangeInDiff,
} from '../src/modules/evals/domain/case-rules.js';

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -10,3 +10,4 @@
 keep
+added
 keep2
 keep3`;

const parse = (raw: string) => parseUnifiedDiff(raw);
const expectation = (start: number, end = start, file = 'src/a.ts') => ({
  file,
  start_line: start,
  end_line: end,
});

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as { code: string }).code;
  }
  return 'none';
}

describe('caseKindFromDecision (AC-5)', () => {
  it('takes the kind from the LATER decision when both exist', () => {
    const early = new Date('2026-01-01');
    const late = new Date('2026-02-01');
    expect(caseKindFromDecision(early, late)).toBe('must_not_flag');
    expect(caseKindFromDecision(late, early)).toBe('must_find');
    expect(caseKindFromDecision(early, null)).toBe('must_find');
    expect(caseKindFromDecision(null, early)).toBe('must_not_flag');
    expect(caseKindFromDecision(null, null)).toBeNull();
  });
});

describe('assertCaseInput (AC-41…AC-44, NFR-2)', () => {
  const base = { case_kind: 'must_find' as const, input_diff: DIFF, expected_output: [expectation(11)] };

  it('accepts a valid case', () => {
    expect(() => assertCaseInput(base, parse)).not.toThrow();
  });

  it('rejects an empty or unparsable diff as invalid_diff', () => {
    expect(codeOf(() => assertCaseInput({ ...base, input_diff: '   ' }, parse))).toBe('invalid_diff');
    expect(codeOf(() => assertCaseInput({ ...base, input_diff: 'not a diff at all' }, parse))).toBe(
      'invalid_diff',
    );
  });

  it('rejects a positive case without expectations as expected_required', () => {
    expect(codeOf(() => assertCaseInput({ ...base, expected_output: [] }, parse))).toBe(
      'expected_required',
    );
    // a negative case may have [] (AC-82)
    expect(() => assertCaseInput({ ...base, case_kind: 'must_not_flag', expected_output: [] }, parse)).not.toThrow();
  });

  it('rejects an expectation outside the hunks as expected_outside_diff', () => {
    expect(codeOf(() => assertCaseInput({ ...base, expected_output: [expectation(500)] }, parse))).toBe(
      'expected_outside_diff',
    );
    expect(
      codeOf(() => assertCaseInput({ ...base, expected_output: [expectation(11, 11, 'src/other.ts')] }, parse)),
    ).toBe('expected_outside_diff');
  });

  it('rejects a 204_801-byte diff as diff_too_large and accepts exactly 204_800', () => {
    const pad = (n: number) => DIFF + '\n' + 'x'.repeat(n - diffByteLength(DIFF) - 1);
    expect(diffByteLength(pad(204_801))).toBe(204_801);
    expect(codeOf(() => assertCaseInput({ ...base, input_diff: pad(204_801) }, parse))).toBe('diff_too_large');
    expect(codeOf(() => assertCaseInput({ ...base, input_diff: pad(204_800) }, parse))).not.toBe('diff_too_large');
  });
});

describe('isRangeInDiff (AC-10)', () => {
  it('is true when the range intersects a hunk line of the file and false otherwise', () => {
    const diff = parse(DIFF);
    expect(isRangeInDiff(diff, 'src/a.ts', 11, 11)).toBe(true);
    expect(isRangeInDiff(diff, 'src/a.ts', 1, 3)).toBe(false);
    expect(isRangeInDiff(diff, 'src/b.ts', 11, 11)).toBe(false);
  });
});
