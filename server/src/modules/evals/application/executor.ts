import { reviewPullRequest } from '@devdigest/reviewer-core';
import type {
  EvalCaseDryRunInput,
  EvalCaseResult,
  EvalCaseRunStarted,
  EvalRunAllResult,
  EvalRunAllSkipReason,
  EvalSuiteRunStarted,
  LLMProvider,
  Provider,
  UnifiedDiff,
} from '@devdigest/shared';
import { ConfigError, NotFoundError } from '../../../platform/errors.js';
import { renderSkillBlock, taskLine } from '../../../platform/review-task.js';
import type { AgentSource, CaseFinish, EvalCaseStore, EvalRunStore, EvalSourceReader } from '../ports.js';
import type { CaseExecution, CaseOutcome, EvalCaseContent, EvalSnapshot } from '../types.js';
import {
  EVAL_ERROR_TIMEOUT,
  MAX_CONCURRENT_CASES,
  MAX_ERROR_CHARS,
  STALE_RUN_MS,
} from '../constants.js';
import {
  EvalCaseTimeoutError,
  EvalDryRunInProgressError,
  EvalRunInProgressError,
  NoEligibleAgentsError,
  NoEvalCasesError,
  ProviderKeyMissingError,
} from '../domain/errors.js';
import { assertCaseInput } from '../domain/case-rules.js';
import { aggregateRun, citationAccuracy, scoreCase } from '../domain/scoring.js';
import { buildConfigSnapshot, caseContentHash, newId, truncate } from '../helpers.js';
import { withAbortSignal } from './llm-abort.js';
import { mapWithConcurrency } from './pool.js';

export interface ExecutorDeps {
  cases: EvalCaseStore;
  runs: EvalRunStore;
  source: EvalSourceReader;
  /** Resolves the provider client; throws `ConfigError` when its key is missing. */
  resolveLlm: (provider: Provider) => Promise<LLMProvider>;
  parseDiff: (raw: string) => UnifiedDiff;
  caseTimeoutMs: number;
  now?: () => Date;
  log?: { warn: (obj: unknown, msg?: string) => void };
}

/** The scored (or errored) end of one case, ready to persist and to aggregate. */
interface CaseRunEnd {
  finish: CaseFinish;
  outcome: CaseOutcome;
  kept: CaseExecution['kept'];
}

const errorText = (err: unknown): string =>
  truncate(err instanceof Error ? err.message : String(err), MAX_ERROR_CHARS);

/**
 * Runs eval cases: single, dry and suite runs. Fire-and-forget execution lives in this
 * object (one instance per app): the run-all promise chain and the dry-run single-flight set.
 */
export class EvalExecutor {
  private now: () => Date;
  private queue: Promise<void> = Promise.resolve();
  private dryRunning = new Set<string>();

