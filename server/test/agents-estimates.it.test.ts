import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { buildEvalApp, createAgent, workspaceIdOf } from './helpers/evals.js';

/** SPEC-008 AC-34…AC-36, EC-2: run estimates on `GET /agents`. */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('agent run estimates (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let ws: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    ws = await workspaceIdOf(pg.handle.db);
    app = await buildEvalApp(pg);
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  /** `minute` orders the runs: a higher minute is newer. */
  async function addRun(
    agentId: string,
    minute: number,
    over: Partial<typeof t.agentRuns.$inferInsert> = {},
  ) {
    await pg.handle.db.insert(t.agentRuns).values({
      workspaceId: ws,
      agentId,
      provider: 'openai',
      model: 'gpt-4.1',
      status: 'done',
      source: 'local',
      durationMs: 1000,
      costUsd: 0.01,
      ranAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
      ...over,
    });
  }

  async function estimateOf(agentId: string) {
    const res = await app.inject({ method: 'GET', url: '/agents' });
    expect(res.statusCode).toBe(200);
    return (res.json() as { id: string }[]).find((a) => a.id === agentId) as unknown as {
      has_history: boolean;
      est_duration_ms: number | null;
      est_cost_usd: number | null;
    };
  }

  it('averages the latest 10 local done runs on the current provider and model (AC-34)', async () => {
    const { id } = await createAgent(app);
    // Two old outliers fall outside the window of 10.
    for (const minute of [0, 1]) await addRun(id, minute, { durationMs: 900_000, costUsd: 9 });
    // The 10 counted runs: 1000…10000 ms, 0.01…0.10 USD.
    for (let i = 1; i <= 10; i++) await addRun(id, 1 + i, { durationMs: i * 1000, costUsd: i / 100 });
    // Newer runs that must not count.
    const huge = { durationMs: 900_000, costUsd: 9 };
    await addRun(id, 30, { ...huge, status: 'failed' });
    await addRun(id, 31, { ...huge, status: 'cancelled' });
    await addRun(id, 32, { ...huge, status: 'running' });
    await addRun(id, 33, { ...huge, source: 'ci' });
    await addRun(id, 34, { ...huge, model: 'gpt-old' });
    await addRun(id, 35, { ...huge, provider: 'anthropic' });

    const estimate = await estimateOf(id);

    expect(estimate.has_history).toBe(true);
    expect(estimate.est_duration_ms).toBeCloseTo(5500);
    expect(estimate.est_cost_usd).toBeCloseTo(0.055);
  });

  it('reports no history for an agent without a matching run (AC-35, EC-2)', async () => {
    const { id } = await createAgent(app);
    await addRun(id, 1, { status: 'failed' });
    await addRun(id, 2, { model: 'gpt-old' });

    expect(await estimateOf(id)).toMatchObject({
      has_history: false,
      est_duration_ms: null,
      est_cost_usd: null,
    });
  });

  it('keeps the time estimate but no cost when none of the runs has a known cost (AC-36)', async () => {
    const { id } = await createAgent(app);
    await addRun(id, 1, { durationMs: 2000, costUsd: null });
    await addRun(id, 2, { durationMs: 4000, costUsd: null });

    expect(await estimateOf(id)).toMatchObject({
      has_history: true,
      est_duration_ms: 3000,
      est_cost_usd: null,
    });
  });
});
