import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import {
  buildEvalApp,
  caseBody,
  codeLines,
  createAgent,
  createCase,
  errorOf,
  finding,
  newFileDiff,
  outputsByFile,
  seedFinding,
  waitForSuite,
  workspaceIdOf,
} from './helpers/evals.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[evals-cases] Docker not available — skipping integration tests.');
}

/**
 * SPEC-007 case endpoints: from a finding (AC-3…AC-13, EC-2…EC-4), hand-authored cases
 * (AC-26…AC-28, AC-38, AC-40…AC-44, EC-23, EC-24) and agent deletion (AC-129, EC-20).
 */
d('eval cases (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let ws: string;
  const outputs: Record<string, ReturnType<typeof finding>[]> = {};

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    ws = await workspaceIdOf(pg.handle.db);
    app = await buildEvalApp(pg, {
      llm: { openai: new MockLLMProvider('openai', { structuredFn: outputsByFile(outputs) }) },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const hour = 3_600_000;
  const fromFinding = (id: string) => app.inject({ method: 'POST', url: `/findings/${id}/eval-case` });
  const listCases = async (agentId: string) =>
    (await app.inject({ method: 'GET', url: `/agents/${agentId}/eval-cases` })).json() as {
      id: string;
      name: string;
      source_finding_id: string | null;
    }[];

  describe('turn a finding into a case', () => {
    it('creates a frozen must_find case from an accepted finding, is idempotent, and re-creates after delete', async () => {
      const agent = await createAgent(app);
      const bigBody = 'b'.repeat(5000);
      const seeded = await seedFinding(pg.handle.db, ws, { agentId: agent.id, prBody: bigBody });

      const res = await fromFinding(seeded.findingId);
      expect(res.statusCode).toBe(201);
      const c = res.json();
      expect(c).toMatchObject({
        agent_id: agent.id,
        case_kind: 'must_find',
        source: 'finding',
        source_finding_id: seeded.findingId,
      });
      expect(c.input_diff).toContain('stripeKey: "sk_live_xxx"'); // the frozen file patch
      expect(c.input_meta.title).toBe('Add rate limiting');
      expect(c.input_meta.body.length).toBeLessThanOrEqual(4000);
      expect(c.expected_output).toEqual([
        {
          file: 'src/config.ts',
          start_line: 11,
          end_line: 11,
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded Stripe secret key',
        },
      ]);

      // EC-2 / AC-6: a repeat answers 200 with the same case, no duplicate
      const again = await fromFinding(seeded.findingId);
      expect(again.statusCode).toBe(200);
      expect(again.json().id).toBe(c.id);
      expect(await listCases(agent.id)).toHaveLength(1);

      // AC-7 / EC-3: after the case is archived a NEW case is created
      expect((await app.inject({ method: 'DELETE', url: `/eval-cases/${c.id}` })).statusCode).toBe(204);
      const fresh = await fromFinding(seeded.findingId);
      expect(fresh.statusCode).toBe(201);
      expect(fresh.json().id).not.toBe(c.id);
    });

    it('a dismissed finding becomes must_not_flag; with both decisions the LATER one wins', async () => {
      const agent = await createAgent(app);
      const dismissed = await seedFinding(pg.handle.db, ws, {
        agentId: agent.id,
        acceptedAt: null,
        dismissedAt: new Date(),
      });
      expect((await fromFinding(dismissed.findingId)).json().case_kind).toBe('must_not_flag');

      const both = await seedFinding(pg.handle.db, ws, {
        agentId: agent.id,
        acceptedAt: new Date(Date.now() - hour),
        dismissedAt: new Date(),
      });
      expect((await fromFinding(both.findingId)).json().case_kind).toBe('must_not_flag');

      const bothAcceptedLater = await seedFinding(pg.handle.db, ws, {
        agentId: agent.id,
        acceptedAt: new Date(),
        dismissedAt: new Date(Date.now() - hour),
      });
      expect((await fromFinding(bothAcceptedLater.findingId)).json().case_kind).toBe('must_find');
    });

    it('keeps the case when its review is deleted, with source_finding_id null', async () => {
      const agent = await createAgent(app);
      const seeded = await seedFinding(pg.handle.db, ws, { agentId: agent.id });
      const c = (await fromFinding(seeded.findingId)).json();

      await pg.handle.db.delete(t.reviews).where(eq(t.reviews.id, seeded.reviewId));

      const list = await listCases(agent.id);
      expect(list.find((x) => x.id === c.id)).toMatchObject({ source_finding_id: null });
    });

    it('rejects with 422 + code for each unwanted condition, and 404 for an unknown finding', async () => {
      const agent = await createAgent(app);
      const db = pg.handle.db;
      const cases: [string, string][] = [
        [
          'finding_undecided', // AC-9
          (await seedFinding(db, ws, { agentId: agent.id, acceptedAt: null })).findingId,
        ],
        [
          'finding_outside_diff', // AC-10: line 500 is not in the hunk
          (await seedFinding(db, ws, { agentId: agent.id, line: 500 })).findingId,
        ],
        [
          'diff_unavailable', // AC-11: the file has no patch
          (await seedFinding(db, ws, { agentId: agent.id, patch: null })).findingId,
        ],
        [
          'diff_too_large', // AC-12: frozen diff over 200 KB
          (
            await seedFinding(db, ws, {
              agentId: agent.id,
              patch: `@@ -10,1 +10,2 @@\n x\n+${'y'.repeat(210_000)}`,
            })
          ).findingId,
        ],
        [
          'finding_has_no_agent', // AC-13
          (await seedFinding(db, ws, { agentId: null })).findingId,
        ],
      ];
      for (const [code, id] of cases) {
        const res = await fromFinding(id);
        expect([code, res.statusCode]).toEqual([code, 422]);
        expect(errorOf(res).code).toBe(code);
      }
      expect((await listCases(agent.id)).length).toBe(0); // nothing was created
      expect((await fromFinding('00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
    });
  });

  describe('hand-authored cases', () => {
    it('creates (201), edits (200), archives (204) and lists only active cases', async () => {
      const agent = await createAgent(app);
      const body = caseBody('src/m1.ts');
      const created = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: body });
      expect(created.statusCode).toBe(201);
      expect(created.json()).toMatchObject({ source: 'manual', source_finding_id: null, name: body.name });

      const id = created.json().id as string;
      const patched = await app.inject({
        method: 'PATCH',
        url: `/eval-cases/${id}`,
        payload: { ...body, name: `${body.name}-renamed` },
      });
      expect(patched.statusCode).toBe(200);
      expect(patched.json().name).toBe(`${body.name}-renamed`);

      expect((await listCases(agent.id)).map((c) => c.id)).toEqual([id]);
      expect((await app.inject({ method: 'DELETE', url: `/eval-cases/${id}` })).statusCode).toBe(204);
      expect(await listCases(agent.id)).toEqual([]); // AC-27
    });

    it('rejects bad input with the documented status and code', async () => {
      const agent = await createAgent(app);
      const url = `/agents/${agent.id}/eval-cases`;
      const post = (payload: unknown) => app.inject({ method: 'POST', url, payload: payload as object });
      const path = 'src/m2.ts';

      const first = caseBody(path);
      expect((await post(first)).statusCode).toBe(201);
      const dup = await post(caseBody(path, { name: first.name }));
      expect([dup.statusCode, errorOf(dup).code]).toEqual([409, 'eval_case_name_taken']); // AC-40

      const noExpected = await post(caseBody(path, { expected_output: [] }));
      expect([noExpected.statusCode, errorOf(noExpected).code]).toEqual([400, 'expected_required']); // AC-41
      // a negative case may have []
      expect((await post(caseBody(path, { case_kind: 'must_not_flag', expected_output: [] }))).statusCode).toBe(201);

      const outside = await post(
        caseBody(path, { expected_output: [{ file: path, start_line: 400, end_line: 400 }] }),
      );
      expect([outside.statusCode, errorOf(outside).code]).toEqual([422, 'expected_outside_diff']); // AC-42

      const notDiff = await post(caseBody(path, { input_diff: 'this is not a diff' }));
      expect([notDiff.statusCode, errorOf(notDiff).code]).toEqual([400, 'invalid_diff']); // AC-43
      const empty = await post(caseBody(path, { input_diff: '  ' }));
      expect([empty.statusCode, errorOf(empty).code]).toEqual([400, 'invalid_diff']);

      const huge = await post(
        caseBody(path, { input_diff: newFileDiff(path, [...codeLines(), 'x'.repeat(210_000)]) }),
      );
      expect([huge.statusCode, errorOf(huge).code]).toEqual([422, 'diff_too_large']); // AC-44
    });

    it('lets a new case reuse an archived name, and 404s every endpoint of an archived case', async () => {
      const agent = await createAgent(app);
      const body = caseBody('src/m3.ts');
      const c = await createCase(app, agent.id, body);
      expect((await app.inject({ method: 'DELETE', url: `/eval-cases/${c.id}` })).statusCode).toBe(204);

      // EC-23
      const reused = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: body });
      expect(reused.statusCode).toBe(201);

      // AC-28 / EC-24
      for (const [method, url, payload] of [
        ['PATCH', `/eval-cases/${c.id}`, body],
        ['DELETE', `/eval-cases/${c.id}`, undefined],
        ['POST', `/eval-cases/${c.id}/runs`, undefined],
      ] as const) {
        const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
        expect([method, res.statusCode, errorOf(res).code]).toEqual([method, 404, 'not_found']);
      }
    });
  });

  describe('agent deletion', () => {
    it('hard-deletes the cases (active and archived), suite runs and case results of the agent', async () => {
      const db = pg.handle.db;
      const agent = await createAgent(app);
      const path = 'src/del.ts';
      outputs[path] = [finding(path, 2)];
      await createCase(app, agent.id, caseBody(path));
      const archived = await createCase(app, agent.id, caseBody(path));
      await app.inject({ method: 'DELETE', url: `/eval-cases/${archived.id}` });

      const started = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` });
      expect(started.statusCode).toBe(202);
      await waitForSuite(app, started.json().id);

      const caseIds = async () =>
        (await db.select({ id: t.evalCases.id }).from(t.evalCases).where(eq(t.evalCases.ownerId, agent.id))).map(
          (r) => r.id,
        );
      const before = await caseIds();
      expect(before).toHaveLength(2); // active + archived
      expect(
        await db.select().from(t.evalSuiteRuns).where(eq(t.evalSuiteRuns.agentId, agent.id)),
      ).toHaveLength(1);
      expect(await db.select().from(t.evalRuns).where(inArray(t.evalRuns.caseId, before))).not.toHaveLength(0);

      const del = await app.inject({ method: 'DELETE', url: `/agents/${agent.id}` });
      expect(del.statusCode).toBe(200);

      expect(await caseIds()).toEqual([]);
      expect(await db.select().from(t.evalSuiteRuns).where(eq(t.evalSuiteRuns.agentId, agent.id))).toEqual([]);
      expect(await db.select().from(t.evalRuns).where(inArray(t.evalRuns.caseId, before))).toEqual([]);
    });
  });
});
