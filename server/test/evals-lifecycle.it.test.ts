import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { seed } from '../src/db/seed.js';
import { buildEvalApp, createAgent, newFileDiff, codeLines, workspaceIdOf } from './helpers/evals.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[evals-lifecycle] Docker not available — skipping integration tests.');
}

/** SPEC-007 AC-73, AC-74, EC-10, EC-11: boot reaping and stale-by-progress failing. */
d('eval run lifecycle (Testcontainers pg)', () => {
  let pg: PgFixture;
  let ws: string;
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    ws = await workspaceIdOf(pg.handle.db);
  });
  afterAll(async () => {
    for (const a of apps) await a.close();
    await pg?.stop();
  });

  const MIN = 60_000;

  async function suiteRun(
    agentId: string,
    status: 'queued' | 'running',
    times: { createdAt?: Date; startedAt?: Date | null; lastProgressAt?: Date | null } = {},
  ) {
    const [row] = await pg.handle.db
      .insert(t.evalSuiteRuns)
      .values({
        workspaceId: ws,
        agentId,
        agentVersion: 1,
        configSnapshot: {},
        status,
        trigger: status === 'queued' ? 'run_all' : 'agent',
        casesTotal: 1,
        ...times,
      })
      .returning();
    return row!.id;
  }

  const getRun = async (app: FastifyInstance, id: string) =>
    (await app.inject({ method: 'GET', url: `/eval-runs/${id}` })).json();

  it('fails queued and running runs (and a running single-case run) with server_restart on boot', async () => {
    const seedApp = await buildEvalApp(pg);
    apps.push(seedApp);
    const queuedAgent = await createAgent(seedApp);
    const runningAgent = await createAgent(seedApp);
    const queued = await suiteRun(queuedAgent.id, 'queued');
    const running = await suiteRun(runningAgent.id, 'running', { startedAt: new Date(), lastProgressAt: new Date() });

    const [c] = await pg.handle.db
      .insert(t.evalCases)
      .values({
        workspaceId: ws,
        ownerKind: 'agent',
        ownerId: runningAgent.id,
        name: 'single-run-case',
        caseKind: 'must_not_flag',
        source: 'manual',
        inputDiff: newFileDiff('src/x.ts', codeLines()),
        inputMeta: { title: 't', body: '' },
        expectedOutput: [],
      })
      .returning();
    const [single] = await pg.handle.db
      .insert(t.evalRuns)
      .values({ caseId: c!.id, status: 'running', suiteRunId: null })
      .returning();

    // a "restart": a fresh app over the same database
    const app = await buildEvalApp(pg);
    apps.push(app);

    for (const id of [queued, running]) {
      expect(await getRun(app, id)).toMatchObject({ status: 'failed', error: 'server_restart' });
    }
    const [after] = await pg.handle.db.select().from(t.evalRuns).where(eq(t.evalRuns.id, single!.id));
    expect(after).toMatchObject({ error: 'server_restart' });
    expect(after!.status).not.toBe('running');
  });

  it('fails a running run after 15 min without progress on read; queued and recently active runs are left alone', async () => {
    const app = await buildEvalApp(pg);
    apps.push(app);
    const [stale, queued, recent, longButProgressing] = [
      await createAgent(app),
      await createAgent(app),
      await createAgent(app),
      await createAgent(app),
    ];
    const ago = (min: number) => new Date(Date.now() - min * MIN);

    // started 40 min ago but the last case finished 16 min ago → stale
    const staleId = await suiteRun(stale.id, 'running', {
      createdAt: ago(40),
      startedAt: ago(40),
      lastProgressAt: ago(16),
    });
    // queued runs are exempt however old they are
    const queuedId = await suiteRun(queued.id, 'queued', { createdAt: ago(60) });
    const recentId = await suiteRun(recent.id, 'running', { startedAt: ago(2), lastProgressAt: ago(1) });
    // EC-10: running for 40 min overall, but progressing 1 min ago
    const longId = await suiteRun(longButProgressing.id, 'running', {
      createdAt: ago(40),
      startedAt: ago(40),
      lastProgressAt: ago(1),
    });

    expect(await getRun(app, staleId)).toMatchObject({ status: 'failed', error: 'stale_run' });
    expect(await getRun(app, queuedId)).toMatchObject({ status: 'queued', error: null });
    expect(await getRun(app, recentId)).toMatchObject({ status: 'running' });
    expect(await getRun(app, longId)).toMatchObject({ status: 'running' });
  });

  it('frees the agent after a stale failure so a new run can start', async () => {
    const app = await buildEvalApp(pg, { llm: {} });
    apps.push(app);
    const agent = await createAgent(app);
    await suiteRun(agent.id, 'running', {
      createdAt: new Date(Date.now() - 40 * MIN),
      startedAt: new Date(Date.now() - 40 * MIN),
      lastProgressAt: new Date(Date.now() - 16 * MIN),
    });
    // The start reaps first: the answer is "no cases", not "run in progress" (409).
    const res = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('no_eval_cases');
  });
});
