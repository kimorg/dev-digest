import { and, asc, eq, inArray } from 'drizzle-orm';
import type { RunTrace } from '@devdigest/shared';
import type { Db } from './client.js';
import * as t from './schema.js';

/**
 * Demo multi-agent run on PR #482 (SPEC-008 NFR-9): three `done` columns with
 * one severity conflict and one "did not flag" group. Also gives those agents a
 * run history. Called by the `pnpm db:seed` CLI only.
 */

const DEMO_REPO = 'acme/payments-api';
const DEMO_PR_NUMBER = 482;
const DAY_MS = 86_400_000;

type DemoFinding = Omit<typeof t.findings.$inferInsert, 'reviewId'>;

interface DemoColumn {
  agentName: string;
  durationMs: number;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  verdict: string;
  score: number;
  blockers: number;
  summary: string;
  findings: DemoFinding[];
}

const secretFinding = (severity: string, title: string, confidence: number): DemoFinding => ({
  file: 'src/config.ts',
  startLine: 12,
  endLine: 12,
  severity,
  category: 'security',
  title,
  rationale: 'Line 12 holds a literal Stripe secret key.',
  suggestion: 'Read the key from an environment variable and rotate it.',
  confidence,
});

const queryFinding = (title: string, confidence: number): DemoFinding => ({
  file: 'src/api/users.ts',
  startLine: 45,
  endLine: 52,
  severity: 'WARNING',
  category: 'perf',
  title,
  rationale: 'The loop issues one query per user.',
  suggestion: 'Use a single IN query and group in memory.',
  confidence,
});

const DEMO_COLUMNS: DemoColumn[] = [
  {
    agentName: 'General Reviewer',
    durationMs: 7_200,
    costUsd: 0.0021,
    tokensIn: 3_100,
    tokensOut: 420,
    verdict: 'request_changes',
    score: 68,
    blockers: 0,
    summary: 'The limiter is sound; a secret in config and a per-user query need attention.',
    findings: [
      secretFinding('WARNING', 'Secret value committed in config', 0.9),
      queryFinding('Per-user query inside the list loop', 0.82),
    ],
  },
  {
    agentName: 'Security Reviewer',
    durationMs: 9_000,
    costUsd: 0.0026,
    tokensIn: 3_250,
    tokensOut: 380,
    verdict: 'request_changes',
    score: 52,
    blockers: 1,
    summary: 'A live secret key is committed and must be rotated before merge.',
    findings: [secretFinding('CRITICAL', 'Hardcoded Stripe secret key', 0.98)],
  },
  {
    agentName: 'Performance Reviewer',
    durationMs: 8_100,
    costUsd: 0.0019,
    tokensIn: 3_050,
    tokensOut: 350,
    verdict: 'comment',
    score: 74,
    blockers: 0,
    summary: 'One N+1 query in the user list endpoint.',
    findings: [queryFinding('N+1 query in user list endpoint', 0.88)],
  },
];

export async function seedMultiAgentDemo(db: Db, workspaceId: string): Promise<void> {
  const [pr] = await db
    .select({ id: t.pullRequests.id, number: t.pullRequests.number })
    .from(t.pullRequests)
    .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
    .where(
      and(
        eq(t.repos.workspaceId, workspaceId),
        eq(t.repos.fullName, DEMO_REPO),
        eq(t.pullRequests.number, DEMO_PR_NUMBER),
      ),
    );
  if (!pr) return;

  const [existing] = await db
    .select({ id: t.multiAgentRuns.id })
    .from(t.multiAgentRuns)
    .where(
      and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.prId, pr.id)),
    );
  if (existing) return;

  const agents = await db
    .select()
    .from(t.agents)
    .where(
      and(
        eq(t.agents.workspaceId, workspaceId),
        inArray(
          t.agents.name,
          DEMO_COLUMNS.map((c) => c.agentName),
        ),
      ),
    );
  const columns = DEMO_COLUMNS.flatMap((column) => {
    const agent = agents.find((a) => a.name === column.agentName);
    return agent ? [{ ...column, agent }] : [];
  });
  if (columns.length !== DEMO_COLUMNS.length) return;

  const ranAt = new Date(Date.now() - DAY_MS);
  const finishedAt = new Date(ranAt.getTime() + Math.max(...columns.map((c) => c.durationMs)));

  // The seeded sample review must stay the PR's newest one.
  const [sample] = await db
    .select({ createdAt: t.reviews.createdAt })
    .from(t.reviews)
    .where(and(eq(t.reviews.prId, pr.id), eq(t.reviews.model, 'seed')))
    .orderBy(asc(t.reviews.createdAt))
    .limit(1);
  const reviewedAt = new Date(
    Math.min(finishedAt.getTime(), (sample?.createdAt.getTime() ?? Infinity) - 1_000),
  );

  await db.transaction(async (tx) => {
    const [multiRun] = await tx
      .insert(t.multiAgentRuns)
      .values({ workspaceId, prId: pr.id, ranAt, finishedAt, intentCostUsd: 0 })
      .returning({ id: t.multiAgentRuns.id });

    for (const [position, column] of columns.entries()) {
      const { agent, findings } = column;
      const grounding = `${findings.length}/${findings.length} passed`;
      const [run] = await tx
        .insert(t.agentRuns)
        .values({
          workspaceId,
          agentId: agent.id,
          prId: pr.id,
          ranAt,
          provider: agent.provider,
          model: agent.model,
          durationMs: column.durationMs,
          tokensIn: column.tokensIn,
          tokensOut: column.tokensOut,
          costUsd: column.costUsd,
          status: 'done',
          source: 'local',
          findingsCount: findings.length,
          grounding,
          score: column.score,
          blockers: column.blockers,
          multiRunId: multiRun!.id,
          multiRunPosition: position,
          finishedAt: new Date(ranAt.getTime() + column.durationMs),
        })
        .returning({ id: t.agentRuns.id });

      const [review] = await tx
        .insert(t.reviews)
        .values({
          workspaceId,
          prId: pr.id,
          agentId: agent.id,
          runId: run!.id,
          kind: 'review',
          verdict: column.verdict,
          summary: column.summary,
          score: column.score,
          model: agent.model,
          createdAt: reviewedAt,
        })
        .returning({ id: t.reviews.id });
      await tx.insert(t.findings).values(findings.map((f) => ({ ...f, reviewId: review!.id })));

      const trace: RunTrace = {
        config: {
          agent: agent.name,
          version: String(agent.version),
          provider: agent.provider,
          model: agent.model,
          pr: pr.number,
          source: 'local',
        },
        stats: {
          duration_ms: column.durationMs,
          tokens_in: column.tokensIn,
          tokens_out: column.tokensOut,
          cost_usd: column.costUsd,
          findings: findings.length,
          grounding,
        },
        prompt_assembly: { system: agent.systemPrompt, user: '' },
        tool_calls: [],
        raw_output: '',
        memory_pulled: [],
        specs_read: [],
        log: [],
      };
      await tx.insert(t.runTraces).values({ runId: run!.id, trace });
    }
  });
}
