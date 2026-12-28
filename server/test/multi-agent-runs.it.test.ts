import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { MultiAgentRun, Review } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForRunTrace } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig, type AppConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import {
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
  type MockLLMOptions,
} from '../src/adapters/mocks.js';
import { MultiRunRepository } from '../src/modules/reviews/repository/multi-run.repo.js';

/**
 * SPEC-008 multi-agent run over HTTP and Postgres. Held model calls (`holdBySchema`) keep a run
 * `running` until the test releases it; no network, no real model.
 */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = (over: Partial<AppConfig> = {}): AppConfig => ({
  ...loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
  ...over,
});

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  debug: true,
   redisUrl: x,`;

const REVIEW: Review = {
  verdict: 'comment',
  summary: 'Debug flag left on.',
  score: 70,
  findings: [
    {
      id: 'f1',
      severity: 'WARNING',
      category: 'bug',
      title: 'Debug flag enabled',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'Debug output leaks internals.',
      confidence: 0.9,
      kind: 'finding',
    },
  ],
};
const INTENT = { intent: 'Add a debug flag', in_scope: ['config'], out_of_scope: ['docs'] };
const FIXTURES: MockLLMOptions = { structuredBySchema: { Intent: INTENT, Review: REVIEW } };

/** A promise a test resolves by hand. */
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((r) => (release = r));
  return { promise, release };
}

async function until(check: () => Promise<boolean> | boolean, what: string, timeoutMs = 15_000) {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

d('multi-agent runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let ws: string;
  let otherWs: string;
  let seq = 0;
  const apps: FastifyInstance[] = [];
  const releases: (() => void)[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    ws = (await pg.handle.db.select().from(t.workspaces))[0]!.id;
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other-team' }).returning();
    otherWs = other!.id;
  });
  // A failed test must not leave a held call that the next app boot would have to reap.
  afterEach(async () => {
    releases.splice(0).forEach((release) => release());
    for (const app of apps.splice(0)) await app.close();
  });
  afterAll(async () => {
    await pg?.stop();
  });

  interface Providers {
    openai?: MockLLMOptions;
    anthropic?: MockLLMOptions;
    openrouter?: MockLLMOptions;
  }

  async function makeApp(providers: Providers = {}, over: Partial<AppConfig> = {}) {
    const llm = {
      openai: new MockLLMProvider('openai', providers.openai ?? FIXTURES),
      anthropic: new MockLLMProvider('anthropic', providers.anthropic ?? FIXTURES),
      openrouter: new MockLLMProvider('openai', providers.openrouter ?? FIXTURES),
    };
    const app = await buildApp({
      config: config(over),
      db: pg.handle.db,
      overrides: {
        git: new MockGitClient({ diff: DIFF }),
        github: new MockGitHubClient(),
        secrets: new MockSecretsProvider({}),
        llm,
      },
    });
    apps.push(app);
    return { app, llm };
  }

  /** Provider options whose Review calls wait until `release()`. */
  function held() {
    const g = gate();
    releases.push(g.release);
    return { options: { ...FIXTURES, holdBySchema: { Review: g.promise } }, release: g.release };
  }

  async function makePr(workspaceId = ws) {
    const name = `multi-api-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 7,
        title: 'Add a debug flag',
        author: 'marisa.koch',
        branch: 'feat/debug',
        base: 'main',
        headSha: 'a1b2c3d4',
        status: 'needs_review',
        body: 'Add a debug flag to the configuration so that operators can trace requests.',
      })
      .returning();
    return pr!;
  }

  async function makeAgent(app: FastifyInstance, provider: 'openai' | 'anthropic' = 'openai') {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: `Multi ${seq++}`, provider, model: 'gpt-4.1', system_prompt: 'Review.' },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; name: string };
  }

  async function foreignAgent() {
    const [agent] = await pg.handle.db
      .insert(t.agents)
      .values({
        workspaceId: otherWs,
        name: `Foreign ${seq++}`,
        provider: 'openai',
        model: 'gpt-4.1',
        systemPrompt: 'x',
      })
      .returning();
    return agent!.id;
  }

  const start = (app: FastifyInstance, prId: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload });

  interface Started {
    multi_run_id: string;
    pr_id: string;
    runs: { run_id: string; agent_id: string; agent_name: string }[];
  }

  async function startMulti(app: FastifyInstance, prId: string, agents: { id: string }[]) {
    const res = await start(app, prId, { agentIds: agents.map((a) => a.id) });
    expect([res.statusCode, res.body]).toEqual([200, expect.any(String)]);
    return res.json() as Started;
  }

  async function getMulti(app: FastifyInstance, id: string) {
    const res = await app.inject({ method: 'GET', url: `/multi-agent-runs/${id}` });
    expect(res.statusCode).toBe(200);
    return res.json() as MultiAgentRun;
  }

  /** The trace is the last thing a run writes: once every run has one, nothing is in flight. */
  async function waitTraces(app: FastifyInstance, runIds: string[]) {
    for (const id of runIds) await waitForRunTrace(app, id, { timeoutMs: 15_000 });
  }

  async function settled(app: FastifyInstance, started: Started) {
    await waitTraces(app, started.runs.map((r) => r.run_id));
    return getMulti(app, started.multi_run_id);
  }

  const rowsOfPr = async (prId: string) => ({
    multiRuns: await pg.handle.db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.prId, prId)),
    runs: await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, prId)),
  });
  const runRow = async (id: string) =>
    (await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, id)))[0]!;
  const reviewsOfRun = (id: string) =>
    pg.handle.db.select().from(t.reviews).where(eq(t.reviews.runId, id));
  const errorOf = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string; details?: Record<string, unknown> } }).error;
  const status = async (app: FastifyInstance, url: string, method: 'GET' | 'POST' = 'GET') =>
    (await app.inject({ method, url })).statusCode;

  // ---- start + read --------------------------------------------------------

  it('starts a multi-run and serves it with columns in request order (AC-1, AC-2, AC-25, AC-28, AC-30, AC-33)', async () => {
    const { app } = await makeApp();
    const pr = await makePr();
    const first = await makeAgent(app);
    const second = await makeAgent(app, 'anthropic');
    const third = await makeAgent(app);
    const order = [third, first, second]; // not the creation order

    const started = await startMulti(app, pr.id, order);

    expect(started.pr_id).toBe(pr.id);
    expect(started.runs.map((r) => [r.agent_id, r.agent_name])).toEqual(order.map((a) => [a.id, a.name]));

    const run = await settled(app, started);
    const { multiRuns, runs } = await rowsOfPr(pr.id);
    expect(multiRuns.map((m) => m.id)).toEqual([started.multi_run_id]);
    expect(
      runs
        .sort((a, b) => a.multiRunPosition! - b.multiRunPosition!)
        .map((r) => [r.id, r.multiRunId, r.multiRunPosition]),
    ).toEqual(started.runs.map((r, i) => [r.run_id, started.multi_run_id, i]));

    expect(run).toMatchObject({
      id: started.multi_run_id,
      pr_id: pr.id,
      pr_number: 7,
      pr_title: 'Add a debug flag',
      status: 'done',
      agent_count: 3,
      cost_incomplete: false,
    });
    expect(run.columns.map((c) => c.run_id)).toEqual(started.runs.map((r) => r.run_id));
    expect(run.columns[0]).toMatchObject({
      agent_id: third.id,
      agent_name: third.name,
      status: 'done',
      error: null,
      summary: 'Debug flag left on.',
      findings: [{ title: 'Debug flag enabled', file: 'src/config.ts', start_line: 11, state: 'pending' }],
    });
    expect(run.groups).toHaveLength(1);
    expect(run.total_cost_usd).toBeCloseTo(0.003);
    expect(run.intent_cost_usd).toBeCloseTo(0.001); // the mock's cost of the one intent call
    // Elapsed = creation → the last column's end (AC-28).
    const lastEnd = Math.max(...runs.map((r) => r.finishedAt!.getTime()));
    expect(Math.abs(run.elapsed_ms! - (lastEnd - multiRuns[0]!.ranAt.getTime()))).toBeLessThanOrEqual(1);

    // Same PR, unchanged: the stored intent is reused, so this multi-run paid nothing for it.
    const again = await settled(app, await startMulti(app, pr.id, [first, second]));
    expect(again.intent_cost_usd).toBe(0);
  });

  it('keeps the {agentId} and {all} forms: same response shape, no multi-run (AC-14)', async () => {
    const { app } = await makeApp();
    const agent = await makeAgent(app);

    for (const payload of [{ agentId: agent.id }, { all: true }]) {
      const pr = await makePr();
      const res = await start(app, pr.id, payload);
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(Object.keys(body).sort()).toEqual(['pr_id', 'reviews', 'runs']);
      expect(body.runs.length).toBeGreaterThanOrEqual(1);
      await waitTraces(app, body.runs.map((r: { run_id: string }) => r.run_id));
      const { multiRuns, runs } = await rowsOfPr(pr.id);
      expect(multiRuns).toEqual([]);
      expect(runs.every((r) => r.multiRunId === null)).toBe(true);
    }
  });

  // ---- rejected requests ---------------------------------------------------

  it('rejects a bad agentIds request with its code and stores nothing (AC-3…AC-9, AC-128)', async () => {
    const { app } = await makeApp();
    const pr = await makePr();
    const foreignPr = await makePr(otherWs);
    const a = await makeAgent(app);
    const b = await makeAgent(app);
    const off = await makeAgent(app);
    await app.inject({ method: 'PUT', url: `/agents/${off.id}`, payload: { enabled: false } });
    const foreign = await foreignAgent();
    const nine = Array.from({ length: 9 }, () => randomUUID());

    const cases: [string, string, Record<string, unknown>, number, string][] = [
      ['no id', pr.id, { agentIds: [] }, 400, 'multi_run_too_few_agents'],
      ['one id', pr.id, { agentIds: [a.id] }, 400, 'multi_run_too_few_agents'],
      ['nine ids', pr.id, { agentIds: nine }, 400, 'multi_run_too_many_agents'],
      ['duplicates', pr.id, { agentIds: [a.id, a.id] }, 400, 'duplicate_agent_ids'],
      ['with agentId', pr.id, { agentIds: [a.id, b.id], agentId: a.id }, 400, 'invalid_run_request'],
      ['with all', pr.id, { agentIds: [a.id, b.id], all: true }, 400, 'invalid_run_request'],
      ['not a uuid', pr.id, { agentIds: ['not-a-uuid'] }, 422, 'validation_error'],
      ['unknown agent', pr.id, { agentIds: [a.id, randomUUID()] }, 404, 'not_found'],
      ['foreign agent', pr.id, { agentIds: [a.id, foreign] }, 404, 'not_found'],
      ['disabled agent', pr.id, { agentIds: [a.id, off.id] }, 400, 'agent_disabled'],
      ['unknown PR', randomUUID(), { agentIds: [a.id, b.id] }, 404, 'not_found'],
      ['foreign PR', foreignPr.id, { agentIds: [a.id, b.id] }, 404, 'not_found'],
    ];
    for (const [name, prId, payload, code, errorCode] of cases) {
      // A fresh app per case would be slow; the limiter is off under NODE_ENV=test.
      const res = await start(app, prId, payload);
      expect([name, res.statusCode, errorOf(res).code]).toEqual([name, code, errorCode]);
      if (errorCode === 'agent_disabled') expect(errorOf(res).details).toEqual({ agent_ids: [off.id] });
      for (const id of [pr.id, foreignPr.id]) {
        const rows = await rowsOfPr(id);
        expect([name, rows.multiRuns.length, rows.runs.length]).toEqual([name, 0, 0]);
      }
    }
  });

  // ---- one active multi-run per PR ----------------------------------------

  it('answers 409 with the active multi-run id while one is running (AC-10)', async () => {
    const hold = held();
    const { app } = await makeApp({ openai: hold.options });
    const pr = await makePr();
    const agents = [await makeAgent(app), await makeAgent(app)];
    const first = await startMulti(app, pr.id, agents);

    const second = await start(app, pr.id, { agentIds: agents.map((a) => a.id) });

    expect(second.statusCode).toBe(409);
    expect(errorOf(second).code).toBe('multi_run_active');
    expect(errorOf(second).details).toEqual({ multi_run_id: first.multi_run_id });
    expect((await rowsOfPr(pr.id)).multiRuns).toHaveLength(1);
    hold.release();
    await settled(app, first);
  });

  it('creates exactly one multi-run for two simultaneous requests (AC-11, EC-15)', async () => {
    const hold = held();
    const { app } = await makeApp({ openai: hold.options });
    const pr = await makePr();
    const agents = [await makeAgent(app), await makeAgent(app)];
    const agentIds = agents.map((a) => a.id);

    const both = await Promise.all([
      start(app, pr.id, { agentIds }),
      start(app, pr.id, { agentIds }),
    ]);

    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const winner = both.find((r) => r.statusCode === 200)!.json() as Started;
    const loser = both.find((r) => r.statusCode === 409)!;
    expect(errorOf(loser).details).toEqual({ multi_run_id: winner.multi_run_id });
    const rows = await rowsOfPr(pr.id);
    expect(rows.multiRuns).toHaveLength(1);
    expect(rows.runs).toHaveLength(2);
    hold.release();
    await settled(app, winner);
  });

  it('stores neither the multi-run nor any agent run when one insert fails (AC-13)', async () => {
    const { app } = await makeApp();
    const pr = await makePr();
    const agent = await makeAgent(app);
    const real = { id: agent.id, name: agent.name, provider: 'openai', model: 'gpt-4.1' };

    await expect(
      new MultiRunRepository(pg.handle.db).createMultiRun({
        workspaceId: ws,
        prId: pr.id,
        agents: [real, { ...real, id: randomUUID() }], // violates the agent FK
      }),
    ).rejects.toThrow();

    const rows = await rowsOfPr(pr.id);
    expect([rows.multiRuns.length, rows.runs.length]).toEqual([0, 0]);
  });

  // ---- cancel race ---------------------------------------------------------

  it('keeps a cancelled column cancelled when its model answer arrives later (AC-19…AC-21, AC-28, AC-124)', async () => {
    const hold = held();
    const { app } = await makeApp({ openai: hold.options });
    const pr = await makePr();
    const started = await startMulti(app, pr.id, [await makeAgent(app), await makeAgent(app)]);
    const [a, b] = started.runs.map((r) => r.run_id) as [string, string];

    expect(await status(app, `/runs/${a}/cancel`, 'POST')).toBe(200);
    expect((await getMulti(app, started.multi_run_id)).columns.map((c) => c.status)).toEqual([
      'cancelled',
      'running',
    ]);
    hold.release();
    const run = await settled(app, started);

    expect((await runRow(a)).status).toBe('cancelled');
    expect(await reviewsOfRun(a)).toEqual([]);
    expect(run.columns.map((c) => [c.status, c.findings.length])).toEqual([
      ['cancelled', 0],
      ['done', 1],
    ]);
    expect(run.groups.flatMap((g) => g.findings)).toHaveLength(1);
    expect(run.status).toBe('partial');
    expect(run.elapsed_ms).toEqual(expect.any(Number));

    // Neither the saved trace nor the event stream presents the discarded answer as a result.
    const trace = await waitForRunTrace(app, a);
    expect(trace.stats).toMatchObject({ findings: 0, tokens_in: 0, tokens_out: 0, cost_usd: null });
    expect(trace.raw_output).toBe('');
    const stream = (await app.inject({ method: 'GET', url: `/runs/${a}/events` })).body;
    for (const text of [JSON.stringify(trace), stream]) {
      expect(text).toContain('Cancellation requested'); // the run's own log, not an empty one
      for (const absent of ['Persisted review', 'Run complete', REVIEW.summary, REVIEW.findings[0]!.title]) {
        expect(text).not.toContain(absent);
      }
    }
    const listed = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/runs` })).json() as {
      run_id: string;
      status: string;
      findings_count: number | null;
    }[];
    const cancelledRun = listed.find((r) => r.run_id === a)!;
    expect(cancelledRun.status).toBe('cancelled');
    expect(cancelledRun.findings_count ?? 0).toBe(0);

    // The first terminal status also wins against a later cancel.
    expect(await status(app, `/runs/${b}/cancel`, 'POST')).toBe(200);
    expect((await runRow(b)).status).toBe('done');
  });

  it('keeps a cancelled column cancelled when its model call fails later (AC-124, EC-24)', async () => {
    const hold = held();
    const { app } = await makeApp({
      anthropic: {
        ...hold.options,
        structuredBySchema: undefined,
        structuredFn: () => {
          throw new Error('late provider failure');
        },
      },
    });
    const pr = await makePr();
    const started = await startMulti(app, pr.id, [
      await makeAgent(app, 'anthropic'),
      await makeAgent(app),
    ]);
    const [a] = started.runs.map((r) => r.run_id) as [string];

    expect(await status(app, `/runs/${a}/cancel`, 'POST')).toBe(200);
    hold.release();
    const run = await settled(app, started);

    expect(run.columns.map((c) => c.status)).toEqual(['cancelled', 'done']);
    expect(run.columns[0]!.error).toBeNull();
  });

  // ---- workspace scoping ---------------------------------------------------

  it("answers 404 for cancel and trace of another workspace's run and leaves it untouched (AC-120)", async () => {
    const { app } = await makeApp();
    const pr = await makePr(otherWs);
    const [run] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId: otherWs, prId: pr.id, status: 'running' })
      .returning();
    await pg.handle.db.insert(t.runTraces).values({ runId: run!.id, trace: { log: [] } });

    expect(await status(app, `/runs/${run!.id}/cancel`, 'POST')).toBe(404);
    expect(await status(app, `/runs/${run!.id}/trace`)).toBe(404);
    expect((await runRow(run!.id)).status).toBe('running');
  });

  // ---- read model ----------------------------------------------------------

  const HOUR = 3_600_000;
  async function insertMultiRun(
    prId: string,
    over: Partial<typeof t.multiAgentRuns.$inferInsert> = {},
    workspaceId = ws,
  ) {
    const [row] = await pg.handle.db
      .insert(t.multiAgentRuns)
      .values({ workspaceId, prId, ranAt: new Date(Date.now() - HOUR), finishedAt: new Date(), ...over })
      .returning();
    return row!;
  }

  it('lists the PR multi-runs newest first, at most 10 by default (AC-31)', async () => {
    const { app } = await makeApp();
    const pr = await makePr();
    const list = async (query = '') => {
      const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/multi-agent-runs${query}` });
      expect(res.statusCode).toBe(200);
      return res.json() as { id: string; ran_at: string; status: string; agent_count: number }[];
    };
    expect(await list()).toEqual([]);

    const newestFirst: string[] = [];
    for (let i = 11; i >= 1; i--) {
      const ranAt = new Date(Date.UTC(2026, 0, 12 - i));
      newestFirst.unshift((await insertMultiRun(pr.id, { ranAt, finishedAt: ranAt })).id);
    }
    const newest = newestFirst[0]!;
    await pg.handle.db.insert(t.agentRuns).values([
      { workspaceId: ws, prId: pr.id, multiRunId: newest, multiRunPosition: 0, status: 'done' },
      { workspaceId: ws, prId: pr.id, multiRunId: newest, multiRunPosition: 1, status: 'failed' },
    ]);

    const all = await list();
    expect(all.map((m) => m.id)).toEqual(newestFirst.slice(0, 10));
    expect(all[0]).toEqual({ id: newest, ran_at: expect.any(String), status: 'partial', agent_count: 2 });
    expect((await list('?limit=1')).map((m) => m.id)).toEqual([newest]);
    expect(await list('?limit=20')).toHaveLength(11);
  });

  it('answers 404 for an unknown or foreign multi-run and PR (AC-26, AC-121)', async () => {
    const { app } = await makeApp();
    const foreignPr = await makePr(otherWs);
    const foreignMulti = await insertMultiRun(foreignPr.id, {}, otherWs);

    for (const url of [
      `/multi-agent-runs/${randomUUID()}`,
      `/multi-agent-runs/${foreignMulti.id}`,
      `/pulls/${randomUUID()}/multi-agent-runs`,
      `/pulls/${foreignPr.id}/multi-agent-runs`,
    ]) {
      expect([url, await status(app, url)]).toEqual([url, 404]);
    }
  });

  it('names a deleted agent from its trace, or null without one (AC-32, EC-11)', async () => {
    const { app } = await makeApp();
    const pr = await makePr();
    const agents = [await makeAgent(app), await makeAgent(app)];
    const started = await startMulti(app, pr.id, agents);
    await settled(app, started);
    await pg.handle.db.delete(t.runTraces).where(eq(t.runTraces.runId, started.runs[1]!.run_id));

    for (const agent of agents) {
      expect((await app.inject({ method: 'DELETE', url: `/agents/${agent.id}` })).statusCode).toBe(200);
    }

    const run = await getMulti(app, started.multi_run_id);
    expect(run.columns.map((c) => [c.agent_id, c.agent_name])).toEqual([
      [null, agents[0]!.name],
      [null, null],
    ]);
  });

  it('fails running columns with no error text after a server restart (AC-84, EC-13)', async () => {
    const { app } = await makeApp();
    const pr = await makePr();
    const multi = await insertMultiRun(pr.id, { finishedAt: null });
    await pg.handle.db.insert(t.agentRuns).values(
      [0, 1].map((i) => ({
        workspaceId: ws,
        prId: pr.id,
        multiRunId: multi.id,
        multiRunPosition: i,
        status: 'running',
      })),
    );
    expect((await getMulti(app, multi.id)).status).toBe('running');

    const { app: restarted } = await makeApp();

    const run = await getMulti(restarted, multi.id);
    expect(run.columns.map((c) => [c.status, c.error])).toEqual([
      ['failed', null],
      ['failed', null],
    ]);
    expect(run.status).toBe('failed');
    expect(run.elapsed_ms).toEqual(expect.any(Number));
  });

  // ---- error text ----------------------------------------------------------

  it('never exposes a secret from a provider error: column, trace, run list, SSE (AC-119, AC-122)', async () => {
    const { app } = await makeApp({
      anthropic: {
        structuredFn: () => {
          throw new Error('401 Authorization: Bearer sk-test-SECRET');
        },
      },
    });
    const pr = await makePr();
    const started = await startMulti(app, pr.id, [
      await makeAgent(app, 'anthropic'),
      await makeAgent(app),
    ]);
    const run = await settled(app, started);
    const failedId = started.runs[0]!.run_id;

    expect(run.columns[0]!.status).toBe('failed');
    expect(run.columns[0]!.error).toContain('***');
    for (const url of [
      `/multi-agent-runs/${started.multi_run_id}`,
      `/runs/${failedId}/trace`,
      `/pulls/${pr.id}/runs`,
      `/runs/${failedId}/events`,
    ]) {
      const res = await app.inject({ method: 'GET', url });
      expect([url, res.body.includes('***'), res.body.includes('sk-test-SECRET')]).toEqual([url, true, false]);
    }
  });

  // ---- rate limit ----------------------------------------------------------

  it('answers 429 to the 11th start request within a minute (AC-12)', async () => {
    // The limiter is registered only outside NODE_ENV=test.
    const { app } = await makeApp({}, { nodeEnv: 'development', logLevel: 'silent' });
    const send = () => start(app, randomUUID(), { agentIds: [randomUUID(), randomUUID()] });

    for (let i = 0; i < 10; i++) expect([i, (await send()).statusCode]).toEqual([i, 404]);
    const over = await send();

    expect(over.statusCode).toBe(429);
    expect(errorOf(over).code).toBe('rate_limited');
  });

  // ---- missed settle -------------------------------------------------------

  it('settles a multi-run whose settle was missed, so it does not block a new one (AC-129, EC-26)', async () => {
    const { app } = await makeApp();
    const pr = await makePr();
    const agents = [await makeAgent(app), await makeAgent(app)];
    const ranAt = new Date(Date.now() - 60_000);
    const stale = await insertMultiRun(pr.id, { ranAt, finishedAt: null });
    // Columns ended well after ran_at + duration_ms (the shared preparation).
    const ends = [new Date(ranAt.getTime() + 20_000), new Date(ranAt.getTime() + 30_000)];
    await pg.handle.db.insert(t.agentRuns).values(
      ends.map((finishedAt, i) => ({
        workspaceId: ws,
        prId: pr.id,
        multiRunId: stale.id,
        multiRunPosition: i,
        status: 'done',
        durationMs: 5_000,
        ranAt,
        finishedAt,
      })),
    );
    expect((await getMulti(app, stale.id)).elapsed_ms).toBe(30_000);

    const next = await startMulti(app, pr.id, agents);

    const [row] = await pg.handle.db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.id, stale.id));
    expect(row!.finishedAt).toEqual(ends[1]);
    await settled(app, next);
  });

  // ---- deleting a column ---------------------------------------------------

  it('drops a deleted column, settles the multi-run and discards its late answer (AC-138, AC-2, EC-29)', async () => {
    const hold = held();
    const { app, llm } = await makeApp({ anthropic: hold.options });
    const pr = await makePr();
    const quick = await makeAgent(app);
    const slow = await makeAgent(app, 'anthropic');
    const started = await startMulti(app, pr.id, [quick, slow]);
    const [a, b] = started.runs.map((r) => r.run_id) as [string, string];
    await waitTraces(app, [a]);
    await until(() => llm.anthropic.inFlight === 1, 'the held call');

    expect((await app.inject({ method: 'DELETE', url: `/runs/${b}` })).statusCode).toBe(200);

    const run = await getMulti(app, started.multi_run_id);
    expect(run.columns.map((c) => c.run_id)).toEqual([a]);
    expect(run.status).toBe('done');
    expect(run.elapsed_ms).toEqual(expect.any(Number));

    // The PR is free again although the deleted run's model call is still out.
    const next = await startMulti(app, pr.id, [quick, slow]);

    hold.release();
    await until(() => app.container.runBus.isComplete(b), 'the discarded run to end');
    expect(await reviewsOfRun(b)).toEqual([]);
    await settled(app, next);

    // Deleting every column leaves an empty, failed, settled multi-run.
    expect((await app.inject({ method: 'DELETE', url: `/runs/${a}` })).statusCode).toBe(200);
    const empty = await getMulti(app, started.multi_run_id);
    expect(empty.columns).toEqual([]);
    expect(empty.status).toBe('failed');
    expect(empty.elapsed_ms).toEqual(expect.any(Number));
    const [row] = await pg.handle.db
      .select()
      .from(t.multiAgentRuns)
      .where(and(eq(t.multiAgentRuns.id, started.multi_run_id), eq(t.multiAgentRuns.workspaceId, ws)));
    expect(row!.finishedAt).not.toBeNull();
  });
});
