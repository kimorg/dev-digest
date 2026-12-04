import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { seed } from '../src/db/seed.js';
import { buildEvalApp, caseBody, errorOf, workspaceIdOf } from './helpers/evals.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[evals-rate-limit] Docker not available — skipping integration tests.');
}

const MISSING = '00000000-0000-4000-8000-000000000000';

/**
 * SPEC-007 AC-68…AC-71, AC-77, EC-21, NFR-4. The rate limiter is off under NODE_ENV=test, so
 * these suites boot the app as `development`. Each test gets a fresh app (fresh counters).
 * Requests for a missing agent / case answer 404 — they still count against the limit.
 */
d('eval rate limits (Testcontainers pg)', () => {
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

  async function devApp() {
    const app = await buildEvalApp(pg, { config: { nodeEnv: 'development', logLevel: 'silent' } });
    apps.push(app);
    return app;
  }

  /** Sends `limit` requests that must not be limited, then one that must be 429 `rate_limited`. */
  async function expectLimit(send: () => Promise<{ statusCode: number; json: () => unknown }>, limit: number) {
    for (let i = 0; i < limit; i++) {
      const res = await send();
      expect([i, res.statusCode]).not.toEqual([i, 429]);
    }
    const over = await send();
    expect(over.statusCode).toBe(429);
    expect(errorOf(over).code).toBe('rate_limited');
  }

  it('limits eval run starts to 5 per minute', async () => {
    const app = await devApp();
    await expectLimit(() => app.inject({ method: 'POST', url: `/agents/${MISSING}/eval-runs` }), 5);
  });

  it('limits run-all to 2 per minute', async () => {
    const app = await devApp();
    await expectLimit(() => app.inject({ method: 'POST', url: '/eval-runs/run-all' }), 2);
  });

  it('limits single-case runs to 20 per minute', async () => {
    const app = await devApp();
    await expectLimit(() => app.inject({ method: 'POST', url: `/eval-cases/${MISSING}/runs` }), 20);
  });

  it('limits dry runs to 20 per minute', async () => {
    const app = await devApp();
    const { name: _n, ...payload } = caseBody('src/rl.ts');
    void _n;
    await expectLimit(
      () => app.inject({ method: 'POST', url: `/agents/${MISSING}/eval-cases/dry-run`, payload }),
      20,
    );
  });

  it('never limits the polled reads, even past the global 120 requests per minute', async () => {
    const app = await devApp();
    const [agent] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.name, 'Security Reviewer'));
    const [run] = await pg.handle.db
      .insert(t.evalSuiteRuns)
      .values({
        workspaceId: ws,
        agentId: agent!.id,
        agentVersion: 1,
        configSnapshot: {},
        status: 'completed',
        trigger: 'agent',
      })
      .returning();

    for (let i = 0; i < 150; i++) {
      const [a, b] = await Promise.all([
        app.inject({ method: 'GET', url: `/eval-runs/${run!.id}` }),
        app.inject({ method: 'GET', url: `/agents/${agent!.id}/eval-cases` }),
      ]);
      if (a.statusCode !== 200 || b.statusCode !== 200) {
        throw new Error(`poll ${i}: ${a.statusCode} / ${b.statusCode}`);
      }
    }
  });
});
