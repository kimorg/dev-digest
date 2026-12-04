import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EvalAgentRunsView,
  EvalCaseDryRunInput,
  EvalCaseListItem,
  EvalCaseRecord,
  EvalCaseResult,
  EvalCaseRunStarted,
  EvalCaseUpsertInput,
  EvalCompareResult,
  EvalDashboardView,
  EvalRunAllResult,
  EvalSuiteRunDetail,
  EvalSuiteRunStarted,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { buildEvalModule } from './wiring.js';
import {
  CASE_RUN_RATE_LIMIT,
  DRY_RUN_RATE_LIMIT,
  EVAL_RUN_RATE_LIMIT,
  RUN_ALL_RATE_LIMIT,
} from './constants.js';

const RunsQuery = z.object({ days: z.coerce.number().int().min(1).max(3650).optional() });
const CompareQuery = z.object({ base: z.string().uuid(), head: z.string().uuid() });

/**
 * Evals module (SPEC-007).
 *   POST   /findings/:id/eval-case              case from an accepted / dismissed finding
 *   GET    /agents/:id/eval-cases               active cases + latest result (polled, no limit)
 *   POST   /agents/:id/eval-cases               hand-authored case
 *   POST   /agents/:id/eval-cases/dry-run       run unsaved content, stores nothing
 *   PATCH  /eval-cases/:id · DELETE /eval-cases/:id (archive)
 *   POST   /eval-cases/:id/runs                 single-case run
 *   POST   /agents/:id/eval-runs                eval run · GET /agents/:id/eval-runs history
 *   POST   /eval-runs/run-all                   queue every eligible agent
 *   GET    /eval-runs/compare · GET /eval-runs/:id (polled, no limit) · GET /eval-dashboard
 */
export default async function evalsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const { service, executor } = buildEvalModule(container, app.log);

  // Fail runs left in progress by a dead process. Non-fatal: the unit lane builds the app
  // without a reachable test database.
  try {
    const reaped = await executor.reapOnBoot();
    if (reaped > 0) app.log.info({ reaped }, 'failed eval runs left in progress on boot');
  } catch (err) {
    app.log.warn({ err: (err as Error).message }, 'eval run reaping failed (non-fatal)');
  }

  app.post(
    '/findings/:id/eval-case',
    { schema: { params: IdParams, response: { 200: EvalCaseRecord, 201: EvalCaseRecord } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const { record, created } = await service.createFromFinding(workspaceId, req.params.id);
      return reply.status(created ? 201 : 200).send(record);
    },
  );

  app.get(
    '/agents/:id/eval-cases',
    {
      schema: { params: IdParams, response: { 200: z.array(EvalCaseListItem) } },
      config: { rateLimit: false },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listCases(workspaceId, req.params.id);
    },
  );

  app.post(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, body: EvalCaseUpsertInput, response: { 201: EvalCaseRecord } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const record = await service.createCase(workspaceId, req.params.id, req.body);
      return reply.status(201).send(record);
    },
  );

  app.post(
    '/agents/:id/eval-cases/dry-run',
    {
      schema: { params: IdParams, body: EvalCaseDryRunInput, response: { 200: EvalCaseResult } },
      config: { rateLimit: DRY_RUN_RATE_LIMIT },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return executor.dryRun(workspaceId, req.params.id, req.body);
    },
  );

  app.patch(
    '/eval-cases/:id',
    { schema: { params: IdParams, body: EvalCaseUpsertInput, response: { 200: EvalCaseRecord } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.updateCase(workspaceId, req.params.id, req.body);
    },
  );

  app.delete('/eval-cases/:id', { schema: { params: IdParams } }, async (req, reply) => {
    const { workspaceId } = await getContext(container, req);
    await service.archiveCase(workspaceId, req.params.id);
    return reply.status(204).send();
  });

  app.post(
    '/eval-cases/:id/runs',
    {
      schema: { params: IdParams, response: { 202: EvalCaseRunStarted } },
      config: { rateLimit: CASE_RUN_RATE_LIMIT },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      return reply.status(202).send(await executor.runCase(workspaceId, req.params.id));
    },
  );

  app.post(
    '/agents/:id/eval-runs',
    {
      schema: { params: IdParams, response: { 202: EvalSuiteRunStarted } },
      config: { rateLimit: EVAL_RUN_RATE_LIMIT },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      return reply.status(202).send(await executor.startRun(workspaceId, req.params.id));
    },
  );

  app.get(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, querystring: RunsQuery, response: { 200: EvalAgentRunsView } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getAgentRuns(workspaceId, req.params.id, req.query.days ?? null);
    },
  );

  app.post(
    '/eval-runs/run-all',
    {
      schema: { response: { 202: EvalRunAllResult } },
      config: { rateLimit: RUN_ALL_RATE_LIMIT },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      return reply.status(202).send(await executor.runAll(workspaceId));
    },
  );

  // Static segment: takes precedence over `/eval-runs/:id`.
  app.get(
    '/eval-runs/compare',
    { schema: { querystring: CompareQuery, response: { 200: EvalCompareResult } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.compare(workspaceId, req.query.base, req.query.head);
    },
  );

  app.get(
    '/eval-runs/:id',
    {
      schema: { params: IdParams, response: { 200: EvalSuiteRunDetail } },
      config: { rateLimit: false },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getRun(workspaceId, req.params.id);
    },
  );

  app.get(
    '/eval-dashboard',
    { schema: { response: { 200: EvalDashboardView } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getDashboard(workspaceId);
    },
  );
}
