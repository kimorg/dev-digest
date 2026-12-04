import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Finding, Review, StructuredRequest } from '@devdigest/shared';
import * as t from '../../src/db/schema.js';
import { buildApp } from '../../src/app.js';
import { loadConfig, type AppConfig } from '../../src/platform/config.js';
import {
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
} from '../../src/adapters/mocks.js';
import type { PgFixture } from './pg.js';

/** Shared fixtures of the SPEC-007 (eval pipeline) integration suites. */

export type Db = PgFixture['handle']['db'];

export const evalConfig = (over: Partial<AppConfig> = {}): AppConfig => ({
  ...loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
  ...over,
});

let seq = 0;
export const uniq = (prefix: string): string => `${prefix}-${process.pid}-${seq++}`;

/** A unified diff that adds `lines` as a new file (new-side lines 1..N). */
export function newFileDiff(path: string, lines: string[]): string {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
  ].join('\n');
}

export const codeLines = (n = 6): string[] => Array.from({ length: n }, (_, i) => `const v${i} = ${i};`);

export function finding(file: string, line: number, title = 'Issue'): Finding {
  return {
    id: randomUUID(),
    severity: 'WARNING',
    category: 'bug',
    title,
    file,
    start_line: line,
    end_line: line,
    rationale: 'because',
    confidence: 0.9,
    kind: 'finding',
  } as Finding;
}

export function reviewOf(findings: Finding[]): Review {
  return {
    verdict: findings.length ? 'comment' : 'approve',
    summary: 's',
    score: findings.length ? 60 : 95,
    findings,
  };
}

/**
 * `structuredFn` that answers per file: it looks for `diff --git a/<path> b/<path>` of every
 * key of `outputs` in the user prompt (so a fixture can be changed between runs).
 */
export function outputsByFile(outputs: Record<string, Finding[]>) {
  return (req: StructuredRequest<unknown>): unknown => {
    const user = req.messages.map((m) => m.content).join('\n');
    for (const [path, found] of Object.entries(outputs)) {
      if (user.includes(`diff --git a/${path} b/${path}`)) return reviewOf(found);
    }
    return reviewOf([]);
  };
}

export async function workspaceIdOf(db: Db): Promise<string> {
  const [ws] = await db.select().from(t.workspaces);
  return ws!.id;
}

export interface EvalAppOptions {
  config?: Partial<AppConfig>;
  llm?: Partial<Record<'openai' | 'anthropic' | 'openrouter', MockLLMProvider>>;
  secrets?: Record<string, string>;
}

/** An app whose provider keys come only from `llm` overrides: a provider without one has NO key. */
export function buildEvalApp(pg: PgFixture, opts: EvalAppOptions = {}): Promise<FastifyInstance> {
  return buildApp({
    config: evalConfig(opts.config),
    db: pg.handle.db,
    overrides: {
      git: new MockGitClient(),
      github: new MockGitHubClient(),
      secrets: new MockSecretsProvider(opts.secrets ?? {}),
      llm: opts.llm ?? {},
    },
  });
}

export async function createAgent(
  app: FastifyInstance,
  over: Record<string, unknown> = {},
): Promise<{ id: string; version: number }> {
  const res = await app.inject({
    method: 'POST',
    url: '/agents',
    payload: {
      name: uniq('Eval Agent'),
      provider: 'openai',
      model: 'gpt-4.1',
      system_prompt: 'You review code.',
      ...over,
    },
  });
  if (res.statusCode !== 201) throw new Error(`createAgent failed: ${res.statusCode} ${res.body}`);
  return res.json();
}

/** Body of a valid hand-authored must_find case on `path` (one expectation on line 2). */
export function caseBody(path: string, over: Record<string, unknown> = {}) {
  return {
    name: uniq('case'),
    case_kind: 'must_find',
    input_diff: newFileDiff(path, codeLines()),
    input_meta: { title: 'Add rate limiting', body: 'Adds a limiter.' },
    expected_output: [{ file: path, start_line: 2, end_line: 2, severity: 'WARNING', category: 'bug', title: 'Issue' }],
    ...over,
  };
}

export async function createCase(
  app: FastifyInstance,
  agentId: string,
  body: Record<string, unknown>,
): Promise<{ id: string; name: string }> {
  const res = await app.inject({ method: 'POST', url: `/agents/${agentId}/eval-cases`, payload: body });
  if (res.statusCode !== 201) throw new Error(`createCase failed: ${res.statusCode} ${res.body}`);
  return res.json();
}

export const errorOf = (res: { json: () => unknown }) =>
  (res.json() as { error: { code: string; details?: unknown } }).error;

/** Poll `GET /eval-runs/:id` until the run is completed or failed. */
export async function waitForSuite(app: FastifyInstance, id: string, timeoutMs = 10_000) {
  const start = Date.now();
  for (;;) {
    const res = await app.inject({ method: 'GET', url: `/eval-runs/${id}` });
    const body = res.json();
    if (body.status === 'completed' || body.status === 'failed') return body;
    if (Date.now() - start > timeoutMs) throw new Error(`eval run ${id} still ${body.status}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

export const GROUNDED_PATCH =
  '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,';

export interface SeededFinding {
  findingId: string;
  reviewId: string;
  prId: string;
}

/** repo + PR + file patch + review (+ finding) a case can be turned from. */
export async function seedFinding(
  db: Db,
  workspaceId: string,
  opts: {
    agentId: string | null;
    acceptedAt?: Date | null;
    dismissedAt?: Date | null;
    file?: string;
    patch?: string | null;
    line?: number;
    prBody?: string;
  },
): Promise<SeededFinding> {
  const file = opts.file ?? 'src/config.ts';
  const name = uniq('evalrepo');
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 482,
      title: 'Add rate limiting',
      author: 'marisa.koch',
      branch: 'feat/rl',
      base: 'main',
      headSha: 'a1b2c3d4',
      status: 'needs_review',
      body: opts.prBody ?? 'Add rate limiting.',
    })
    .returning();
  if (opts.patch !== null) {
    await db.insert(t.prFiles).values({
      prId: pr!.id,
      path: file,
      additions: 1,
      deletions: 0,
      patch: opts.patch ?? GROUNDED_PATCH,
    });
  }
  const [review] = await db
    .insert(t.reviews)
    .values({ workspaceId, prId: pr!.id, agentId: opts.agentId, kind: 'review' })
    .returning();
  const [f] = await db
    .insert(t.findings)
    .values({
      reviewId: review!.id,
      file,
      startLine: opts.line ?? 11,
      endLine: opts.line ?? 11,
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      rationale: 'r',
      confidence: 0.9,
      acceptedAt: opts.acceptedAt === undefined ? new Date() : opts.acceptedAt,
      dismissedAt: opts.dismissedAt ?? null,
    })
    .returning();
  return { findingId: f!.id, reviewId: review!.id, prId: pr!.id };
}
