import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { MultiAgentRun } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import { seedMultiAgentDemo } from '../src/db/seed-multi-agent.js';
import * as t from '../src/db/schema.js';
import { buildEvalApp } from './helpers/evals.js';

/** SPEC-008 NFR-9, NFR-12: the demo multi-run of PR #482 the e2e flow opens. */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('seedMultiAgentDemo (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance | undefined;

  beforeAll(async () => {
    pg = await startPg();
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  it('adds one finished three-agent multi-run, once, and only through this command', async () => {
    const { workspaceId } = await seed(pg.handle.db);
    // The seed routine the other integration tests reuse stays without it.
    expect(await pg.handle.db.select().from(t.multiAgentRuns)).toEqual([]);

    await seedMultiAgentDemo(pg.handle.db, workspaceId);
    await seedMultiAgentDemo(pg.handle.db, workspaceId);
    app = await buildEvalApp(pg);

    const multiRuns = await pg.handle.db.select().from(t.multiAgentRuns);
    expect(multiRuns).toHaveLength(1);
    const res = await app.inject({ method: 'GET', url: `/multi-agent-runs/${multiRuns[0]!.id}` });
    expect(res.statusCode).toBe(200);
    const run = res.json() as MultiAgentRun;

    expect(run).toMatchObject({ pr_number: 482, status: 'done', intent_cost_usd: 0 });
    expect(run.elapsed_ms).toEqual(expect.any(Number));
    expect(run.columns.map((c) => [c.agent_name, c.status])).toEqual([
      ['General Reviewer', 'done'],
      ['Security Reviewer', 'done'],
      ['Performance Reviewer', 'done'],
    ]);
    expect(run.groups.some((g) => g.is_conflict)).toBe(true);

    const agents = (await app.inject({ method: 'GET', url: '/agents' })).json() as {
      name: string;
      has_history: boolean;
    }[];
    for (const column of run.columns) {
      expect(agents.find((a) => a.name === column.agent_name)?.has_history).toBe(true);
    }

    // The PR page keeps showing the sample review as the newest one.
    const [pr] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, run.pr_id));
    const reviews = (await app.inject({ method: 'GET', url: `/pulls/${pr!.id}/reviews` })).json() as {
      model: string;
    }[];
    expect(reviews[0]!.model).toBe('seed');
  });
});
