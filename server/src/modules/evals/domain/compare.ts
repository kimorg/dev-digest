import type { EvalCompareMetrics, EvalPromptDiffLine } from '@devdigest/shared';
import type { CompareCase, CompareOutput, CompareSide, RunMetrics } from '../types.js';
import { aggregateRun } from './scoring.js';

/** Line-level diff (longest common subsequence) of two texts, old → new. */
export function diffLines(oldText: string, newText: string): EvalPromptDiffLine[] {
  const a = oldText.split('\n');
  const b = newText.split('\n');
  // lcs[i][j] = LCS length of a[i..] and b[j..]
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const out: EvalPromptDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      out.push({ kind: 'removed', text: a[i]! });
      i++;
    } else {
      out.push({ kind: 'added', text: b[j]! });
      j++;
    }
  }
  for (; i < a.length; i++) out.push({ kind: 'removed', text: a[i]! });
  for (; j < b.length; j++) out.push({ kind: 'added', text: b[j]! });
  return out;
}

function toCompareMetrics(m: RunMetrics): EvalCompareMetrics {
  return {
    recall: m.recall,
    precision: m.precision,
    strict_precision: m.strictPrecision,
    citation_accuracy: m.citationAccuracy,
    unexpected_findings: m.unexpectedFindings,
    cost_usd: m.costUsd,
  };
}

const isScored = (c: CompareCase) => c.status === 'passed' || c.status === 'failed';

/**
 * Compare two suite runs of one agent. Metrics of both sides are recomputed over
 * the COMMON case set: cases in both runs, scored (not errored) in both, with an
 * unchanged content hash (AC-118).
 */
export function compareRuns(base: CompareSide, head: CompareSide): CompareOutput {
  const headById = new Map(head.cases.map((c) => [c.caseId, c]));
  const baseIds = new Set(base.cases.map((c) => c.caseId));

  const common: { base: CompareCase; head: CompareCase }[] = [];
  let changed = 0;
  let onlyInBase = 0;
  for (const b of base.cases) {
    const h = headById.get(b.caseId);
    if (!h) {
      onlyInBase++;
    } else if (b.contentHash !== h.contentHash) {
      changed++;
    } else if (isScored(b) && isScored(h)) {
      common.push({ base: b, head: h });
    }
  }
  const onlyInHead = head.cases.filter((c) => !baseIds.has(c.caseId)).length;

  const newlyFailing = common
    .filter((p) => p.base.status === 'passed' && p.head.status === 'failed')
    .map((p) => p.head.caseName);
  const newlyPassing = common
    .filter((p) => p.base.status === 'failed' && p.head.status === 'passed')
    .map((p) => p.head.caseName);

  const baseSkills = new Map(base.snapshot.skills.map((s) => [s.name, s]));
  const headSkills = new Map(head.snapshot.skills.map((s) => [s.name, s]));
  const modelChanged =
    base.snapshot.provider !== head.snapshot.provider || base.snapshot.model !== head.snapshot.model;

  return {
    common_cases: common.length,
    only_in_base: onlyInBase,
    only_in_head: onlyInHead,
    changed_cases: changed,
    base_metrics: toCompareMetrics(aggregateRun(common.map((p) => p.base))),
    head_metrics: toCompareMetrics(aggregateRun(common.map((p) => p.head))),
    newly_failing: newlyFailing,
    newly_passing: newlyPassing,
    prompt_diff:
      base.snapshot.system_prompt === head.snapshot.system_prompt
        ? []
        : diffLines(base.snapshot.system_prompt, head.snapshot.system_prompt),
    skills_changes: {
      added: [...headSkills.keys()].filter((n) => !baseSkills.has(n)),
      removed: [...baseSkills.keys()].filter((n) => !headSkills.has(n)),
      body_changed: [...headSkills.entries()]
        .filter(([n, s]) => baseSkills.has(n) && baseSkills.get(n)!.body !== s.body)
        .map(([n]) => n),
    },
    model_change: modelChanged
      ? {
          from: { provider: base.snapshot.provider, model: base.snapshot.model },
          to: { provider: head.snapshot.provider, model: head.snapshot.model },
        }
      : null,
    same_config: base.configHash === head.configHash,
  };
}
