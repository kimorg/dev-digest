import type {
  EvalCaseKind,
  EvalCaseRecord,
  EvalCaseResultStatus,
  EvalCompareMetrics,
  EvalExpectation,
  Finding,
  Provider,
  ReviewStrategy,
} from '@devdigest/shared';

/** One linked skill frozen into a run's config snapshot. */
export interface EvalSnapshotSkill {
  name: string;
  description: string;
  version: number;
  body: string;
}

/** The agent config a suite run is executed with, frozen when the run is created. Holds no secrets. */
export interface EvalSnapshot {
  provider: Provider;
  model: string;
  system_prompt: string;
  output_schema: unknown;
  strategy: ReviewStrategy;
  skills: EvalSnapshotSkill[];
}

/** What scoring says about one case that ran to the end. */
export interface CaseScore {
  status: 'passed' | 'failed';
  expectedCount: number;
  matched: number;
  truePositives: number;
  falsePositives: number;
  unexpected: number;
  keptCount: number;
  droppedCount: number;
}

/** A case result as the run-level aggregation (and Compare) sees it. */
export interface CaseOutcome {
  caseId: string;
  caseName: string;
  kind: EvalCaseKind;
  status: EvalCaseResultStatus;
  expectedCount: number;
  matched: number;
  truePositives: number;
  falsePositives: number;
  unexpected: number;
  keptCount: number;
  droppedCount: number;
  costUsd: number | null;
}

/** Run-level metrics computed from case outcomes (null = zero denominator). */
export interface RunMetrics {
  status: 'completed' | 'failed';
  casesTotal: number;
  casesPassed: number;
  casesErrored: number;
  recall: number | null;
  precision: number | null;
  strictPrecision: number | null;
  citationAccuracy: number | null;
  falsePositives: number;
  unexpectedFindings: number;
  expectedTotal: number;
  matchedTotal: number;
  keptTotal: number;
  droppedTotal: number;
  costUsd: number | null;
}

/** One case of a suite run for Compare: the outcome plus the content hash the case had at run creation. */
export interface CompareCase extends CaseOutcome {
  contentHash: string;
}

export interface CompareSide {
  snapshot: EvalSnapshot;
  configHash: string;
  cases: CompareCase[];
}

export type CompareOutput = {
  common_cases: number;
  only_in_base: number;
  only_in_head: number;
  changed_cases: number;
  base_metrics: EvalCompareMetrics;
  head_metrics: EvalCompareMetrics;
  newly_failing: string[];
  newly_passing: string[];
  prompt_diff: { kind: 'same' | 'added' | 'removed'; text: string }[];
  skills_changes: { added: string[]; removed: string[]; body_changed: string[] };
  model_change: {
    from: { provider: Provider; model: string };
    to: { provider: Provider; model: string };
  } | null;
  same_config: boolean;
};

/** A saved case (or form content) in the shape the executor needs. */
export type EvalCaseContent = Pick<
  EvalCaseRecord,
  'name' | 'case_kind' | 'input_diff' | 'input_meta' | 'expected_output'
>;

/** What came out of one model run on one case. */
export interface CaseExecution {
  kept: Finding[];
  droppedCount: number;
  costUsd: number | null;
  durationMs: number;
}

/**
 * Facade other modules use to drop the eval data of an owner they delete (AC-129).
 * `tx` is the caller's open transaction (opaque here): the cleanup joins it, so the
 * owner and its cases go away together. Suite runs and case results cascade via FK.
 */
export interface EvalOwnerCleanup {
  deleteForOwner(
    workspaceId: string,
    ownerKind: 'agent' | 'skill',
    ownerId: string,
    tx?: unknown,
  ): Promise<void>;
}

export type { EvalExpectation };
