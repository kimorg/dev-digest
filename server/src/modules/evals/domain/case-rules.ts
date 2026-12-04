import type { EvalCaseKind, EvalExpectation, UnifiedDiff } from '@devdigest/shared';
import { MAX_CASE_DIFF_BYTES } from '../constants.js';
import {
  DiffTooLargeError,
  ExpectedOutsideDiffError,
  ExpectedRequiredError,
  InvalidDiffError,
} from './errors.js';

/** Case type of a finding turned into a case: the LATER of the two decisions wins (AC-5). */
export function caseKindFromDecision(
  acceptedAt: Date | null,
  dismissedAt: Date | null,
): EvalCaseKind | null {
  if (acceptedAt && dismissedAt) {
    return acceptedAt.getTime() >= dismissedAt.getTime() ? 'must_find' : 'must_not_flag';
  }
  if (acceptedAt) return 'must_find';
  if (dismissedAt) return 'must_not_flag';
  return null;
}

/**
 * The grounding rule: the file is in the diff and the inclusive line range
 * intersects a new-side line covered by one of its hunks.
 */
export function isRangeInDiff(
  diff: UnifiedDiff,
  file: string,
  startLine: number,
  endLine: number,
): boolean {
  const lo = Math.min(startLine, endLine);
  const hi = Math.max(startLine, endLine);
  for (const f of diff.files) {
    if (f.path !== file) continue;
    for (const h of f.hunks) {
      const covered =
        h.newLineNumbers.length > 0
          ? h.newLineNumbers
          : Array.from({ length: Math.max(h.newLines, 1) }, (_, i) => h.newStart + i);
      if (covered.some((n) => n >= lo && n <= hi)) return true;
    }
  }
  return false;
}

/** A single file's patch in the same shape `diffFromPrFiles` builds for a PR. */
export function frozenFileDiff(path: string, patch: string): string {
  return [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, patch].join('\n');
}

export function diffByteLength(diff: string): number {
  return new TextEncoder().encode(diff).length;
}

export interface CaseInputToCheck {
  case_kind: EvalCaseKind;
  input_diff: string;
  expected_output: EvalExpectation[];
}

/** Rules for hand-authored / edited / dry-run content (AC-41…AC-44). Order: size, parse, expected. */
export function assertCaseInput(
  input: CaseInputToCheck,
  parseDiff: (raw: string) => UnifiedDiff,
): UnifiedDiff {
  if (diffByteLength(input.input_diff) > MAX_CASE_DIFF_BYTES) {
    throw new DiffTooLargeError(MAX_CASE_DIFF_BYTES);
  }
  const diff = input.input_diff.trim() ? parseDiff(input.input_diff) : null;
  if (!diff || diff.files.length === 0) throw new InvalidDiffError();
  if (input.case_kind === 'must_find' && input.expected_output.length === 0) {
    throw new ExpectedRequiredError();
  }
  for (const e of input.expected_output) {
    if (!isRangeInDiff(diff, e.file, e.start_line, e.end_line)) {
      throw new ExpectedOutsideDiffError(e.file);
    }
  }
  return diff;
}

/** A `running` run with no progress since `lastProgressAt` for `staleMs` is stale (AC-74). */
export function isStale(lastProgressAt: Date, now: Date, staleMs: number): boolean {
  return now.getTime() - lastProgressAt.getTime() >= staleMs;
}
