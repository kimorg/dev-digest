import type {
  EvalCaseKind,
  EvalCasePrMeta,
  EvalCaseRecord,
  EvalCaseResult,
  EvalCaseResultStatus,
  EvalCaseSource,
  EvalExpectation,
  EvalSuiteRun,
  EvalSuiteRunDetail,
  EvalSuiteRunTrigger,
  Finding,
  Provider,
  ReviewStrategy,
} from '@devdigest/shared';
import type { CompareSide, EvalSnapshot, EvalSnapshotSkill } from './types.js';

// ---- cases ---------------------------------------------------------------

export interface NewCase {
  workspaceId: string;
  agentId: string;
  name: string;
  caseKind: EvalCaseKind;
  source: EvalCaseSource;
  sourceFindingId: string | null;
  inputDiff: string;
  inputMeta: EvalCasePrMeta;
  expected: EvalExpectation[];
}

export interface CasePatch {
  name: string;
  caseKind: EvalCaseKind;
  inputDiff: string;
  inputMeta: EvalCasePrMeta;
  expected: EvalExpectation[];
}

export interface EvalCaseStore {
  /** An ACTIVE case of the workspace (archived → undefined). */
  getActive(workspaceId: string, id: string): Promise<EvalCaseRecord | undefined>;
  /** A case of the workspace, archived or not (a running suite still scores archived cases). */
  getAny(workspaceId: string, id: string): Promise<EvalCaseRecord | undefined>;
  listActive(workspaceId: string, agentId: string): Promise<EvalCaseRecord[]>;
  findActiveByFinding(
    workspaceId: string,
    agentId: string,
    findingId: string,
  ): Promise<EvalCaseRecord | undefined>;
  /** Maps unique violations to `EvalCaseNameTakenError` / a finding-pair conflict. */
  insert(input: NewCase): Promise<EvalCaseRecord>;
  update(workspaceId: string, id: string, patch: CasePatch): Promise<EvalCaseRecord | undefined>;
  /** Soft delete; false when the case is missing or already archived. */
  archive(workspaceId: string, id: string): Promise<boolean>;
  /** Latest result of any kind per case. */
  latestResults(caseIds: string[]): Promise<Map<string, EvalCaseResult>>;
  countActiveByAgent(workspaceId: string): Promise<Map<string, number>>;
}

// ---- runs ----------------------------------------------------------------

export interface CreateSuiteRunInput {
  workspaceId: string;
  agentId: string;
  agentVersion: number;
  snapshot: EvalSnapshot;
  trigger: EvalSuiteRunTrigger;
  status: 'queued' | 'running';
  cases: { id: string; contentHash: string }[];
  now: Date;
}

export interface CaseFinish {
  status: Exclude<EvalCaseResultStatus, 'running'>;
  actualOutput: Finding[];
  error: string | null;
  durationMs: number | null;
  costUsd: number | null;
  expectedCount: number | null;
  matched: number | null;
  truePositives: number | null;
  falsePositives: number | null;
  unexpected: number | null;
  keptCount: number | null;
  droppedCount: number | null;
  /** `status === 'passed'`; null for an errored case. */
  pass: boolean | null;
  citationAccuracy: number | null;
  now: Date;
}

export interface SuiteFinish {
  status: 'completed' | 'failed';
  error: string | null;
  casesDone: number;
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
  durationMs: number;
  now: Date;
}

/** A not-yet-finished case row of a suite run. */
export interface SuiteCaseSlot {
  resultId: string;
  caseId: string;
  status: EvalCaseResultStatus;
}

export interface AgentRunSummary {
  latest: EvalSuiteRun | null;
  /** Completed runs, newest first. */
  completed: EvalSuiteRun[];
}

export interface EvalRunStore {
  /** Creates the run and one `running` case row per case, in one transaction. Maps the in-progress unique violation to `EvalRunInProgressError`. */
  createSuiteRun(input: CreateSuiteRunInput): Promise<EvalSuiteRun>;
  /** queued → running (or touch). False when the run is no longer in progress. */
  markSuiteRunning(runId: string, now: Date): Promise<boolean>;
  suiteSlots(runId: string): Promise<SuiteCaseSlot[]>;
  getSnapshot(runId: string): Promise<EvalSnapshot | undefined>;
  touchProgress(runId: string, now: Date): Promise<void>;
  recordSuiteCounters(
    runId: string,
    counters: { done: number; passed: number; errored: number; now: Date },
  ): Promise<void>;
  /** Writes the case result only while it is `running`. False when it was already closed (reaped). */
  finishCase(resultId: string, finish: CaseFinish): Promise<boolean>;
  /** Writes the run end only while it is queued/running. */
  finishSuite(runId: string, finish: SuiteFinish): Promise<boolean>;
  /** Maps the single-running unique violation to `EvalCaseRunInProgressError`. */
  startSingleRun(input: {
    caseId: string;
    agentVersion: number;
    contentHash: string;
    now: Date;
  }): Promise<string>;
  getSuiteRun(workspaceId: string, id: string): Promise<EvalSuiteRunDetail | undefined>;
  listForAgent(
    workspaceId: string,
    agentId: string,
    since: Date | null,
    limit: number,
  ): Promise<EvalSuiteRun[]>;
  latestCompletedForAgent(workspaceId: string, agentId: string, n: number): Promise<EvalSuiteRun[]>;
  listRecent(workspaceId: string, limit: number): Promise<EvalSuiteRun[]>;
  summariesByAgent(workspaceId: string): Promise<Map<string, AgentRunSummary>>;
  /** Agent ids that currently have a queued/running suite run. */
  agentsInProgress(workspaceId: string): Promise<Set<string>>;
  forCompare(workspaceId: string, id: string): Promise<{ run: EvalSuiteRun; side: CompareSide } | undefined>;
  /** Boot reaper: every queued/running suite run and running case row → failed/errored `server_restart`. */
  failInProgressOnBoot(now: Date): Promise<number>;
  /** Running runs / single rows without progress since `cutoff` → failed/errored `stale_run`. */
  failStale(cutoff: Date, now: Date): Promise<number>;
}

// ---- source data owned by other modules ------------------------------------

export interface FindingSource {
  findingId: string;
  file: string;
  startLine: number;
  endLine: number;
  severity: Finding['severity'];
  category: Finding['category'];
  title: string;
  acceptedAt: Date | null;
  dismissedAt: Date | null;
  /** `reviews.agent_id` (nullable, no FK). */
  agentId: string | null;
  pr: { number: number; title: string; author: string; body: string | null };
  /** `pr_files.patch` of the finding's file; null when the file has none. */
  patch: string | null;
}

export interface AgentSource {
  id: string;
  name: string;
  provider: Provider;
  model: string;
  systemPrompt: string;
  outputSchema: unknown;
  strategy: ReviewStrategy;
  enabled: boolean;
  version: number;
}

export interface EvalSourceReader {
  getFinding(workspaceId: string, findingId: string): Promise<FindingSource | undefined>;
  getAgent(workspaceId: string, agentId: string): Promise<AgentSource | undefined>;
  listAgents(workspaceId: string): Promise<AgentSource[]>;
  /** The agent's linked AND enabled skills in link order — what a normal run injects. */
  enabledSkills(agentId: string): Promise<EvalSnapshotSkill[]>;
}
