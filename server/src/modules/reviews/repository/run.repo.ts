import { and, desc, eq, isNull, notExists, sql } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { AgentRunRow, FindingRow } from '../../../db/rows.js';
import type { Finding, RunSummary, RunTrace } from '@devdigest/shared';
import * as reviewRepo from './review.repo.js';
import type { DbExecutor, ReviewRow } from './review.repo.js';

// ---- multi-run lock + settle ----------------------------------------------
// Lock order in every path: the multi_agent_runs row first, then the run row.

/** Lock the multi-run a run belongs to; null when the run is not part of one. */
async function lockMultiRunOfRun(
  tx: DbExecutor,
  runId: string,
  workspaceId?: string,
): Promise<string | null> {
  const [run] = await tx
    .select({ multiRunId: t.agentRuns.multiRunId })
    .from(t.agentRuns)
    .where(
      and(
        eq(t.agentRuns.id, runId),
        workspaceId ? eq(t.agentRuns.workspaceId, workspaceId) : undefined,
      ),
    );
  if (!run?.multiRunId) return null;
  await tx
    .select({ id: t.multiAgentRuns.id })
    .from(t.multiAgentRuns)
    .where(eq(t.multiAgentRuns.id, run.multiRunId))
    .for('update');
  return run.multiRunId;
}

/**
 * Close a multi-run that has no running column: `finished_at` = the latest column
 * end, or now() when no column is left or none has one. The caller MUST hold the
 * multi-run row lock.
 */
export async function settleMultiRun(tx: DbExecutor, multiRunId: string): Promise<void> {
  await tx
    .update(t.multiAgentRuns)
    .set({
      finishedAt: sql`coalesce((select max(${t.agentRuns.finishedAt}) from ${t.agentRuns} where ${t.agentRuns.multiRunId} = ${multiRunId}), now())`,
    })
    .where(
      and(
        eq(t.multiAgentRuns.id, multiRunId),
        isNull(t.multiAgentRuns.finishedAt),
        notExists(
          tx
            .select({ id: t.agentRuns.id })
            .from(t.agentRuns)
            .where(
              and(eq(t.agentRuns.multiRunId, multiRunId), eq(t.agentRuns.status, 'running')),
            ),
        ),
      ),
    );
}

// ---- in-flight / history --------------------------------------------------

/** In-flight runs for a PR (status='running') — the server-side source of
 *  truth for "which agents are running now". Joined with the agent name. */
export async function activeRunsForPull(
  db: Db,
  workspaceId: string,
  prId: string,
): Promise<{ run_id: string; agent_id: string | null; agent_name: string | null; ran_at: string | null }[]> {
  const rows = await db
    .select({
      id: t.agentRuns.id,
      agentId: t.agentRuns.agentId,
      ranAt: t.agentRuns.ranAt,
      agentName: t.agents.name,
    })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(
      and(
        eq(t.agentRuns.workspaceId, workspaceId),
        eq(t.agentRuns.prId, prId),
        eq(t.agentRuns.status, 'running'),
      ),
    );
  return rows.map((r) => ({
    run_id: r.id,
    agent_id: r.agentId,
    agent_name: r.agentName ?? null,
    ran_at: r.ranAt ? r.ranAt.toISOString() : null,
  }));
}

/** All runs for a PR (any status), newest first — the PR run history. */
export async function listRunsForPull(
  db: Db,
  workspaceId: string,
  prId: string,
): Promise<RunSummary[]> {
  const rows = await db
    .select({ run: t.agentRuns, agentName: t.agents.name })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(and(eq(t.agentRuns.workspaceId, workspaceId), eq(t.agentRuns.prId, prId)))
    .orderBy(desc(t.agentRuns.ranAt));
  return rows.map(({ run, agentName }) => ({
    run_id: run.id,
    agent_id: run.agentId,
    agent_name: agentName ?? null,
    provider: run.provider,
    model: run.model,
    status: run.status,
    error: run.error,
    duration_ms: run.durationMs,
    tokens_in: run.tokensIn,
    tokens_out: run.tokensOut,
    cost_usd: run.costUsd,
    findings_count: run.findingsCount,
    grounding: run.grounding,
    ran_at: run.ranAt ? run.ranAt.toISOString() : null,
    score: run.score,
    blockers: run.blockers,
  }));
}

/**
 * Delete one agent run (+ its trace via FK cascade) AND the review it produced.
 * Workspace-scoped. `reviews.run_id` has no FK to `agent_runs`, so the review
 * (and its findings, which DO cascade from `reviews`) must be removed explicitly
 * here — otherwise deleting a run from the timeline leaves its findings orphaned
 * in the Review Runs list below.
 */
export async function deleteAgentRun(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const multiRunId = await lockMultiRunOfRun(tx, runId, workspaceId);
    await tx
      .delete(t.reviews)
      .where(and(eq(t.reviews.runId, runId), eq(t.reviews.workspaceId, workspaceId)));
    const rows = await tx
      .delete(t.agentRuns)
      .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId)))
      .returning({ id: t.agentRuns.id });
    if (multiRunId) await settleMultiRun(tx, multiRunId);
    return rows.length > 0;
  });
}

/** Mark a still-running run as cancelled (no-op if it already finished). */
export async function cancelRunIfRunning(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const multiRunId = await lockMultiRunOfRun(tx, runId, workspaceId);
    const rows = await tx
      .update(t.agentRuns)
      .set({ status: 'cancelled', finishedAt: sql`clock_timestamp()` })
      .where(
        and(
          eq(t.agentRuns.id, runId),
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.status, 'running'),
        ),
      )
      .returning({ id: t.agentRuns.id });
    if (multiRunId) await settleMultiRun(tx, multiRunId);
    return rows.length > 0;
  });
}

