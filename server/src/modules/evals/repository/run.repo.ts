import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { EvalSuiteRun, EvalSuiteRunDetail } from '@devdigest/shared';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type {
  AgentRunSummary,
  CaseFinish,
  CreateSuiteRunInput,
  EvalRunStore,
  SuiteCaseSlot,
  SuiteFinish,
} from '../ports.js';
import type { CompareCase, CompareSide, EvalSnapshot } from '../types.js';
import { configHash, toCaseResult, toSuiteRun, uniqueViolationOf } from '../helpers.js';
import { EvalCaseRunInProgressError, EvalRunInProgressError } from '../domain/errors.js';
import { EVAL_ERROR_SERVER_RESTART, EVAL_ERROR_STALE_RUN } from '../constants.js';

const SUITE_IN_PROGRESS_UQ = 'eval_suite_runs_agent_in_progress_uq';
const CASE_SINGLE_RUNNING_UQ = 'eval_runs_case_single_running_uq';
const SUMMARY_SCAN_LIMIT = 1000;

const IN_PROGRESS = ['queued', 'running'] as const;

/** Postgres store of `eval_suite_runs` (suite runs) and `eval_runs` (case results). */
export class EvalRunRepository implements EvalRunStore {
  constructor(private db: Db) {}

  /** Position of every queued/running run-all run in the workspace's queue (oldest first). */
  private async queueIds(workspaceId: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: t.evalSuiteRuns.id })
      .from(t.evalSuiteRuns)
      .where(
        and(
          eq(t.evalSuiteRuns.workspaceId, workspaceId),
          eq(t.evalSuiteRuns.trigger, 'run_all'),
          inArray(t.evalSuiteRuns.status, [...IN_PROGRESS]),
        ),
      )
      .orderBy(asc(t.evalSuiteRuns.createdAt), asc(t.evalSuiteRuns.id));
    return rows.map((r) => r.id);
  }

  private async mapRuns(
    workspaceId: string,
    rows: { run: typeof t.evalSuiteRuns.$inferSelect; agentName: string }[],
  ): Promise<EvalSuiteRun[]> {
    const needsQueue = rows.some((r) => r.run.status === 'queued');
    const queue = needsQueue ? await this.queueIds(workspaceId) : [];
    return rows.map((r) => {
      const ahead = r.run.status === 'queued' ? Math.max(queue.indexOf(r.run.id), 0) : 0;
      return toSuiteRun(r.run, r.agentName, ahead);
    });
  }

  private selectRuns() {
    return this.db
      .select({ run: t.evalSuiteRuns, agentName: t.agents.name })
      .from(t.evalSuiteRuns)
      .innerJoin(t.agents, eq(t.evalSuiteRuns.agentId, t.agents.id));
  }

  async createSuiteRun(input: CreateSuiteRunInput): Promise<EvalSuiteRun> {
    try {
      const runId = await this.db.transaction(async (tx) => {
        const [run] = await tx
          .insert(t.evalSuiteRuns)
          .values({
            workspaceId: input.workspaceId,
            agentId: input.agentId,
            agentVersion: input.agentVersion,
            configSnapshot: input.snapshot,
            status: input.status,
            trigger: input.trigger,
            casesTotal: input.cases.length,
            createdAt: input.now,
            ...(input.status === 'running'
              ? { startedAt: input.now, lastProgressAt: input.now }
              : {}),
          })
          .returning({ id: t.evalSuiteRuns.id });
        if (input.cases.length > 0) {
          await tx.insert(t.evalRuns).values(
            input.cases.map((c) => ({
              caseId: c.id,
              suiteRunId: run!.id,
              status: 'running' as const,
              caseContentHash: c.contentHash,
              agentVersion: input.agentVersion,
              ranAt: input.now,
            })),
          );
        }
        return run!.id;
      });
      const [row] = await this.selectRuns().where(eq(t.evalSuiteRuns.id, runId));
      return (await this.mapRuns(input.workspaceId, [row!]))[0]!;
    } catch (err) {
      if (uniqueViolationOf(err) === SUITE_IN_PROGRESS_UQ) throw new EvalRunInProgressError();
      throw err;
    }
  }

  async markSuiteRunning(runId: string, now: Date): Promise<boolean> {
    const rows = await this.db
      .update(t.evalSuiteRuns)
      .set({ status: 'running', startedAt: now, lastProgressAt: now })
      .where(and(eq(t.evalSuiteRuns.id, runId), eq(t.evalSuiteRuns.status, 'queued')))
      .returning({ id: t.evalSuiteRuns.id });
    return rows.length > 0;
  }

  async suiteSlots(runId: string): Promise<SuiteCaseSlot[]> {
    const rows = await this.db
      .select({ id: t.evalRuns.id, caseId: t.evalRuns.caseId, status: t.evalRuns.status })
      .from(t.evalRuns)
      .innerJoin(t.evalCases, eq(t.evalRuns.caseId, t.evalCases.id))
      .where(eq(t.evalRuns.suiteRunId, runId))
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
    return rows.map((r) => ({ resultId: r.id, caseId: r.caseId, status: r.status }));
  }

  async getSnapshot(runId: string): Promise<EvalSnapshot | undefined> {
    const [row] = await this.db
      .select({ snapshot: t.evalSuiteRuns.configSnapshot })
      .from(t.evalSuiteRuns)
      .where(eq(t.evalSuiteRuns.id, runId));
    return row?.snapshot as EvalSnapshot | undefined;
  }

  async touchProgress(runId: string, now: Date): Promise<void> {
    await this.db
      .update(t.evalSuiteRuns)
      .set({ lastProgressAt: now })
      .where(
        and(eq(t.evalSuiteRuns.id, runId), inArray(t.evalSuiteRuns.status, [...IN_PROGRESS])),
      );
  }

  async recordSuiteCounters(
    runId: string,
    c: { done: number; passed: number; errored: number; now: Date },
  ): Promise<void> {
    await this.db
      .update(t.evalSuiteRuns)
      .set({
        casesDone: c.done,
        casesPassed: c.passed,
        casesErrored: c.errored,
        lastProgressAt: c.now,
      })
      .where(
        and(eq(t.evalSuiteRuns.id, runId), inArray(t.evalSuiteRuns.status, [...IN_PROGRESS])),
      );
  }

  async finishCase(resultId: string, f: CaseFinish): Promise<boolean> {
    const rows = await this.db
      .update(t.evalRuns)
      .set({
        status: f.status,
        pass: f.pass,
        actualOutput: f.actualOutput,
        error: f.error,
        durationMs: f.durationMs,
        costUsd: f.costUsd,
        expectedCount: f.expectedCount,
        matched: f.matched,
        truePositives: f.truePositives,
        falsePositives: f.falsePositives,
        unexpected: f.unexpected,
        keptCount: f.keptCount,
        droppedCount: f.droppedCount,
        citationAccuracy: f.citationAccuracy,
        ranAt: f.now,
        lastProgressAt: f.now,
      })
      .where(and(eq(t.evalRuns.id, resultId), eq(t.evalRuns.status, 'running')))
      .returning({ id: t.evalRuns.id });
    return rows.length > 0;
  }

  async finishSuite(runId: string, f: SuiteFinish): Promise<boolean> {
    const rows = await this.db
      .update(t.evalSuiteRuns)
      .set({
        status: f.status,
        error: f.error,
        casesDone: f.casesDone,
        casesPassed: f.casesPassed,
        casesErrored: f.casesErrored,
        recall: f.recall,
        precision: f.precision,
        strictPrecision: f.strictPrecision,
        citationAccuracy: f.citationAccuracy,
        falsePositives: f.falsePositives,
        unexpectedFindings: f.unexpectedFindings,
        expectedTotal: f.expectedTotal,
        matchedTotal: f.matchedTotal,
        keptTotal: f.keptTotal,
        droppedTotal: f.droppedTotal,
        costUsd: f.costUsd,
        durationMs: f.durationMs,
        finishedAt: f.now,
        lastProgressAt: f.now,
      })
      .where(
        and(eq(t.evalSuiteRuns.id, runId), inArray(t.evalSuiteRuns.status, [...IN_PROGRESS])),
      )
      .returning({ id: t.evalSuiteRuns.id });
    return rows.length > 0;
  }

  async startSingleRun(input: {
    caseId: string;
    agentVersion: number;
    contentHash: string;
    now: Date;
  }): Promise<string> {
    try {
      const [row] = await this.db
        .insert(t.evalRuns)
        .values({
          caseId: input.caseId,
          suiteRunId: null,
          status: 'running',
          caseContentHash: input.contentHash,
          agentVersion: input.agentVersion,
          ranAt: input.now,
          lastProgressAt: input.now,
        })
        .returning({ id: t.evalRuns.id });
      return row!.id;
    } catch (err) {
      if (uniqueViolationOf(err) === CASE_SINGLE_RUNNING_UQ) throw new EvalCaseRunInProgressError();
      throw err;
    }
  }

  async getSuiteRun(workspaceId: string, id: string): Promise<EvalSuiteRunDetail | undefined> {
    const [row] = await this.selectRuns().where(
      and(eq(t.evalSuiteRuns.workspaceId, workspaceId), eq(t.evalSuiteRuns.id, id)),
    );
    if (!row) return undefined;
    const [run] = await this.mapRuns(workspaceId, [row]);
    const results = await this.db
      .select({ result: t.evalRuns, name: t.evalCases.name })
      .from(t.evalRuns)
      .innerJoin(t.evalCases, eq(t.evalRuns.caseId, t.evalCases.id))
      .where(eq(t.evalRuns.suiteRunId, id))
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
    return { ...run!, case_results: results.map((r) => toCaseResult(r.result, r.name)) };
  }

  async listForAgent(
    workspaceId: string,
    agentId: string,
    since: Date | null,
    limit: number,
  ): Promise<EvalSuiteRun[]> {
    const rows = await this.selectRuns()
      .where(
        and(
          eq(t.evalSuiteRuns.workspaceId, workspaceId),
          eq(t.evalSuiteRuns.agentId, agentId),
          since ? gte(t.evalSuiteRuns.createdAt, since) : undefined,
        ),
      )
      .orderBy(desc(t.evalSuiteRuns.createdAt), desc(t.evalSuiteRuns.id))
      .limit(limit);
    return this.mapRuns(workspaceId, rows);
  }

  async latestCompletedForAgent(
    workspaceId: string,
    agentId: string,
    n: number,
  ): Promise<EvalSuiteRun[]> {
    const rows = await this.selectRuns()
      .where(
        and(
          eq(t.evalSuiteRuns.workspaceId, workspaceId),
          eq(t.evalSuiteRuns.agentId, agentId),
          eq(t.evalSuiteRuns.status, 'completed'),
        ),
      )
      .orderBy(desc(t.evalSuiteRuns.createdAt), desc(t.evalSuiteRuns.id))
      .limit(n);
    return this.mapRuns(workspaceId, rows);
  }

  async listRecent(workspaceId: string, limit: number): Promise<EvalSuiteRun[]> {
    const rows = await this.selectRuns()
      .where(eq(t.evalSuiteRuns.workspaceId, workspaceId))
      .orderBy(desc(t.evalSuiteRuns.createdAt), desc(t.evalSuiteRuns.id))
      .limit(limit);
    return this.mapRuns(workspaceId, rows);
  }

  async summariesByAgent(workspaceId: string): Promise<Map<string, AgentRunSummary>> {
    const runs = await this.listRecent(workspaceId, SUMMARY_SCAN_LIMIT);
    const out = new Map<string, AgentRunSummary>();
    for (const run of runs) {
      const entry = out.get(run.agent_id) ?? { latest: null, completed: [] };
      entry.latest ??= run;
      if (run.status === 'completed') entry.completed.push(run);
      out.set(run.agent_id, entry);
    }
    return out;
  }

  async agentsInProgress(workspaceId: string): Promise<Set<string>> {
    const rows = await this.db
      .select({ agentId: t.evalSuiteRuns.agentId })
      .from(t.evalSuiteRuns)
      .where(
        and(
          eq(t.evalSuiteRuns.workspaceId, workspaceId),
          inArray(t.evalSuiteRuns.status, [...IN_PROGRESS]),
        ),
      );
    return new Set(rows.map((r) => r.agentId));
  }

  async forCompare(
    workspaceId: string,
    id: string,
  ): Promise<{ run: EvalSuiteRun; side: CompareSide } | undefined> {
    const [row] = await this.selectRuns().where(
      and(eq(t.evalSuiteRuns.workspaceId, workspaceId), eq(t.evalSuiteRuns.id, id)),
    );
    if (!row) return undefined;
    const [run] = await this.mapRuns(workspaceId, [row]);
    const results = await this.db
      .select({ result: t.evalRuns, name: t.evalCases.name, kind: t.evalCases.caseKind })
      .from(t.evalRuns)
      .innerJoin(t.evalCases, eq(t.evalRuns.caseId, t.evalCases.id))
      .where(eq(t.evalRuns.suiteRunId, id));
    const cases: CompareCase[] = results.map((r) => ({
      caseId: r.result.caseId,
      caseName: r.name,
      kind: r.kind,
      status: r.result.status,
      expectedCount: r.result.expectedCount ?? 0,
      matched: r.result.matched ?? 0,
      truePositives: r.result.truePositives ?? 0,
      falsePositives: r.result.falsePositives ?? 0,
      unexpected: r.result.unexpected ?? 0,
      keptCount: r.result.keptCount ?? 0,
      droppedCount: r.result.droppedCount ?? 0,
      costUsd: r.result.costUsd ?? null,
      contentHash: r.result.caseContentHash,
    }));
    const snapshot = row.run.configSnapshot as EvalSnapshot;
    return { run: run!, side: { snapshot, configHash: configHash(snapshot), cases } };
  }

  async failInProgressOnBoot(now: Date): Promise<number> {
    return this.db.transaction(async (tx) => {
      await tx
        .update(t.evalRuns)
        .set({ status: 'errored', error: EVAL_ERROR_SERVER_RESTART, lastProgressAt: now })
        .where(eq(t.evalRuns.status, 'running'));
      const failed = await tx
        .update(t.evalSuiteRuns)
        .set({
          status: 'failed',
          error: EVAL_ERROR_SERVER_RESTART,
          finishedAt: now,
          lastProgressAt: now,
        })
        .where(inArray(t.evalSuiteRuns.status, [...IN_PROGRESS]))
        .returning({ id: t.evalSuiteRuns.id });
      return failed.length;
    });
  }

  async failStale(cutoff: Date, now: Date): Promise<number> {
    const cutoffSql = sql`${cutoff.toISOString()}::timestamptz`;
    return this.db.transaction(async (tx) => {
      const staleSuites = await tx
        .update(t.evalSuiteRuns)
        .set({
          status: 'failed',
          error: EVAL_ERROR_STALE_RUN,
          finishedAt: now,
          lastProgressAt: now,
        })
        .where(
          and(
            eq(t.evalSuiteRuns.status, 'running'),
            sql`coalesce(${t.evalSuiteRuns.lastProgressAt}, ${t.evalSuiteRuns.startedAt}, ${t.evalSuiteRuns.createdAt}) < ${cutoffSql}`,
          ),
        )
        .returning({ id: t.evalSuiteRuns.id });
      if (staleSuites.length > 0) {
        await tx
          .update(t.evalRuns)
          .set({ status: 'errored', error: EVAL_ERROR_STALE_RUN, lastProgressAt: now })
          .where(
            and(
              eq(t.evalRuns.status, 'running'),
              inArray(
                t.evalRuns.suiteRunId,
                staleSuites.map((s) => s.id),
              ),
            ),
          );
      }
      const staleSingles = await tx
        .update(t.evalRuns)
        .set({ status: 'errored', error: EVAL_ERROR_STALE_RUN, lastProgressAt: now })
        .where(
          and(
            eq(t.evalRuns.status, 'running'),
            isNull(t.evalRuns.suiteRunId),
            sql`${t.evalRuns.lastProgressAt} < ${cutoffSql}`,
          ),
        )
        .returning({ id: t.evalRuns.id });
      return staleSuites.length + staleSingles.length;
    });
  }
}
