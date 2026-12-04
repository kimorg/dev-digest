import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { assemblePrompt } from '@devdigest/reviewer-core';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, type MockLLMOptions } from '../src/adapters/mocks.js';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { renderSkillBlock, taskLine } from '../src/platform/review-task.js';
import {
  buildEvalApp,
  caseBody,
  createAgent,
  createCase,
  errorOf,
  finding,
  newFileDiff,
  outputsByFile,
  uniq,
  waitForSuite,
  workspaceIdOf,
} from './helpers/evals.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[evals-runs] Docker not available — skipping integration tests.');
}

const SECRET = 'sk-SECRET-must-never-be-snapshotted';
const MISSING = '00000000-0000-4000-8000-000000000000';

/**
 * SPEC-007 eval run execution: start / snapshot / prompt (AC-53…AC-57), concurrency and timeout
 * (AC-58…AC-60), errors (AC-61…AC-67), single and dry runs (AC-30…AC-32, AC-48…AC-52), run-all
 * (AC-99…AC-103), Compare experiment (AC-130…AC-134), dashboard and history (AC-93…AC-109).
 * Model answers are fixed through `MockLLMProvider.structuredFn`.
 */
d('eval runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let ws: string;
  let app: FastifyInstance;
  let timeoutApp: FastifyInstance;
  /** provider `openai`: fast; `openrouter`: 400 ms per call (a run stays in progress for a while). */
  let fast: MockLLMProvider;
  let slow: MockLLMProvider;
  /** provider `openai` of `timeoutApp`: answers after 60 s unless aborted. */
  let hang: MockLLMProvider;
  const outputs: Record<string, ReturnType<typeof finding>[]> = {};
  const throwFiles = new Set<string>();

  const structuredFn: NonNullable<MockLLMOptions['structuredFn']> = (req) => {
    const user = req.messages.map((m) => m.content).join('\n');
    for (const f of throwFiles) {
      if (user.includes(`diff --git a/${f} b/${f}`)) throw new Error(`provider exploded for ${f}`);
    }
    return outputsByFile(outputs)(req);
  };

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    ws = await workspaceIdOf(pg.handle.db);
    fast = new MockLLMProvider('openai', { structuredFn });
    slow = new MockLLMProvider('openai', { structuredFn, delayMs: 400 });
    hang = new MockLLMProvider('openai', { structuredFn, delayMs: 60_000 });
    app = await buildEvalApp(pg, {
      llm: { openai: fast, openrouter: slow },
      secrets: { OPENAI_API_KEY: SECRET },
    });
    timeoutApp = await buildEvalApp(pg, { config: { evalCaseTimeoutMs: 200 }, llm: { openai: hang } });
  });
  afterAll(async () => {
    await app?.close();
    await timeoutApp?.close();
    await pg?.stop();
  });
  beforeEach(async () => {
    await pg.handle.db.delete(t.evalSuiteRuns);
    await pg.handle.db.delete(t.evalCases);
    throwFiles.clear();
    fast.calls.length = 0;
    slow.calls.length = 0;
    hang.calls.length = 0;
  });

  const startRun = (a: FastifyInstance, agentId: string) =>
    a.inject({ method: 'POST', url: `/agents/${agentId}/eval-runs` });
  const getRun = async (id: string) => (await app.inject({ method: 'GET', url: `/eval-runs/${id}` })).json();
  const pathOf = () => `src/${uniq('f')}.ts`;

  /** An agent with one positive case on a fresh file; the model finds line 2 there. */
  async function agentWithCase(over: Record<string, unknown> = {}, found = true) {
    const agent = await createAgent(app, over);
    const path = pathOf();
    if (found) outputs[path] = [finding(path, 2)];
    const c = await createCase(app, agent.id, caseBody(path));
    return { agent, path, c };
  }

  describe('start, snapshot and prompt', () => {
    it('answers 202 and completes with metrics; the snapshot holds skill bodies, no secrets, and ignores later edits', async () => {
      const { agent, c } = await agentWithCase({ provider: 'openrouter' });
      const skill = (
        await app.inject({
          method: 'POST',
          url: '/skills',
          payload: { name: uniq('Skill'), description: 'd', type: 'custom', body: '# Rule\nFlag every secret.' },
        })
      ).json();
      await app.inject({ method: 'POST', url: `/agents/${agent.id}/skills`, payload: { skill_ids: [skill.id] } });

      const res = await startRun(app, agent.id);
      expect(res.statusCode).toBe(202);
      expect(res.json()).toMatchObject({ status: 'running', cases_total: 1 });
      const runId = res.json().id as string;

      // EC-7: the agent is edited while the run is in progress
      const put = await app.inject({
        method: 'PUT',
        url: `/agents/${agent.id}`,
        payload: { system_prompt: 'CHANGED PROMPT' },
      });
      expect(put.statusCode).toBe(200);

      const run = await waitForSuite(app, runId);
      expect(run).toMatchObject({
        status: 'completed',
        cases_total: 1,
        cases_done: 1,
        cases_passed: 1,
        recall: 1,
        precision: 1,
        strict_precision: 1,
        citation_accuracy: 1,
        queue_ahead: 0,
      });
      expect(run.last_progress_at).toBeTruthy();
      expect(run.case_results).toHaveLength(1);
      expect(run.case_results[0]).toMatchObject({ case_id: c.id, status: 'passed', source: 'suite' });

      const [stored] = await pg.handle.db
        .select()
        .from(t.evalSuiteRuns)
        .where(eq(t.evalSuiteRuns.id, runId));
      const snapshot = stored!.configSnapshot as {
        system_prompt: string;
        provider: string;
        skills: { name: string; body: string }[];
      };
      expect(snapshot.system_prompt).toBe('You review code.');
      expect(snapshot.provider).toBe('openrouter');
      expect(snapshot.skills[0]!.body).toContain('Flag every secret.');
      expect(JSON.stringify(stored!.configSnapshot)).not.toContain(SECRET); // NFR-5
      expect(stored!.agentVersion).toBe(1);

      // the model was called with the SNAPSHOT prompt, not the edited one
      const sent = slow.calls.find((x) => x.method === 'completeStructured')!.req as {
        messages: { content: string }[];
      };
      expect(sent.messages[0]!.content).toContain('You review code.');
      expect(sent.messages[0]!.content).not.toContain('CHANGED PROMPT');
    });

    it('gives the model exactly the frozen diff, PR meta, skills and the review task text (no #N for a manual case)', async () => {
      const agent = await createAgent(app);
      const path = pathOf();
      const body = caseBody(path, { input_meta: { title: 'Add rate limiting', body: 'Adds a limiter.' } });
      await createCase(app, agent.id, body);
      const skill = (
        await app.inject({
          method: 'POST',
          url: '/skills',
          payload: { name: uniq('Skill'), description: 'desc', type: 'custom', body: 'Body text' },
        })
      ).json();
      await app.inject({ method: 'POST', url: `/agents/${agent.id}/skills`, payload: { skill_ids: [skill.id] } });

      await waitForSuite(app, (await startRun(app, agent.id)).json().id);

      const sent = fast.calls.find((x) => x.method === 'completeStructured')!.req as {
        messages: unknown[];
      };
      const expected = assemblePrompt({
        system: 'You review code.',
        skills: [renderSkillBlock({ name: skill.name, description: 'desc', version: skill.version, body: 'Body text' })],
        prDescription: 'Adds a limiter.',
        task: taskLine({ number: null, title: 'Add rate limiting', author: null }),
        diff: parseUnifiedDiff(body.input_diff).raw,
      });
      expect(sent.messages).toEqual(expected.messages);
      const user = (sent.messages[1] as { content: string }).content;
      expect(user).toContain('Review pull request "Add rate limiting".');
      expect(user).not.toMatch(/Review pull request #/);
    });

    it('scores a case that is archived while the run is in progress', async () => {
      const agent = await createAgent(app, { provider: 'openrouter' });
      const ids: string[] = [];
      for (let i = 0; i < 3; i++) {
        const path = pathOf();
        outputs[path] = [finding(path, 2)];
        ids.push((await createCase(app, agent.id, caseBody(path))).id);
      }
      const res = await startRun(app, agent.id);
      expect(res.json().cases_total).toBe(3);
      for (const id of ids) await app.inject({ method: 'DELETE', url: `/eval-cases/${id}` });

      const run = await waitForSuite(app, res.json().id);
      expect(run).toMatchObject({ status: 'completed', cases_total: 3, cases_done: 3, cases_passed: 3 });
      expect(run.case_results.map((r: { case_id: string }) => r.case_id).sort()).toEqual([...ids].sort());
    });
  });

  describe('start errors', () => {
    it('409 while a run is in progress; 422 without cases; 422 without a key (and no run record); 404', async () => {
      const { agent } = await agentWithCase({ provider: 'openrouter' });
      const first = await startRun(app, agent.id);
      expect(first.statusCode).toBe(202);
      const second = await startRun(app, agent.id);
      expect([second.statusCode, errorOf(second).code]).toEqual([409, 'eval_run_in_progress']);
      await waitForSuite(app, first.json().id);

      const empty = await createAgent(app);
      const noCases = await startRun(app, empty.id);
      expect([noCases.statusCode, errorOf(noCases).code]).toEqual([422, 'no_eval_cases']);

      const noKey = await agentWithCase({ provider: 'anthropic' });
      const keyRes = await startRun(app, noKey.agent.id);
      expect([keyRes.statusCode, errorOf(keyRes).code]).toEqual([422, 'provider_key_missing']);
      expect(
        await pg.handle.db.select().from(t.evalSuiteRuns).where(eq(t.evalSuiteRuns.agentId, noKey.agent.id)),
      ).toHaveLength(0);

      const missing = await startRun(app, MISSING);
      expect([missing.statusCode, errorOf(missing).code]).toEqual([404, 'not_found']);
    });
  });

  describe('timeout, concurrency, errors', () => {
    it('times a hanging case out: errored "timeout", null cost, model call aborted, slot freed, ≤ 2 in flight', async () => {
      const agent = await createAgent(timeoutApp);
      for (let i = 0; i < 4; i++) await createCase(timeoutApp, agent.id, caseBody(pathOf()));

      const t0 = Date.now();
      const res = await startRun(timeoutApp, agent.id);
      expect(res.statusCode).toBe(202);
      const run = await waitForSuite(timeoutApp, res.json().id);

      expect(Date.now() - t0).toBeLessThan(5000);
      expect(run.status).toBe('failed'); // every case errored (AC-62)
      expect(run.case_results).toHaveLength(4);
      for (const r of run.case_results) {
        expect(r).toMatchObject({ status: 'errored', error: 'timeout', cost_usd: null });
      }
      expect(hang.calls.filter((c) => c.method === 'aborted')).toHaveLength(4);
      expect(hang.maxInFlight).toBe(2);
      expect(hang.inFlight).toBe(0);
    });

    it('a map-reduce agent with a 2-file diff still times out once and stops calling the model', async () => {
      const agent = await createAgent(timeoutApp, { strategy: 'map-reduce' });
      const a = pathOf();
      const b = pathOf();
      await createCase(
        timeoutApp,
        agent.id,
        caseBody(a, { input_diff: `${newFileDiff(a, ['one = 1;', 'two = 2;'])}\n${newFileDiff(b, ['x = 1;'])}` }),
      );
      const run = await waitForSuite(timeoutApp, (await startRun(timeoutApp, agent.id)).json().id);
      expect(run.case_results[0]).toMatchObject({ status: 'errored', error: 'timeout' });
      expect(hang.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    });

    it('a provider error errors only that case and excludes it from the metrics', async () => {
      const agent = await createAgent(app);
      const ok = pathOf();
      const bad = pathOf();
      outputs[ok] = [finding(ok, 2)];
      await createCase(app, agent.id, caseBody(ok));
      await createCase(app, agent.id, caseBody(bad));
      throwFiles.add(bad);

      const run = await waitForSuite(app, (await startRun(app, agent.id)).json().id);
      expect(run).toMatchObject({ status: 'completed', cases_errored: 1, cases_passed: 1, recall: 1 });
      const errored = run.case_results.find((r: { status: string }) => r.status === 'errored');
      expect(errored.error).toContain('provider exploded');
    });

    it('fails the run with null metrics when every case errors', async () => {
      const agent = await createAgent(app);
      const p1 = pathOf();
      const p2 = pathOf();
      await createCase(app, agent.id, caseBody(p1));
      await createCase(app, agent.id, caseBody(p2));
      throwFiles.add(p1).add(p2);

      const run = await waitForSuite(app, (await startRun(app, agent.id)).json().id);
      expect(run).toMatchObject({
        status: 'failed',
        cases_errored: 2,
        recall: null,
        precision: null,
        strict_precision: null,
        citation_accuracy: null,
      });
    });
  });

  describe('single-case and dry runs', () => {
    it('a single run answers 202, blocks a second with 409, and stays out of history, dashboard and trend', async () => {
      const { agent, c } = await agentWithCase({ provider: 'openrouter' });

      const res = await app.inject({ method: 'POST', url: `/eval-cases/${c.id}/runs` });
      expect(res.statusCode).toBe(202);
      expect(res.json().result_id).toBeTruthy();
      const second = await app.inject({ method: 'POST', url: `/eval-cases/${c.id}/runs` });
      expect([second.statusCode, errorOf(second).code]).toEqual([409, 'eval_case_run_in_progress']);

      type Item = { latest_result: { status: string; source: string } | null };
      let item: Item;
      for (;;) {
        const list = (await app.inject({ method: 'GET', url: `/agents/${agent.id}/eval-cases` })).json() as Item[];
        item = list[0]!;
        if (item.latest_result && item.latest_result.status !== 'running') break;
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(item.latest_result).toMatchObject({ source: 'single', status: 'passed' });

      const history = (await app.inject({ method: 'GET', url: `/agents/${agent.id}/eval-runs` })).json();
      expect(history).toMatchObject({ runs: [], trend: [], latest_completed: null });
      const dash = (await app.inject({ method: 'GET', url: '/eval-dashboard' })).json();
      expect(dash.recent_runs).toEqual([]);
      expect(dash.agents.find((a: { agent_id: string }) => a.agent_id === agent.id).latest_run).toBeNull();
    });

    it('a single run leaves the compare of two eval runs unchanged (T-13, AC-31)', async () => {
      const { agent, path, c } = await agentWithCase();
      const base = await waitForSuite(app, (await startRun(app, agent.id)).json().id);
      outputs[path] = [finding(path, 2), finding(path, 5, 'Extra')];
      const head = await waitForSuite(app, (await startRun(app, agent.id)).json().id);
      const compareUrl = `/eval-runs/compare?base=${base.id}&head=${head.id}`;
      const before = (await app.inject({ method: 'GET', url: compareUrl })).json();

      // the single run sees a different output, so it would move the metrics if it leaked in
      outputs[path] = [];
      expect((await app.inject({ method: 'POST', url: `/eval-cases/${c.id}/runs` })).statusCode).toBe(202);
      type Item = { latest_result: { status: string; source: string } | null };
      let item: Item;
      for (;;) {
        const list = (await app.inject({ method: 'GET', url: `/agents/${agent.id}/eval-cases` })).json() as Item[];
        item = list[0]!;
        if (item.latest_result?.source === 'single' && item.latest_result.status !== 'running') break;
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(item.latest_result).toMatchObject({ source: 'single', status: 'failed' });

      const after = await app.inject({ method: 'GET', url: compareUrl });
      expect(after.statusCode).toBe(200);
      expect(after.json()).toEqual(before);
    });

    it('a dry run answers 200 with the kept findings and stores nothing', async () => {
      const agent = await createAgent(app);
      const path = pathOf();
      outputs[path] = [finding(path, 2, 'Dry finding')];
      const body = caseBody(path);
      const { name: _name, ...payload } = body;
      void _name;
      const count = async () => [
        (await pg.handle.db.select().from(t.evalRuns)).length,
        (await pg.handle.db.select().from(t.evalSuiteRuns)).length,
        (await pg.handle.db.select().from(t.evalCases)).length,
      ];
      const before = await count();

      const res = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases/dry-run`, payload });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ status: 'passed', expected_count: 1 });
      expect(res.json().kept).toHaveLength(1);
      expect(res.json().kept[0].title).toBe('Dry finding');
      expect(await count()).toEqual(before);
    });

    it('a dry run that hangs answers 504 eval_case_timeout and aborts the model call', async () => {
      const agent = await createAgent(timeoutApp);
      const { name: _n, ...payload } = caseBody(pathOf());
      void _n;
      const res = await timeoutApp.inject({
        method: 'POST',
        url: `/agents/${agent.id}/eval-cases/dry-run`,
        payload,
      });
      expect([res.statusCode, errorOf(res).code]).toEqual([504, 'eval_case_timeout']);
      expect(hang.calls.some((c) => c.method === 'aborted')).toBe(true);
    });

    it('a second concurrent dry run of the same agent answers 409', async () => {
      const agent = await createAgent(app, { provider: 'openrouter' });
      const { name: _n, ...payload } = caseBody(pathOf());
      void _n;
      const url = `/agents/${agent.id}/eval-cases/dry-run`;
      const [a, b] = await Promise.all([
        app.inject({ method: 'POST', url, payload }),
        app.inject({ method: 'POST', url, payload }),
      ]);
      const statuses = [a.statusCode, b.statusCode].sort();
      expect(statuses).toEqual([200, 409]);
      const loser = a.statusCode === 409 ? a : b;
      expect(errorOf(loser).code).toBe('eval_dry_run_in_progress');
    });
  });

  describe('run-all', () => {
    it('queues eligible agents one at a time, lists skipped reasons, and blocks a start for a queued agent', async () => {
      const a = await agentWithCase({ provider: 'openrouter' });
      const f = await agentWithCase({ provider: 'openrouter' });
      const disabled = await agentWithCase({ enabled: false });
      const noKey = await agentWithCase({ provider: 'anthropic' });
      const noCases = await createAgent(app);
      const busy = await agentWithCase({ provider: 'openrouter' });
      const busyRun = await startRun(app, busy.agent.id);
      expect(busyRun.statusCode).toBe(202);

      const res = await app.inject({ method: 'POST', url: '/eval-runs/run-all' });
      expect(res.statusCode).toBe(202);
      const { started, skipped } = res.json() as {
        started: { id: string; agent_id: string; status: string }[];
        skipped: { agent_id: string; reason: string }[];
      };
      expect(started.map((s) => s.agent_id).sort()).toEqual([a.agent.id, f.agent.id].sort());
      expect(started.every((s) => s.status === 'queued')).toBe(true);
      const reasons = Object.fromEntries(skipped.map((s) => [s.agent_id, s.reason]));
      expect(reasons).toMatchObject({
        [disabled.agent.id]: 'disabled',
        [noKey.agent.id]: 'provider_key_missing',
        [noCases.id]: 'no_eval_cases',
        [busy.agent.id]: 'eval_run_in_progress',
      });

      // creation order decides execution order
      const detail = await Promise.all(started.map((s) => getRun(s.id)));
      detail.sort((x, y) => (x.created_at < y.created_at ? -1 : 1));
      const [first, second] = detail;
      expect(second.status).toBe('queued');
      expect(second.queue_ahead).toBe(1);

      // EC-16: a separate start for the queued agent is refused
      const refused = await startRun(app, second.agent_id);
      expect([refused.statusCode, errorOf(refused).code]).toEqual([409, 'eval_run_in_progress']);

      const done1 = await waitForSuite(app, first.id);
      const done2 = await waitForSuite(app, second.id);
      expect(done1.status).toBe('completed');
      expect(done2.status).toBe('completed');
      expect(done2.trigger).toBe('run_all');
      expect(new Date(done2.started_at).getTime()).toBeGreaterThanOrEqual(new Date(done1.finished_at).getTime());
      await waitForSuite(app, busyRun.json().id);
    });

    it('answers 422 no_eligible_agents with the skipped reasons when nothing can run', async () => {
      const noKey = await agentWithCase({ provider: 'anthropic' });
      const res = await app.inject({ method: 'POST', url: '/eval-runs/run-all' });
      expect([res.statusCode, errorOf(res).code]).toEqual([422, 'no_eligible_agents']);
      const details = errorOf(res).details as { skipped: { agent_id: string; reason: string }[] };
      expect(details.skipped).toContainEqual({ agent_id: noKey.agent.id, reason: 'provider_key_missing' });
    });
  });

  describe('Compare experiment', () => {
    it('a new false positive on a must_not_flag range lowers precision and strict precision and fails the case', async () => {
      const agent = await createAgent(app);
      const p = pathOf();
      const n = pathOf();
      outputs[p] = [finding(p, 2)];
      outputs[n] = [];
      await createCase(app, agent.id, caseBody(p));
      const neg = await createCase(
        app,
        agent.id,
        caseBody(n, {
          case_kind: 'must_not_flag',
          expected_output: [{ file: n, start_line: 3, end_line: 3 }],
        }),
      );
      const base = await waitForSuite(app, (await startRun(app, agent.id)).json().id);

      outputs[n] = [finding(n, 3, 'Noisy')];
      const head = await waitForSuite(app, (await startRun(app, agent.id)).json().id);

      const res = await app.inject({ method: 'GET', url: `/eval-runs/compare?base=${base.id}&head=${head.id}` });
      expect(res.statusCode).toBe(200);
      const cmp = res.json();
      expect(cmp.head_metrics.precision).toBeLessThan(cmp.base_metrics.precision);
      expect(cmp.head_metrics.strict_precision).toBeLessThan(cmp.base_metrics.strict_precision);
      expect(cmp.newly_failing).toEqual([neg.name]);
      expect(cmp.same_config).toBe(true); // AC-125: identical snapshot
      expect(cmp).toMatchObject({ common_cases: 2, only_in_base: 0, only_in_head: 0, changed_cases: 0 });
    });

    it('one extra unmatched finding: unexpected +1, precision equal, strict precision lower; config change is shown', async () => {
      const agent = await createAgent(app);
      const p = pathOf();
      outputs[p] = [finding(p, 2)];
      await createCase(app, agent.id, caseBody(p));
      const base = await waitForSuite(app, (await startRun(app, agent.id)).json().id);

      outputs[p] = [finding(p, 2), finding(p, 5, 'Extra')]; // line 5 is in the diff but not expected
      const head = await waitForSuite(app, (await startRun(app, agent.id)).json().id);

      const cmp = (
        await app.inject({ method: 'GET', url: `/eval-runs/compare?base=${base.id}&head=${head.id}` })
      ).json();
      expect(cmp.head_metrics.unexpected_findings - cmp.base_metrics.unexpected_findings).toBe(1);
      expect(cmp.head_metrics.precision).toBe(cmp.base_metrics.precision);
      expect(cmp.head_metrics.strict_precision).toBeLessThan(cmp.base_metrics.strict_precision);

      await app.inject({ method: 'PUT', url: `/agents/${agent.id}`, payload: { system_prompt: 'Be stricter.' } });
      const third = await waitForSuite(app, (await startRun(app, agent.id)).json().id);
      const changed = (
        await app.inject({ method: 'GET', url: `/eval-runs/compare?base=${head.id}&head=${third.id}` })
      ).json();
      expect(changed.same_config).toBe(false);
      expect(changed.prompt_diff).toContainEqual({ kind: 'added', text: 'Be stricter.' });
      expect(changed.prompt_diff).toContainEqual({ kind: 'removed', text: 'You review code.' });

      // AC-126: runs of two different agents cannot be compared
      const other = await agentWithCase();
      const otherRun = await waitForSuite(app, (await startRun(app, other.agent.id)).json().id);
      const mismatch = await app.inject({
        method: 'GET',
        url: `/eval-runs/compare?base=${base.id}&head=${otherRun.id}`,
      });
      expect([mismatch.statusCode, errorOf(mismatch).code]).toEqual([400, 'compare_agent_mismatch']);
      const unknown = await app.inject({
        method: 'GET',
        url: `/eval-runs/compare?base=${base.id}&head=${MISSING}`,
      });
      expect(unknown.statusCode).toBe(404);
    });
  });

  describe('dashboard and history', () => {
    const HOUR = 3_600_000;
    async function insertCompleted(agentId: string, createdAt: Date, recall: number) {
      await pg.handle.db.insert(t.evalSuiteRuns).values({
        workspaceId: ws,
        agentId,
        agentVersion: 1,
        configSnapshot: {},
        status: 'completed',
        trigger: 'agent',
        casesTotal: 1,
        casesDone: 1,
        casesPassed: 1,
        recall,
        precision: 1,
        citationAccuracy: 1,
        createdAt,
        startedAt: createdAt,
        finishedAt: new Date(createdAt.getTime() + 60_000),
        lastProgressAt: createdAt,
      });
    }

    it('orders agents by latest run, caps recent runs at 20 and the sparkline at 10, and honours ?days=', async () => {
      const x = await createAgent(app, { name: 'ZZ dashboard X' });
      const y = await createAgent(app, { name: 'ZZ dashboard Y' });
      const now = Date.now();
      // X: 12 runs, k days ago minus 1 h (k = 12 … 1), recall rises with time
      for (let k = 12; k >= 1; k--) await insertCompleted(x.id, new Date(now - k * 24 * HOUR + HOUR), (13 - k) / 20);
      // Y: 12 newer runs (every 30 min for the last 6 h)
      for (let i = 12; i >= 1; i--) await insertCompleted(y.id, new Date(now - i * 30 * 60_000), 0.5);

      const dash = (await app.inject({ method: 'GET', url: '/eval-dashboard' })).json() as {
        agents: { agent_id: string; agent_name: string; latest_run: { created_at: string } | null; recall_trend: (number | null)[] }[];
        recent_runs: { created_at: string; agent_id: string }[];
      };
      expect(dash.agents[0]!.agent_id).toBe(y.id);
      expect(dash.agents[1]!.agent_id).toBe(x.id);
      const rest = dash.agents.slice(2);
      expect(rest.every((a) => a.latest_run === null)).toBe(true);
      expect(rest.map((a) => a.agent_name)).toEqual([...rest.map((a) => a.agent_name)].sort((p, q) => p.localeCompare(q)));

      const xRow = dash.agents[1]!;
      expect(xRow.recall_trend).toHaveLength(10);
      expect(xRow.recall_trend).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((v) => v / 20)); // oldest → newest

      expect(dash.recent_runs).toHaveLength(20);
      const times = dash.recent_runs.map((r) => r.created_at);
      expect(times).toEqual([...times].sort().reverse()); // newest first

      const week = (await app.inject({ method: 'GET', url: `/agents/${x.id}/eval-runs?days=7` })).json();
      expect(week.runs).toHaveLength(7);
      const all = (await app.inject({ method: 'GET', url: `/agents/${x.id}/eval-runs` })).json();
      expect(all.runs).toHaveLength(12);
      const trendTimes = all.trend.map((p: { ran_at: string }) => p.ran_at);
      expect(trendTimes).toEqual([...trendTimes].sort()); // chronological
    });
  });
});
