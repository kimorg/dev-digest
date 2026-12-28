import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, notExists, sql } from 'drizzle-orm';
import type { ReviewRunTarget } from '@devdigest/shared';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import { MultiRunActiveError } from '../domain/errors.js';
import { toAgentColumn } from '../helpers.js';
import type { MultiRunStore } from '../ports.js';
import type { MultiRunAgent, MultiRunListItem, MultiRunSource } from '../types.js';
import { settleMultiRun } from './run.repo.js';

const ACTIVE_MULTI_RUN_INDEX = 'multi_agent_runs_pr_active_uq';

/** postgres-js names the violated index in `constraint_name`; Drizzle may wrap it in `cause`. */
function isActiveMultiRunViolation(err: unknown): boolean {
  type PgError = { code?: string; constraint_name?: string; cause?: PgError };
  const e = err as PgError | undefined;
  return [e, e?.cause].some(
    (x) => x?.code === '23505' && x.constraint_name === ACTIVE_MULTI_RUN_INDEX,
  );
}

export class MultiRunRepository implements MultiRunStore {
  constructor(private db: Db) {}

  async createMultiRun(input: {
    workspaceId: string;
    prId: string;
    agents: MultiRunAgent[];
  }): Promise<{ multiRunId: string; runs: ReviewRunTarget[] }> {
    const { workspaceId, prId, agents } = input;
    try {
      return await this.db.transaction(async (tx) => {
        // A missed settle must not keep the PR blocked.
        const stale = await tx
          .select({ id: t.multiAgentRuns.id })
          .from(t.multiAgentRuns)
          .where(
            and(
              eq(t.multiAgentRuns.workspaceId, workspaceId),
              eq(t.multiAgentRuns.prId, prId),
              isNull(t.multiAgentRuns.finishedAt),
              notExists(
                tx
                  .select({ id: t.agentRuns.id })
                  .from(t.agentRuns)
                  .where(
                    and(
                      eq(t.agentRuns.multiRunId, t.multiAgentRuns.id),
                      eq(t.agentRuns.status, 'running'),
                    ),
                  ),
              ),
            ),
          )
          .for('update');
        for (const multiRun of stale) await settleMultiRun(tx, multiRun.id);

        const [multiRun] = await tx
          .insert(t.multiAgentRuns)
          .values({ workspaceId, prId })
          .returning({ id: t.multiAgentRuns.id });
        const multiRunId = multiRun!.id;

        const columns = agents.map((agent, position) => ({ agent, position, runId: randomUUID() }));
        await tx.insert(t.agentRuns).values(
          columns.map(({ agent, position, runId }) => ({
            id: runId,
            workspaceId,
            agentId: agent.id,
            prId,
            provider: agent.provider,
            model: agent.model,
            status: 'running',
            source: 'local' as const,
            multiRunId,
            multiRunPosition: position,
          })),
        );
        return {
          multiRunId,
          runs: columns.map(({ agent, runId }) => ({
            run_id: runId,
            agent_id: agent.id,
            agent_name: agent.name,
          })),
        };
      });
    } catch (err) {
      if (!isActiveMultiRunViolation(err)) throw err;
      // Read after the rollback: Postgres rejects queries in an aborted transaction.
      // The newest multi-run of the PR is the one that won.
      const [active] = await this.db
        .select({ id: t.multiAgentRuns.id })
        .from(t.multiAgentRuns)
        .where(
          and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.prId, prId)),
        )
        .orderBy(desc(t.multiAgentRuns.ranAt))
        .limit(1);
      throw new MultiRunActiveError(active?.id);
    }
  }

  async getMultiRun(workspaceId: string, id: string): Promise<MultiRunSource | undefined> {
    const [header] = await this.db
      .select({
        multiRun: t.multiAgentRuns,
        prNumber: t.pullRequests.number,
        prTitle: t.pullRequests.title,
      })
      .from(t.multiAgentRuns)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
      .where(and(eq(t.multiAgentRuns.id, id), eq(t.multiAgentRuns.workspaceId, workspaceId)));
    if (!header) return undefined;

    const rows = await this.db
      .select({
        run: t.agentRuns,
        agentName: t.agents.name,
        // Name snapshot for an agent that has since been deleted.
        traceAgentName: sql<string | null>`${t.runTraces.trace}->'config'->>'agent'`,
        review: t.reviews,
      })
      .from(t.agentRuns)
      .leftJoin(
        t.agents,
        and(eq(t.agents.id, t.agentRuns.agentId), eq(t.agents.workspaceId, workspaceId)),
      )
      .leftJoin(t.runTraces, eq(t.runTraces.runId, t.agentRuns.id))
      .leftJoin(
        t.reviews,
        and(eq(t.reviews.runId, t.agentRuns.id), eq(t.reviews.workspaceId, workspaceId)),
      )
      .where(and(eq(t.agentRuns.multiRunId, id), eq(t.agentRuns.workspaceId, workspaceId)))
      .orderBy(asc(t.agentRuns.multiRunPosition));

    const reviewIds = rows.flatMap((r) => (r.review ? [r.review.id] : []));
    const findings =
      reviewIds.length === 0
        ? []
        : await this.db
            .select()
            .from(t.findings)
            .where(inArray(t.findings.reviewId, reviewIds))
            .orderBy(asc(t.findings.file), asc(t.findings.startLine), asc(t.findings.id));

    const columns = rows.map((r) =>
      toAgentColumn(
        r.run,
        r.agentName ?? r.traceAgentName ?? null,
        r.review,
        findings.filter((f) => f.reviewId === r.review?.id),
      ),
    );

    return {
      id: header.multiRun.id,
      prId: header.multiRun.prId,
      prNumber: header.prNumber,
      prTitle: header.prTitle,
      ranAt: header.multiRun.ranAt,
      finishedAt: header.multiRun.finishedAt,
      columnEnds: rows.flatMap((r) => (r.run.finishedAt ? [r.run.finishedAt] : [])),
      intentCostUsd: header.multiRun.intentCostUsd,
      columns,
    };
  }

  async listMultiRunsForPull(
    workspaceId: string,
    prId: string,
    limit: number,
  ): Promise<MultiRunListItem[]> {
    const multiRuns = await this.db
      .select({ id: t.multiAgentRuns.id, ranAt: t.multiAgentRuns.ranAt })
      .from(t.multiAgentRuns)
      .where(and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.prId, prId)))
      .orderBy(desc(t.multiAgentRuns.ranAt))
      .limit(limit);
    if (multiRuns.length === 0) return [];

    const runs = await this.db
      .select({ multiRunId: t.agentRuns.multiRunId, status: t.agentRuns.status })
      .from(t.agentRuns)
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          inArray(
            t.agentRuns.multiRunId,
            multiRuns.map((m) => m.id),
          ),
        ),
      )
      .orderBy(asc(t.agentRuns.multiRunPosition));

    return multiRuns.map((m) => ({
      id: m.id,
      ranAt: m.ranAt,
      columnStatuses: runs
        .filter((r) => r.multiRunId === m.id)
        .map((r) => r.status as MultiRunListItem['columnStatuses'][number]),
    }));
  }
}