  constructor(private deps: ExecutorDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  // ---- reaping -------------------------------------------------------------

  async reapOnBoot(): Promise<number> {
    return this.deps.runs.failInProgressOnBoot(this.now());
  }

  /** Fails running runs without progress for 15 min (AC-74); called on reads and starts. */
  async reapStale(): Promise<void> {
    const now = this.now();
    await this.deps.runs.failStale(new Date(now.getTime() - STALE_RUN_MS), now);
  }

  // ---- starts --------------------------------------------------------------

  /** Order of checks: 404 → 409 → 422 no cases → 422 key (AC-64…AC-67). */
  async startRun(workspaceId: string, agentId: string): Promise<EvalSuiteRunStarted> {
    const agent = await this.requireAgent(workspaceId, agentId);
    await this.reapStale();
    if ((await this.deps.runs.agentsInProgress(workspaceId)).has(agentId)) {
      throw new EvalRunInProgressError();
    }
    const cases = await this.deps.cases.listActive(workspaceId, agentId);
    if (cases.length === 0) throw new NoEvalCasesError();
    await this.assertKey(agent.provider);

    const run = await this.createRun(workspaceId, agent, cases, 'agent', 'running');
    this.spawn(() => this.executeSuite(workspaceId, run.id));
    return { id: run.id, status: run.status, cases_total: run.cases_total };
  }

  /** Queue a run for every eligible agent now; they execute one at a time (AC-101, AC-102). */
  async runAll(workspaceId: string): Promise<EvalRunAllResult> {
    await this.reapStale();
    const agents = await this.deps.source.listAgents(workspaceId);
    const busy = await this.deps.runs.agentsInProgress(workspaceId);
    const counts = await this.deps.cases.countActiveByAgent(workspaceId);
    const started: EvalRunAllResult['started'] = [];
    const skipped: EvalRunAllResult['skipped'] = [];
    const skip = (agentId: string, reason: EvalRunAllSkipReason) =>
      skipped.push({ agent_id: agentId, reason });

    for (const agent of agents) {
      if (!agent.enabled) {
        skip(agent.id, 'disabled');
        continue;
      }
      if ((counts.get(agent.id) ?? 0) === 0) {
        skip(agent.id, 'no_eval_cases');
        continue;
      }
      if (busy.has(agent.id)) {
        skip(agent.id, 'eval_run_in_progress');
        continue;
      }
      try {
        await this.assertKey(agent.provider);
      } catch (err) {
        if (!(err instanceof ProviderKeyMissingError)) throw err;
        skip(agent.id, 'provider_key_missing');
        continue;
      }
      try {
        const cases = await this.deps.cases.listActive(workspaceId, agent.id);
        if (cases.length === 0) {
          skip(agent.id, 'no_eval_cases');
          continue;
        }
        const run = await this.createRun(workspaceId, agent, cases, 'run_all', 'queued');
        started.push({
          id: run.id,
          status: run.status,
          cases_total: run.cases_total,
          agent_id: agent.id,
        });
        this.enqueue(workspaceId, run.id);
      } catch (err) {
        if (!(err instanceof EvalRunInProgressError)) throw err;
        skip(agent.id, 'eval_run_in_progress');
      }
    }
    if (started.length === 0) {
      throw new NoEligibleAgentsError(skipped);
    }
    return { started, skipped };
  }

  /** Single-case run of a saved case (AC-30, AC-72). */
  async runCase(workspaceId: string, caseId: string): Promise<EvalCaseRunStarted> {
    const c = await this.deps.cases.getActive(workspaceId, caseId);
    if (!c) throw new NotFoundError('Eval case not found');
    const agent = await this.requireAgent(workspaceId, c.agent_id);
    await this.reapStale();
    await this.assertKey(agent.provider);
    const snapshot = await this.snapshotOf(agent);

    const resultId = await this.deps.runs.startSingleRun({
      caseId: c.id,
      agentVersion: agent.version,
      contentHash: caseContentHash(c),
      now: this.now(),
    });
    this.spawn(async () => {
      const end = await this.runOne(snapshot, c, c.id);
      await this.deps.runs.finishCase(resultId, end.finish);
    });
    return { result_id: resultId };
  }

  /** Dry run of unsaved content: synchronous, stores nothing (AC-48, AC-51, AC-52). */
  async dryRun(
    workspaceId: string,
    agentId: string,
    input: EvalCaseDryRunInput,
  ): Promise<EvalCaseResult> {
    const agent = await this.requireAgent(workspaceId, agentId);
    assertCaseInput(input, this.deps.parseDiff);
    await this.assertKey(agent.provider);
    const snapshot = await this.snapshotOf(agent);

    if (this.dryRunning.has(agentId)) throw new EvalDryRunInProgressError();
    this.dryRunning.add(agentId);
    try {
      const content: EvalCaseContent = { name: '', ...input };
      const started = Date.now();
      let end: CaseRunEnd;
      try {
        end = this.scored(content, '', await this.executeCase(snapshot, content, `dry:${agentId}`));
      } catch (err) {
        if (err instanceof EvalCaseTimeoutError) throw err;
        end = this.errored(content, '', errorText(err), Date.now() - started);
      }
      return {
        id: newId(),
        case_id: '',
        case_name: '',
        status: end.finish.status,
        source: 'single',
        agent_version: agent.version,
        suite_run_id: null,
        expected_count: end.finish.expectedCount,
        kept: end.kept,
        dropped_count: end.finish.droppedCount,
        matched: end.finish.matched,
        fp: end.finish.falsePositives,
        unexpected: end.finish.unexpected,
        error: end.finish.error,
        duration_ms: end.finish.durationMs,
        cost_usd: end.finish.costUsd,
        ran_at: this.now().toISOString(),
      };
    } finally {
      this.dryRunning.delete(agentId);
    }
  }

  // ---- suite execution -------------------------------------------------------

  private async requireAgent(workspaceId: string, agentId: string): Promise<AgentSource> {
    const agent = await this.deps.source.getAgent(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  private async assertKey(provider: Provider): Promise<void> {
    try {
      await this.deps.resolveLlm(provider);
    } catch (err) {
      if (err instanceof ConfigError) throw new ProviderKeyMissingError(provider);
      throw err;
    }
  }

  private async snapshotOf(agent: AgentSource): Promise<EvalSnapshot> {
    return buildConfigSnapshot(agent, await this.deps.source.enabledSkills(agent.id));
  }

  private async createRun(
    workspaceId: string,
    agent: AgentSource,
    cases: Awaited<ReturnType<EvalCaseStore['listActive']>>,
    trigger: 'agent' | 'run_all',
    status: 'queued' | 'running',
  ) {
    return this.deps.runs.createSuiteRun({
      workspaceId,
      agentId: agent.id,
      agentVersion: agent.version,
      snapshot: await this.snapshotOf(agent),
      trigger,
      status,
      cases: cases.map((c) => ({ id: c.id, contentHash: caseContentHash(c) })),
      now: this.now(),
    });
  }

  /** Fire-and-forget; a crash must never become an unhandled rejection. */
  private spawn(job: () => Promise<void>): void {
    void job().catch((err) => this.deps.log?.warn({ err: errorText(err) }, 'eval job failed'));
  }

  private enqueue(workspaceId: string, runId: string): void {
    this.queue = this.queue
      .then(async () => {
        if (!(await this.deps.runs.markSuiteRunning(runId, this.now()))) return;
        await this.executeSuite(workspaceId, runId);
      })
      .catch((err) => this.deps.log?.warn({ err: errorText(err) }, 'queued eval run failed'));
  }

  private async executeSuite(workspaceId: string, runId: string): Promise<void> {
    const startedAt = Date.now();
    try {
      await this.runSuiteCases(workspaceId, runId, startedAt);
    } catch (err) {
      // An infrastructure failure must not leave the run `running` for 15 minutes.
      await this.deps.runs.finishSuite(runId, {
        status: 'failed',
        error: errorText(err),
        casesDone: 0,
        casesPassed: 0,
        casesErrored: 0,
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
        costUsd: null,
        durationMs: Date.now() - startedAt,
        now: this.now(),
      });
      throw err;
    }
  }

  private async runSuiteCases(workspaceId: string, runId: string, startedAt: number): Promise<void> {
    const { runs, cases } = this.deps;
    const snapshot = await runs.getSnapshot(runId);
    if (!snapshot) return;
    const slots = (await runs.suiteSlots(runId)).filter((s) => s.status === 'running');
    const outcomes: CaseOutcome[] = [];
    let passed = 0;
    let errored = 0;
    let closed = false;

    await mapWithConcurrency(slots, MAX_CONCURRENT_CASES, async (slot) => {
      if (closed) return;
      await runs.touchProgress(runId, this.now());
      const c = await cases.getAny(workspaceId, slot.caseId);
      if (!c) {
        closed = true;
        return;
      }
      const end = await this.runOne(snapshot, c, runId);
      if (!(await runs.finishCase(slot.resultId, end.finish))) {
        closed = true; // the run was reaped or its agent deleted meanwhile
        return;
      }
      outcomes.push(end.outcome);
      if (end.outcome.status === 'passed') passed++;
      if (end.outcome.status === 'errored') errored++;
      await runs.recordSuiteCounters(runId, {
        done: outcomes.length,
        passed,
        errored,
        now: this.now(),
      });
    });
    if (closed) return;

    const m = aggregateRun(outcomes);
    await runs.finishSuite(runId, {
      status: m.status,
      error: m.status === 'failed' ? 'all cases errored' : null,
      casesDone: outcomes.length,
      casesPassed: m.casesPassed,
      casesErrored: m.casesErrored,
      recall: m.recall,
      precision: m.precision,
      strictPrecision: m.strictPrecision,
      citationAccuracy: m.citationAccuracy,
      falsePositives: m.falsePositives,
      unexpectedFindings: m.unexpectedFindings,
      expectedTotal: m.expectedTotal,
      matchedTotal: m.matchedTotal,
      keptTotal: m.keptTotal,
      droppedTotal: m.droppedTotal,
      costUsd: m.costUsd,
      durationMs: Date.now() - startedAt,
      now: this.now(),
    });
  }

  // ---- one case --------------------------------------------------------------

  /** Runs one case to its end; never throws (errors become an `errored` end). */
  private async runOne(
    snapshot: EvalSnapshot,
    c: EvalCaseContent & { id: string },
    session: string,
  ): Promise<CaseRunEnd> {
    const started = Date.now();
    try {
      return this.scored(c, c.id, await this.executeCase(snapshot, c, session));
    } catch (err) {
      const text = err instanceof EvalCaseTimeoutError ? EVAL_ERROR_TIMEOUT : errorText(err);
      return this.errored(c, c.id, text, Date.now() - started);
    }
  }

  private scored(c: EvalCaseContent, caseId: string, exec: CaseExecution): CaseRunEnd {
    const score = scoreCase(c.case_kind, c.expected_output, exec.kept, exec.droppedCount);
    return {
      kept: exec.kept,
      finish: {
        status: score.status,
        actualOutput: exec.kept,
        error: null,
        durationMs: exec.durationMs,
        costUsd: exec.costUsd,
        expectedCount: score.expectedCount,
        matched: score.matched,
        truePositives: score.truePositives,
        falsePositives: score.falsePositives,
        unexpected: score.unexpected,
        keptCount: score.keptCount,
        droppedCount: score.droppedCount,
        pass: score.status === 'passed',
        citationAccuracy: citationAccuracy(score.keptCount, score.droppedCount),
        now: this.now(),
      },
      outcome: {
        caseId,
        caseName: c.name,
        kind: c.case_kind,
        status: score.status,
        expectedCount: score.expectedCount,
        matched: score.matched,
        truePositives: score.truePositives,
        falsePositives: score.falsePositives,
        unexpected: score.unexpected,
        keptCount: score.keptCount,
        droppedCount: score.droppedCount,
        costUsd: exec.costUsd,
      },
    };
  }

  private errored(c: EvalCaseContent, caseId: string, error: string, durationMs: number): CaseRunEnd {
    return {
      kept: [],
      finish: {
        status: 'errored',
        actualOutput: [],
        error,
        durationMs,
        costUsd: null,
        expectedCount: c.expected_output.length,
        matched: null,
        truePositives: null,
        falsePositives: null,
        unexpected: null,
        keptCount: null,
        droppedCount: null,
        pass: null,
        citationAccuracy: null,
        now: this.now(),
      },
      outcome: {
        caseId,
        caseName: c.name,
        kind: c.case_kind,
        status: 'errored',
        expectedCount: c.expected_output.length,
        matched: 0,
        truePositives: 0,
        falsePositives: 0,
        unexpected: 0,
        keptCount: 0,
        droppedCount: 0,
        costUsd: null,
      },
    };
  }

  /**
   * One model run with a hard timeout: on expiry the call is CANCELLED through the abort
   * signal (the slot is freed, EC-12) and the case ends with `EvalCaseTimeoutError`.
   */
  private async executeCase(
    snapshot: EvalSnapshot,
    c: EvalCaseContent,
    session: string,
  ): Promise<CaseExecution> {
    const controller = new AbortController();
    const seconds = Math.round(this.deps.caseTimeoutMs / 1000);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err = new EvalCaseTimeoutError(seconds);
        reject(err);
        controller.abort(err);
      }, this.deps.caseTimeoutMs);
    });
    try {
      return await Promise.race([this.review(snapshot, c, session, controller.signal), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async review(
    snapshot: EvalSnapshot,
    c: EvalCaseContent,
    session: string,
    signal: AbortSignal,
  ): Promise<CaseExecution> {
    const started = Date.now();
    const llm = await this.deps.resolveLlm(snapshot.provider);
    const meta = c.input_meta;
    const outcome = await reviewPullRequest({
      systemPrompt: snapshot.system_prompt,
      model: snapshot.model,
      diff: this.deps.parseDiff(c.input_diff),
      llm: withAbortSignal(llm, signal),
      strategy: snapshot.strategy,
      ...(snapshot.skills.length > 0 ? { skills: snapshot.skills.map(renderSkillBlock) } : {}),
      ...(meta.body ? { prDescription: meta.body } : {}),
      task: taskLine({
        number: meta.pr_number ?? null,
        title: meta.title,
        author: meta.author ?? null,
      }),
      sessionId: `eval:${session}`,
      checkCancelled: () => signal.throwIfAborted(),
    });
    return {
      kept: outcome.review.findings,
      droppedCount: outcome.dropped.length,
      costUsd: outcome.costUsd,
      durationMs: Date.now() - started,
    };
  }
}
