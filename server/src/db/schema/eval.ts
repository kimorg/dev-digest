import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { workspaces } from './core';
import { pullRequests } from './pulls';
import { findings } from './reviews';
import { agents } from './agents';

// ============================================================ Eval / Conformance / Compose

export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    name: text('name').notNull(),
    inputDiff: text('input_diff'),
    inputFiles: jsonb('input_files'),
    inputMeta: jsonb('input_meta'),
    expectedOutput: jsonb('expected_output'),
    notes: text('notes'),
    caseKind: text('case_kind', { enum: ['must_find', 'must_not_flag'] })
      .notNull()
      .default('must_find'),
    source: text('source', { enum: ['finding', 'manual'] })
      .notNull()
      .default('manual'),
    sourceFindingId: uuid('source_finding_id').references(() => findings.id, {
      onDelete: 'set null',
    }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    wsOwnerIdx: index('eval_cases_ws_owner_idx').on(t.workspaceId, t.ownerKind, t.ownerId),
    sourceFindingIdx: index('eval_cases_source_finding_idx').on(t.sourceFindingId),
    ownerNameActiveUq: uniqueIndex('eval_cases_owner_name_active_uq')
      .on(t.ownerKind, t.ownerId, t.name)
      .where(sql`${t.archivedAt} is null`),
    findingOwnerActiveUq: uniqueIndex('eval_cases_finding_owner_active_uq')
      .on(t.sourceFindingId, t.ownerKind, t.ownerId)
      .where(sql`${t.archivedAt} is null`),
    caseKindCheck: check('eval_cases_case_kind_check', sql`${t.caseKind} in ('must_find','must_not_flag')`),
    sourceCheck: check('eval_cases_source_check', sql`${t.source} in ('finding','manual')`),
  }),
);

/** One eval run of an agent over its active cases (a "suite run"). */
export const evalSuiteRuns = pgTable(
  'eval_suite_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    agentVersion: integer('agent_version').notNull(),
    configSnapshot: jsonb('config_snapshot').notNull(),
    status: text('status', { enum: ['queued', 'running', 'completed', 'failed'] }).notNull(),
    trigger: text('trigger', { enum: ['agent', 'run_all'] }).notNull(),
    casesTotal: integer('cases_total').notNull().default(0),
    casesDone: integer('cases_done').notNull().default(0),
    casesPassed: integer('cases_passed').notNull().default(0),
    casesErrored: integer('cases_errored').notNull().default(0),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    strictPrecision: doublePrecision('strict_precision'),
    citationAccuracy: doublePrecision('citation_accuracy'),
    falsePositives: integer('false_positives').notNull().default(0),
    unexpectedFindings: integer('unexpected_findings').notNull().default(0),
    expectedTotal: integer('expected_total').notNull().default(0),
    matchedTotal: integer('matched_total').notNull().default(0),
    keptTotal: integer('kept_total').notNull().default(0),
    droppedTotal: integer('dropped_total').notNull().default(0),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    lastProgressAt: timestamp('last_progress_at', { withTimezone: true }),
    error: text('error'),
  },
  (t) => ({
    agentCreatedIdx: index('eval_suite_runs_agent_created_idx').on(t.agentId, t.createdAt),
    wsCreatedIdx: index('eval_suite_runs_ws_created_idx').on(t.workspaceId, t.createdAt),
    agentInProgressUq: uniqueIndex('eval_suite_runs_agent_in_progress_uq')
      .on(t.agentId)
      .where(sql`${t.status} in ('queued','running')`),
    statusCheck: check(
      'eval_suite_runs_status_check',
      sql`${t.status} in ('queued','running','completed','failed')`,
    ),
    triggerCheck: check('eval_suite_runs_trigger_check', sql`${t.trigger} in ('agent','run_all')`),
  }),
);

export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => evalCases.id, { onDelete: 'cascade' }),
    ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
    actualOutput: jsonb('actual_output'),
    pass: boolean('pass'),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    citationAccuracy: doublePrecision('citation_accuracy'),
    durationMs: integer('duration_ms'),
    costUsd: doublePrecision('cost_usd'),
    suiteRunId: uuid('suite_run_id').references(() => evalSuiteRuns.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['passed', 'failed', 'errored', 'running'] })
      .notNull()
      .default('running'),
    error: text('error'),
    caseContentHash: text('case_content_hash').notNull().default(''),
    agentVersion: integer('agent_version'),
    lastProgressAt: timestamp('last_progress_at', { withTimezone: true }),
    expectedCount: integer('expected_count'),
    matched: integer('matched'),
    truePositives: integer('true_positives'),
    falsePositives: integer('false_positives'),
    unexpected: integer('unexpected'),
    keptCount: integer('kept_count'),
    droppedCount: integer('dropped_count'),
  },
  (t) => ({
    suiteRunIdx: index('eval_runs_suite_run_idx').on(t.suiteRunId),
    caseRanAtIdx: index('eval_runs_case_ran_at_idx').on(t.caseId, t.ranAt),
    caseSingleRunningUq: uniqueIndex('eval_runs_case_single_running_uq')
      .on(t.caseId)
      .where(sql`${t.status} = 'running' and ${t.suiteRunId} is null`),
    statusCheck: check(
      'eval_runs_status_check',
      sql`${t.status} in ('passed','failed','errored','running')`,
    ),
  }),
);

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