/** On boot: any run still 'running' is orphaned (its process died / restarted),
 *  so mark it failed. Prevents permanently stuck "running" runs in the UI. */
export async function reapStaleRunningRuns(db: Db): Promise<number> {
  return db.transaction(async (tx) => {
    const open = await tx
      .select({ id: t.multiAgentRuns.id })
      .from(t.multiAgentRuns)
      .where(isNull(t.multiAgentRuns.finishedAt))
      .for('update');
    const rows = await tx
      .update(t.agentRuns)
      .set({ status: 'failed', finishedAt: sql`now()` })
      .where(eq(t.agentRuns.status, 'running'))
      .returning({ id: t.agentRuns.id });
    for (const multiRun of open) await settleMultiRun(tx, multiRun.id);
    return rows.length;
  });
}

/** One run of the workspace. */
export async function getAgentRun(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<AgentRunRow | undefined> {
  const [row] = await db
    .select()
    .from(t.agentRuns)
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId)));
  return row;
}

// ---- observability: agent_runs + run_traces -------------------------------

/** Create an agent_runs row in `running` state; returns its id (= the runId). */
export async function createAgentRun(
  db: Db,
  values: {
    workspaceId: string;
    agentId: string | null;
    prId: string;
    provider: string | null;
    model: string | null;
  },
): Promise<string> {
  const [row] = await db
    .insert(t.agentRuns)
    .values({
      workspaceId: values.workspaceId,
      agentId: values.agentId,
      prId: values.prId,
      provider: values.provider,
      model: values.model,
      status: 'running',
      source: 'local',
    })
    .returning({ id: t.agentRuns.id });
  return row!.id;
}

export interface RunCompletion {
  status: 'done' | 'failed' | 'cancelled';
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  /** USD cost of the run; null/omitted when unknown (failed run, unpriced model). */
  costUsd?: number | null;
  findingsCount: number;
  grounding: string;
  /** Review score (0-100); null on failed/cancelled runs. */
  score?: number | null;
  /** Findings that tripped the agent's gate; 0 on failed/cancelled runs. */
  blockers?: number | null;
  /** Failure reason (status='failed') / cancellation note. Null clears it. */
  error?: string | null;
}

/** Write the terminal status, only while the run is still `running` (first one wins). */
async function completeIfRunning(
  tx: DbExecutor,
  runId: string,
  values: RunCompletion,
): Promise<boolean> {
  const rows = await tx
    .update(t.agentRuns)
    .set({
      status: values.status,
      durationMs: values.durationMs,
      tokensIn: values.tokensIn,
      tokensOut: values.tokensOut,
      costUsd: values.costUsd ?? null,
      findingsCount: values.findingsCount,
      grounding: values.grounding,
      score: values.score ?? null,
      blockers: values.blockers ?? null,
      error: values.error ?? null,
      finishedAt: sql`clock_timestamp()`,
    })
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.status, 'running')))
    .returning({ id: t.agentRuns.id });
  return rows.length > 0;
}

/** False when the run was already terminal (or deleted): nothing was written. */
export async function completeAgentRun(
  db: Db,
  runId: string,
  values: RunCompletion,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const multiRunId = await lockMultiRunOfRun(tx, runId);
    const updated = await completeIfRunning(tx, runId, values);
    if (updated && multiRunId) await settleMultiRun(tx, multiRunId);
    return updated;
  });
}

/**
 * Mark a run `done` and store its review + findings in one transaction.
 * Returns null, storing nothing, when the run is already terminal.
 */
export async function completeRunWithReview(
  db: Db,
  runId: string,
  stats: Omit<RunCompletion, 'status'>,
  review: Parameters<typeof reviewRepo.insertReview>[1],
  findings: Finding[],
): Promise<{ review: ReviewRow; findings: FindingRow[] } | null> {
  return db.transaction(async (tx) => {
    const multiRunId = await lockMultiRunOfRun(tx, runId);
    if (!(await completeIfRunning(tx, runId, { ...stats, status: 'done' }))) return null;
    const reviewRow = await reviewRepo.insertReview(tx, review);
    const findingRows = await reviewRepo.insertFindings(tx, reviewRow.id, findings);
    if (multiRunId) await settleMultiRun(tx, multiRunId);
    return { review: reviewRow, findings: findingRows };
  });
}

/** Store the shared intent call's cost on a multi-run (0 when reused). */
export async function setMultiRunIntentCost(
  db: Db,
  workspaceId: string,
  multiRunId: string,
  costUsd: number | null,
): Promise<void> {
  await db
    .update(t.multiAgentRuns)
    .set({ intentCostUsd: costUsd })
    .where(
      and(eq(t.multiAgentRuns.id, multiRunId), eq(t.multiAgentRuns.workspaceId, workspaceId)),
    );
}

/** Persist the WHOLE run log as ONE document. PK = runId → agent_runs. */
export async function saveRunTrace(db: Db, runId: string, trace: RunTrace): Promise<void> {
  await db
    .insert(t.runTraces)
    .values({ runId, trace })
    .onConflictDoUpdate({ target: t.runTraces.runId, set: { trace } });
}

export async function getRunTrace(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<RunTrace | undefined> {
  const [row] = await db
    .select({ trace: t.runTraces.trace })
    .from(t.runTraces)
    .innerJoin(t.agentRuns, eq(t.agentRuns.id, t.runTraces.runId))
    .where(and(eq(t.runTraces.runId, runId), eq(t.agentRuns.workspaceId, workspaceId)));
  return row ? (row.trace as RunTrace) : undefined;
}
