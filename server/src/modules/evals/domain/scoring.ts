import type { EvalCaseKind, EvalExpectation, Finding } from '@devdigest/shared';
import type { CaseOutcome, CaseScore, RunMetrics } from '../types.js';

/** A kept finding matches an expectation: same file, inclusive line ranges intersect (AC-78). */
export function findingMatches(finding: Finding, expectation: EvalExpectation): boolean {
  if (finding.file !== expectation.file) return false;
  const fLo = Math.min(finding.start_line, finding.end_line);
  const fHi = Math.max(finding.start_line, finding.end_line);
  return fLo <= expectation.end_line && expectation.start_line <= fHi;
}

/** Score one case from its KEPT findings (dropped ones only feed citation accuracy, AC-79). */
export function scoreCase(
  kind: EvalCaseKind,
  expected: EvalExpectation[],
  kept: Finding[],
  droppedCount: number,
): CaseScore {
  const hits = kept.filter((f) => expected.some((e) => findingMatches(f, e)));
  const base = {
    expectedCount: expected.length,
    keptCount: kept.length,
    droppedCount,
  };

  if (kind === 'must_find') {
    const matched = expected.filter((e) => kept.some((f) => findingMatches(f, e))).length;
    return {
      ...base,
      status: matched === expected.length ? 'passed' : 'failed',
      matched,
      truePositives: hits.length,
      falsePositives: 0,
      unexpected: kept.length - hits.length,
    };
  }

  if (expected.length === 0) {
    // `[]` case: every kept finding is a false positive (AC-82).
    return {
      ...base,
      status: kept.length === 0 ? 'passed' : 'failed',
      matched: 0,
      truePositives: 0,
      falsePositives: kept.length,
      unexpected: 0,
    };
  }

  return {
    ...base,
    status: hits.length === 0 ? 'passed' : 'failed',
    matched: 0,
    truePositives: 0,
    falsePositives: hits.length,
    unexpected: kept.length - hits.length,
  };
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null;
}

/** `kept / (kept + dropped)`; null when nothing was cited (AC-87, AC-88). */
export function citationAccuracy(kept: number, dropped: number): number | null {
  return ratio(kept, kept + dropped);
}

/** Sum of the known costs, or null when no cost is known (AC-90). */
export function sumKnownCosts(costs: (number | null)[]): number | null {
  const known = costs.filter((c): c is number => c !== null);
  return known.length > 0 ? known.reduce((a, b) => a + b, 0) : null;
}

/**
 * Run-level metrics over case outcomes. Errored cases are excluded from every
 * metric (AC-61); when all cases errored the run fails with null metrics (AC-62).
 */
export function aggregateRun(outcomes: CaseOutcome[]): RunMetrics {
  const scored = outcomes.filter((o) => o.status === 'passed' || o.status === 'failed');
  const casesErrored = outcomes.filter((o) => o.status === 'errored').length;
  const casesPassed = scored.filter((o) => o.status === 'passed').length;

  if (scored.length === 0) {
    return {
      status: 'failed',
      casesTotal: outcomes.length,
      casesPassed: 0,
      casesErrored,
      recall: null,
      precision: null,
      strictPrecision: null,
      citationAccuracy: null,
      falsePositives: 0,
      unexpectedFindings: 0,
      expectedTotal: 0,
      matchedTotal: 0,
      keptTotal: 0,
      droppedTotal: 0,
      costUsd: sumKnownCosts(outcomes.map((o) => o.costUsd)),
    };
  }

  const positives = scored.filter((o) => o.kind === 'must_find');
  const expectedTotal = positives.reduce((n, o) => n + o.expectedCount, 0);
  const matchedTotal = positives.reduce((n, o) => n + o.matched, 0);
  const keptTotal = scored.reduce((n, o) => n + o.keptCount, 0);
  const droppedTotal = scored.reduce((n, o) => n + o.droppedCount, 0);
  const falsePositives = scored.reduce((n, o) => n + o.falsePositives, 0);
  const truePositives = scored.reduce((n, o) => n + o.truePositives, 0);
  const unexpectedFindings = scored.reduce((n, o) => n + o.unexpected, 0);
  const precisionRatio = ratio(falsePositives, keptTotal);

  return {
    status: 'completed',
    casesTotal: outcomes.length,
    casesPassed,
    casesErrored,
    recall: ratio(matchedTotal, expectedTotal),
    precision: precisionRatio === null ? null : 1 - precisionRatio,
    strictPrecision: ratio(truePositives, keptTotal),
    citationAccuracy: citationAccuracy(keptTotal, droppedTotal),
    falsePositives,
    unexpectedFindings,
    expectedTotal,
    matchedTotal,
    keptTotal,
    droppedTotal,
    costUsd: sumKnownCosts(outcomes.map((o) => o.costUsd)),
  };
}
