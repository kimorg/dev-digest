import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Review, RunTrace, StructuredRequest } from '@devdigest/shared';
import { Container } from '../src/platform/container.js';
import { loadConfig } from '../src/platform/config.js';
import type { Db } from '../src/db/client.js';
import { MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { ReviewRunExecutor, type ReviewJob } from '../src/modules/reviews/run-executor.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { PrIntents } from '../src/modules/intent/types.js';
import type { ProjectContext } from '../src/modules/project-context/types.js';

/**
 * SPEC-008 execution, hermetic (no DB, no network): AC-15…AC-18, AC-22, AC-23, AC-30, AC-119,
 * AC-123, NFR-6, NFR-12. Ports and the repository are in-memory fakes.
 */

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  debug: true,
   redisUrl: x,`;

const review = (title: string, summary: string): Review => ({
  verdict: 'comment',
  summary,
  score: 60,
  findings: [
    {
      id: title,
      severity: 'WARNING',
      category: 'bug',
      title,
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'r',
      confidence: 0.9,
      kind: 'finding',
    },
  ],
});

type Executor = ConstructorParameters<typeof ReviewRunExecutor>;
type ExecuteArgs = Parameters<ReviewRunExecutor['executeRuns']>;

interface Options {
  openai?: MockLLMProvider;
  anthropic?: MockLLMProvider;
  git?: MockGitClient;
  intents?: Partial<PrIntents>;
  /** Extra repository behaviour. */
  repo?: Record<string, unknown>;
  skills?: (agentId: string) => string[];
  beforeContext?: (agentId: string) => Promise<void> | void;
}

function job(name: string, provider: 'openai' | 'anthropic' = 'openai'): ReviewJob {
  return {
    runId: randomUUID(), // the run bus is process-wide: ids must not repeat
    agent: {
      id: `agent-${name}`,
      name,
      provider,
      model: 'gpt-4.1',
      systemPrompt: `You are ${name}.`,
      strategy: 'single-pass',
      ciFailOn: 'critical',
      repoIntel: false,
      version: 1,
    } as ReviewJob['agent'],
  };
}

function setup(o: Options = {}) {
  const traces = new Map<string, RunTrace>();
  const completed = new Map<string, { status: string; error?: string | null }>();
  const persisted: string[] = [];
  const intentCosts: [string, string, number | null][] = [];
  const logs: { obj: Record<string, unknown>; msg: string }[] = [];

  const openai = o.openai ?? new MockLLMProvider('openai', { structured: review('Issue', 'sum') });
  const git = o.git ?? new MockGitClient({ diff: DIFF });
  const diffSpy = vi.spyOn(git, 'diff');
  const ensure = vi.fn(
    o.intents?.ensure ??
      (async () => ({
        result: {
          regenerated: false,
          intent: {
            intent: 'Add a flag',
            in_scope: [],
            out_of_scope: [],
            confidence: 'medium' as const,
            provider: 'openai',
            model: 'gpt-4.1',
          },
        },
        usage: null,
        scopeFilter: false,
      })),
  );

  const repo = {
    getPrFiles: async () => [],
    completeAgentRun: async (runId: string, values: { status: string; error?: string | null }) => {
      completed.set(runId, values);
      return true;
    },
    completeRunWithReview: async (runId: string, _stats: unknown, _review: unknown, findings: unknown[]) => {
      persisted.push(runId);
      completed.set(runId, { status: 'done' });
      return { review: { id: `review-${runId}` }, findings };
    },
    saveRunTrace: async (runId: string, trace: RunTrace) => {
      traces.set(runId, trace);
    },
    markReviewed: async () => {},
    setMultiRunIntentCost: async (workspaceId: string, id: string, cost: number | null) => {
      intentCosts.push([workspaceId, id, cost]);
    },
    ...o.repo,
  };

  const container = new Container(loadConfig(), {} as Db, {
    git,
    llm: { openai, ...(o.anthropic ? { anthropic: o.anthropic } : {}) },
    tokenizer: { count: (text: string) => text.length },
  });
  const projectContext = {
    resolveForRun: async (_ws: string, _repo: unknown, agentId: string) => {
      await o.beforeContext?.(agentId);
      return { docs: [], refs: null };
    },
  } as unknown as ProjectContext;
  const agentsRepo = {
    listEnabledSkillsForAgent: async (agentId: string) =>
      (o.skills?.(agentId) ?? []).map((name) => ({ skill: { id: name, name, version: 1, body: 'b' } })),
  };

  const executor = new ReviewRunExecutor(
    container,
    repo as unknown as ReviewRepository,
    agentsRepo as unknown as Executor[2],
    { ensure } as unknown as PrIntents,
    (text) => text.length,
    projectContext,
  );
  const log = (obj: unknown, msg?: string) => {
    logs.push({ obj: obj as Record<string, unknown>, msg: msg ?? '' });
  };
  const logger = { info: log, warn: log, error: log, debug: log };

  const run = (jobs: ReviewJob[], multiRunId: string) =>
    executor.executeRuns(
      'ws',
      {
        id: 'pr1',
        repoId: 'repo1',
        number: 1,
        title: 'Add a flag',
        body: null,
        base: 'main',
        headSha: 'abc',
      } as ExecuteArgs[1],
      { id: 'repo1', owner: 'acme', name: 'api', clonePath: null } as ExecuteArgs[2],
      jobs,
      logger,
      { multiRunId },
    );

  return { run, openai, diffSpy, ensure, traces, completed, persisted, intentCosts, logs };
}

/** The server's own start and settle lines (the run log is mirrored to the same logger). */
function expectStartAndSettleLines(
  logs: { obj: Record<string, unknown>; msg: string }[],
  multiRunId: string,
  jobs: ReviewJob[],
) {
  const starts = logs.filter((l) => /^review: .*\bstarted\b/.test(l.msg));
  const settles = logs.filter((l) => /^review: .*\b(done|failed|cancelled|settled)\b/.test(l.msg));
  for (const lines of [starts, settles]) {
    expect(lines).toHaveLength(jobs.length + 1);
    expect(lines.every((l) => l.obj.multi_run_id === multiRunId)).toBe(true);
    for (const j of jobs) expect(lines.filter((l) => l.obj.runId === j.runId)).toHaveLength(1);
  }
}

describe('ReviewRunExecutor.executeRuns — one multi-agent run', () => {
  it('starts every model call before any completes, loading diff and intent once (AC-15, AC-17, AC-30, NFR-6, NFR-12)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const openai = new MockLLMProvider('openai', {
      structured: review('Issue', 'sum'),
      holdBySchema: { Review: gate },
    });
    const t = setup({ openai });
    const jobs = [job('Alpha'), job('Beta'), job('Gamma')];

    const done = t.run(jobs, 'multi-1');
    await vi.waitFor(() => expect(openai.inFlight).toBe(3), { timeout: 10_000 });
    expect(t.persisted).toEqual([]); // all three are waiting, none has finished
    release();
    await done;

    expect([...t.persisted].sort()).toEqual(jobs.map((j) => j.runId).sort());
    expect(t.diffSpy).toHaveBeenCalledTimes(1);
    expect(t.ensure).toHaveBeenCalledTimes(1);
    expect(t.intentCosts).toEqual([['ws', 'multi-1', 0]]); // stored intent reused, no model call
    expectStartAndSettleLines(t.logs, 'multi-1', jobs);
  });

  it('lets the other agents finish with their findings when one provider fails (AC-16)', async () => {
    const anthropic = new MockLLMProvider('anthropic', {
      structuredFn: () => {
        throw new Error('provider exploded');
      },
    });
    const t = setup({ anthropic });
    const jobs = [job('Alpha'), job('Broken', 'anthropic'), job('Gamma')];

    await t.run(jobs, 'multi-2');

    expect(jobs.map((j) => t.completed.get(j.runId)?.status)).toEqual(['done', 'failed', 'done']);
    expect(t.completed.get(jobs[1]!.runId)?.error).toContain('provider exploded');
    expect([...t.persisted].sort()).toEqual([jobs[0]!.runId, jobs[2]!.runId].sort());
    expectStartAndSettleLines(t.logs, 'multi-2', jobs);
  });

  it.each([
    ['undefined', undefined],
    ['an object without a message', { code: 1 }],
    ['an Error with a non-string message', Object.assign(new Error('x'), { message: { nested: true } })],
  ])('settles the run as failed when the provider throws %s', async (_name, thrown) => {
    const anthropic = new MockLLMProvider('anthropic', {
      structuredFn: () => {
        throw thrown;
      },
    });
    const t = setup({ anthropic });
    const jobs = [job('Alpha'), job('Broken', 'anthropic')];

    await t.run(jobs, 'multi-odd');

    expect(jobs.map((j) => t.completed.get(j.runId)?.status)).toEqual(['done', 'failed']);
    expect(t.completed.get(jobs[1]!.runId)?.error).toBeTruthy();
    expectStartAndSettleLines(t.logs, 'multi-odd', jobs);
  });

  it('fails every run with the same error text when the stored PR files cannot be read (AC-18, EC-16)', async () => {
    const git = new MockGitClient();
    git.diff = async () => {
      throw new Error('git diff failed');
    };
    const t = setup({
      git,
      repo: {
        getPrFiles: async () => {
          throw new Error('pr_files unreadable');
        },
      },
    });
    const jobs = [job('Alpha'), job('Beta'), job('Gamma')];

    await t.run(jobs, 'multi-3');

    const ends = jobs.map((j) => t.completed.get(j.runId));
    expect(ends.map((e) => e?.status)).toEqual(['failed', 'failed', 'failed']);
    expect(new Set(ends.map((e) => e?.error)).size).toBe(1);
    expect(ends[0]?.error).toContain('pr_files unreadable');
    expect(t.openai.calls).toEqual([]);
    expectStartAndSettleLines(t.logs, 'multi-3', jobs);
  });

  it("never feeds one agent's output to another, and keeps each trace to its own events (AC-22, AC-23, AC-123)", async () => {
    const alpha = job('Alpha');
    const beta = job('Beta');
    let alphaStored!: () => void;
    const alphaDone = new Promise<void>((r) => (alphaStored = r));
    const openai = new MockLLMProvider('openai', {
      structuredFn: (req: StructuredRequest<unknown>) =>
        req.messages.some((m) => m.content.includes('You are Alpha.'))
          ? review('ALPHA-ONLY-TITLE', 'ALPHA-ONLY-SUMMARY')
          : review('Beta finding', 'beta summary'),
    });
    const t = setup({
      openai,
      skills: (agentId) => (agentId === beta.agent.id ? ['beta-only-skill'] : []),
      // Beta builds its prompt only after Alpha's result is stored: the strongest chance to leak.
      beforeContext: (agentId) => (agentId === beta.agent.id ? alphaDone : undefined),
      repo: {
        completeRunWithReview: async (runId: string, _s: unknown, _r: unknown, findings: unknown[]) => {
          if (runId === alpha.runId) alphaStored();
          return { review: { id: `review-${runId}` }, findings };
        },
      },
    });

    await t.run([alpha, beta], 'multi-4');

    const prompts = openai.calls.map((c) =>
      (c.req as StructuredRequest<unknown>).messages.map((m) => m.content).join('\n'),
    );
    const betaPrompt = prompts.find((p) => p.includes('You are Beta.'))!;
    expect(betaPrompt).not.toContain('ALPHA-ONLY');

    const messages = (j: ReviewJob) => t.traces.get(j.runId)!.log.map((l) => l.msg).join('\n');
    expect(messages(beta)).toContain('beta-only-skill');
    expect(messages(alpha)).not.toContain('beta-only-skill');
    expect(messages(alpha)).not.toContain('Beta');
    expect(messages(beta)).not.toContain('Alpha');
  });

  it('redacts the secret of a failed intent call in the saved trace (AC-119)', async () => {
    const t = setup({
      intents: {
        ensure: async () => {
          throw new Error('401 Authorization: Bearer sk-test-SECRET');
        },
      },
    });
    const jobs = [job('Alpha'), job('Beta')];

    await t.run(jobs, 'multi-5');

    for (const j of jobs) {
      expect(t.completed.get(j.runId)?.status).toBe('done');
      const trace = t.traces.get(j.runId)!;
      expect(trace.intent?.status).toBe('failed');
      expect(trace.intent?.error).toContain('***');
      expect(JSON.stringify(trace)).not.toContain('sk-test-SECRET');
    }
    expect(t.intentCosts).toEqual([]); // the cost stays unknown
  });
});
