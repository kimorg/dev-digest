import type { Container } from '../../platform/container.js';
import type { PrIntentRecord, Provider, Review, RunIntentTrace, RunTrace, UnifiedDiff } from '@devdigest/shared';
import { reviewPullRequest, countBlockers } from '@devdigest/reviewer-core';
import { RunLogger } from '../../platform/run-logger.js';
import { redactSecrets } from '../../platform/redact.js';
import * as schema from '../../db/schema.js';
import type { AgentRow } from '../../db/rows.js';
import type { ReviewRepository, FindingRow, PullRow, ReviewRow } from './repository.js';
import { REVIEW_STRATEGY } from './constants.js';
import { countPromptTokens, renderSkillBlock, taskLine } from './helpers.js';
import { loadDiff } from './diff-loader.js';
import type { IntentUsage, PrIntents } from '../intent/types.js';
import type { ProjectContext } from '../project-context/types.js';

/** Thrown by a run when the user cancels it mid-flight (between map files). */
export class RunCancelledError extends Error {
  constructor() {
    super('Run cancelled');
    this.name = 'RunCancelledError';
  }
}

/** Minimal structured logger (pino-compatible: (obj, msg)) for runtime logs. */
export type Logger = {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
  debug: (obj: unknown, msg?: string) => void;
};

/** One queued agent run. */
export type ReviewJob = { agent: AgentRow; runId: string };

/** What the intent step produced for this run (shared by every agent of the run). */
type IntentRun =
  | { status: 'failed'; error: string; diffTokens: number | null }
  | {
      status: 'regenerated' | 'reused';
      intent: PrIntentRecord;
      usage: IntentUsage | null;
      scopeFilter: boolean;
      diffTokens: number | null;
    };

// A reduced "Review per file" — same schema as Review (the model returns a small
// Review per file; we merge findings + take the worst verdict / mean score).
export type RunOutcome = {
  review: ReviewRow;
  findings: FindingRow[];
  grounding: string;
  raw: Review;
};

/**
 * Owns the background execution of queued agent runs (extracted from
 * ReviewService). Loads the diff + intent once, then reviews with every agent in
 * parallel, streaming events over the runBus and persisting each review.
 * Per-agent failures are isolated.
 */
export class ReviewRunExecutor {
  constructor(
    private container: Container,
    private repo: ReviewRepository,
    private agents: Container['agentsRepo'],
    private intents: PrIntents,
    private countTokens: (text: string) => number,
    private projectContext: ProjectContext,
  ) {}

  /**
   * Background execution of the queued agent runs (NOT awaited by the route).
   * Loads the diff + intent once, then runs the agents in parallel, streaming
   * events over the runBus and persisting each review. Per-agent failures are
   * isolated.
   */
  async executeRuns(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    jobs: ReviewJob[],
    logger?: Logger,
    opts: { multiRunId?: string } = {},
  ): Promise<void> {
    const { multiRunId } = opts;
    // Carried by every log line of a multi-agent run.
    const multi = multiRunId ? { multi_run_id: multiRunId } : {};
    // ONE logger fanned out over every queued run: shared pre-work (diff +
    // intent) is streamed into each target agent's Live Log and persisted into
    // each run's trace. Per-agent work below narrows it to a single run.
    const runLog = new RunLogger(
      this.container.runBus,
      jobs.map((j) => j.runId),
      logger,
      { prId: pull.id, ...multi },
    );
    const startedAt = Date.now();

    // One start line per multi-run and per agent run, before the shared pre-work.
    if (multiRunId) {
      logger?.info({ ...multi, prId: pull.id, agents: jobs.length }, 'review: multi-agent run started');
    }
    for (const { agent, runId } of jobs) {
      logger?.info(
        { ...multi, runId, agent: agent.name, provider: agent.provider, model: agent.model, prId: pull.id },
        `review: agent "${agent.name}" started (${agent.provider}/${agent.model})`,
      );
    }

    // One settle line per agent run, on every path.
    const logSettled = (
      { agent, runId }: ReviewJob,
      status: 'done' | 'failed' | 'cancelled',
      extra: Record<string, unknown> = {},
      note = '',
    ) => {
      logger?.[status === 'failed' ? 'error' : 'info'](
        { ...multi, runId, agent: agent.name, ...extra, durationMs: Date.now() - startedAt },
        `review: agent "${agent.name}" ${status}${note}`,
      );
    };

    // Pre-work failure (e.g. diff load) fails EVERY queued run. The error was
    // already emitted via runLog (fanned out → in each run's buffer); here we
    // mark the rows failed and persist the buffered log so it survives a reload.
    const failAll = async (raw: string) => {
      const msg = redactSecrets(raw);
      for (const job of jobs) {
        const { runId, agent } = job;
        const updated = await this.repo
          .completeAgentRun(runId, {
            status: 'failed',
            durationMs: 0,
            tokensIn: 0,
            tokensOut: 0,
            findingsCount: 0,
            grounding: '0/0 passed',
            error: msg,
          })
          .catch(() => undefined);
        await this.repo
          .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed'))
          .catch(() => undefined);
        this.container.runBus.complete(runId);
        // `false` = the run was already terminal (cancelled) before this failure.
        logSettled(job, updated === false ? 'cancelled' : 'failed', { err: msg });
      }
    };

    try {
      let diff: UnifiedDiff;
      try {
        diff = await runLog.step('Loading PR diff', () => loadDiff(this.container, this.repo, workspaceId, pull, repo), {
          kind: 'tool',
        });
      } catch (err) {
        runLog.error(`Failed to load PR diff: ${(err as Error).message}`);
        await failAll(`Failed to load PR diff: ${(err as Error).message}`);
        return;
      }
      runLog.info(`Diff ready — ${diff.files.length} changed file(s); starting ${jobs.length} agent run(s)`);

      // PR intent (fail-soft): a failure only means the review runs without it.
      const intentRun = await this.resolveIntent(workspaceId, pull, diff, runLog);
      if (multiRunId) await this.storeIntentCost(workspaceId, multiRunId, intentRun, runLog);

      await Promise.allSettled(
        jobs.map(async (job) => {
          try {
            const outcome = await this.runOneAgent(
              workspaceId,
              pull,
              repo,
              diff,
              job.agent,
              job.runId,
              runLog,
              intentRun,
            );
            if (!outcome) {
              logSettled(job, 'cancelled');
              return;
            }
            logSettled(
              job,
              'done',
              { findings: outcome.findings.length, grounding: outcome.grounding },
              ` — ${outcome.findings.length} finding(s)`,
            );
          } catch (err) {
            // runOneAgent already persisted the failure/cancel (status + error +
            // trace) and completed the bus; here we only log at the run level.
            logSettled(job, err instanceof RunCancelledError ? 'cancelled' : 'failed', {
              err: redactSecrets((err as Error).message),
            });
          }
        }),
      );
    } finally {
      if (multiRunId) {
        logger?.info(
          { ...multi, prId: pull.id, durationMs: Date.now() - startedAt },
          'review: multi-agent run settled',
        );
      }
    }
  }

  /** Store what the shared intent call cost; a failed intent leaves it unknown. */
  private async storeIntentCost(
    workspaceId: string,
    multiRunId: string,
    intentRun: IntentRun,
    runLog: RunLogger,
  ): Promise<void> {
    if (intentRun.status === 'failed') return;
    const cost = intentRun.status === 'reused' ? 0 : (intentRun.usage?.costUsd ?? null);
    try {
      await this.repo.setMultiRunIntentCost(workspaceId, multiRunId, cost);
    } catch (err) {
      runLog.info(`intent cost not stored: ${(err as Error).message}`);
    }
  }

  /** Execute a single agent's review against a PR, streaming progress. */
  private async runOneAgent(
    workspaceId: string,
    pull: PullRow,
    repo: typeof schema.repos.$inferSelect,
    diff: UnifiedDiff,
    agent: AgentRow,
    runId: string,
    parentLog: RunLogger,
    intentRun: IntentRun,
  ): Promise<RunOutcome | null> {
    const start = Date.now();
    // Narrow the fanned-out pre-work logger to THIS run; the shared diff/intent
    // events are already in this run's buffer, so the persisted trace below
    // (built from the buffer) includes them too.
    const runLog = parentLog.forRun(runId, { agent: agent.name });

    runLog.info(`Starting review with agent "${agent.name}" (${agent.provider}/${agent.model})`);

    try {
      // Resolve the agent's LLM provider. (container.llm throws if the provider
      // key is missing — caught below and persisted as a failed run.)
      const llm = await runLog.step(
        `Resolving ${agent.provider} provider`,
        () => this.container.llm(agent.provider as Provider),
        { kind: 'tool' },
      );

      // Per-agent repo-intel toggle (Agent editor). When an agent opts out we
      // skip all enrichment entirely so its prompt is identical to the
      // repo-intel-off baseline — independent of the global REPO_INTEL_ENABLED
      // flag, which still gates the facade internally.
      const repoIntelOn = agent.repoIntel !== false;
      if (!repoIntelOn) runLog.info('Repo intel disabled for this agent — skipping context enrichment');

      // T1.3 — callers-in-prompt. Best-effort: when repo-intel is off the facade
      // returns []; we omit the section and behavior is identical to the
      // pre-T1.3 prompt (acceptance #10).
      const callersDigest = repoIntelOn
        ? await this.buildCallersDigest(pull.repoId, diff, runLog)
        : undefined;

      // T3 — repo skeleton + "changed files are top-5%" framing. Both best-
      // effort: when repo-intel is off / unindexed the facade degrades and the
      // prompt is identical to the pre-T3 shape.
      const repoMap = repoIntelOn ? await this.buildRepoMapDigest(pull.repoId, runLog) : undefined;
      const rankNote = repoIntelOn ? await this.buildRankNote(pull.repoId, diff, runLog) : '';

      const task = taskLine(pull) + rankNote;

      // L02 — the agent's linked, globally enabled skills, in its link order.
      // That order is the order of the blocks under `## Skills / rules`.
      const skillLinks = await this.agents.listEnabledSkillsForAgent(agent.id);
      const skillBlocks = skillLinks.map((l) => renderSkillBlock(l.skill));
      if (skillBlocks.length > 0) {
        runLog.info(
          `Injecting ${skillBlocks.length} skill(s): ${skillLinks.map((l) => l.skill.name).join(', ')}`,
        );
      }

      // SPEC-005 — project context docs (agent first, then enabled skills), read
      // from the repo clone. Untrusted data; reviewer-core wraps them.
      const projectCtx = await this.projectContext.resolveForRun(
        workspaceId,
        { id: repo.id, clonePath: repo.clonePath },
        agent.id,
        (m) => runLog.info(m),
      );

      // ---- Engine: assemble → single-pass → grounding -----------------------
      // The pure review pipeline lives in @devdigest/reviewer-core (shared with
      // the CI runner). The service owns only I/O: repo-intel context resolution
      // above, and persistence + observability below.
      const outcome = await reviewPullRequest({
        systemPrompt: agent.systemPrompt,
        model: agent.model,
        diff,
        llm,
        // Per-agent review strategy (configured in the Agent editor); falls back
        // to the studio default. single-pass = whole diff in one call.
        strategy: agent.strategy ?? REVIEW_STRATEGY,
        // T1.3 — pass the callers digest only when we built one. assemblePrompt
        // omits the section when this is empty/undefined.
        ...(callersDigest ? { callers: callersDigest } : {}),
        // T3 — repo skeleton, same omit-when-empty contract.
        ...(repoMap ? { repoMap } : {}),
        // L02 — skills, same omit-when-empty contract.
        ...(skillBlocks.length > 0 ? { skills: skillBlocks } : {}),
        // SPEC-005 — project context, same omit-when-empty contract.
        ...(projectCtx.docs.length > 0 ? { specs: projectCtx.docs } : {}),
        // PR author's description/body — untrusted; assemblePrompt wraps +
        // truncates it. Omitted when the PR has no body.
        ...(pull.body ? { prDescription: pull.body } : {}),
        // PR intent — untrusted block in the prompt; the out-of-scope filter is
        // skipped at low confidence (too little evidence to drop findings on).
        ...(intentRun.status !== 'failed'
          ? {
              intent: {
                intent: intentRun.intent.intent,
                in_scope: intentRun.intent.in_scope,
                out_of_scope: intentRun.intent.out_of_scope,
              },
              scopeFilter: intentRun.scopeFilter,
            }
          : {}),
        task,
        sessionId: `${repo.owner}/${repo.name}#${pull.number}:${agent.name}`,
        onEvent: (e) => runLog.event(e.kind, e.msg, e.data),
        checkCancelled: () => {
          if (this.container.runBus.isCancelled(runId)) throw new RunCancelledError();
        },
      });
      const { tokensIn, tokensOut, costUsd, grounding } = outcome;

      const keptFindings = outcome.review.findings;

      const durationMs = Date.now() - start;

      // Deterministic blocker count (severity ≥ the agent's gate) — the signal
      // the timeline colors on, NOT the model's self-reported verdict.
      const blockers = countBlockers(keptFindings, agent.ciFailOn);

      // Per-slot / per-skill token weights for the trace's Prompt assembly (L02).
      // Counted BEFORE the run is marked done: the first tokenizer call loads the
      // BPE ranks, and the trace must not lag far behind the `done` status that
      // clients (and tests) poll before fetching it.
      const promptAssembly: RunTrace['prompt_assembly'] = {
        ...outcome.assembly,
        tokens: countPromptTokens(outcome.assembly, (text) => this.container.tokenizer.count(text)),
        skill_refs: skillLinks.map((l, i) => ({
          id: l.skill.id,
          name: l.skill.name,
          version: l.skill.version,
          tokens: this.container.tokenizer.count(skillBlocks[i]!),
        })),
        spec_refs: projectCtx.refs,
      };

      // ---- Persist: run status + review + findings, in one transaction ------
      const stored = await this.repo.completeRunWithReview(
        runId,
        {
          durationMs,
          tokensIn,
          tokensOut,
          costUsd,
          findingsCount: keptFindings.length,
          grounding,
          score: outcome.review.score,
          blockers,
          error: null,
        },
        {
          workspaceId,
          prId: pull.id,
          agentId: agent.id,
          runId,
          kind: 'review',
          verdict: outcome.review.verdict,
          summary: outcome.review.summary,
          score: outcome.review.score,
          model: agent.model,
        },
        keptFindings,
      );
      // `null` = cancelled (or deleted) while the model was answering: the answer
      // is dropped, and only the log-so-far is kept as the trace.
      if (stored) {
        runLog.result(
          `Persisted review ${stored.review.id} with ${stored.findings.length} finding(s)`,
        );
        // Mark the commit this review ran against so the PR list can tell
        // reviewed / needs-review (head moved) / stale apart. The run is already
        // `done`, so a failure here must not turn it into a failed run.
        await this.repo.markReviewed(pull.id, pull.headSha).catch((err: unknown) => {
          runLog.info(`could not mark the PR as reviewed: ${(err as Error).message}`);
        });
      } else {
        runLog.info('model answer discarded — run already cancelled');
      }

      const trace: RunTrace = !stored
        ? this.traceFromBuffer(runId, pull, agent, '0/0 passed', durationMs)
        : {
            config: {
              agent: agent.name,
              version: String(agent.version),
              provider: agent.provider,
              model: agent.model,
              pr: pull.number,
              source: 'local',
            },
            stats: {
              duration_ms: durationMs,
              tokens_in: tokensIn,
              tokens_out: tokensOut,
              cost_usd: costUsd,
              findings: stored.findings.length,
              grounding,
            },
            prompt_assembly: promptAssembly,
            tool_calls: outcome.chunks.map((c) => ({
              tool: 'review_file',
              args: c.label,
              meta: outcome.mode,
              ms: Math.round(durationMs / Math.max(outcome.chunks.length, 1)),
            })),
            raw_output: outcome.raw,
            memory_pulled: [],
            specs_read: projectCtx.refs?.map((r) => r.path) ?? [],
            // Persisted log = the run's FULL event buffer (incl. shared pre-work:
            // diff load + intent), not just events recorded inside this method.
            log: runLog.logFor(runId),
            intent: this.intentTrace(intentRun, outcome.scope),
          };
      if (stored) runLog.info('Run complete; trace persisted');
      const save = this.repo.saveRunTrace(runId, trace);
      // A discarded run may already be deleted, so its trace is best-effort.
      await (stored ? save : save.catch(() => undefined));
      this.container.runBus.complete(runId);

      return stored
        ? { review: stored.review, findings: stored.findings, grounding, raw: outcome.review }
        : null;
    } catch (err) {
      // Failure/cancel: persist status + the error text + the log-so-far so the
      // run (and WHY it failed) is visible on the UI after a reload.
      const cancelled = err instanceof RunCancelledError;
      const status = cancelled ? 'cancelled' : 'failed';
      const msg = cancelled ? 'Cancelled by user' : redactSecrets((err as Error).message);
      runLog.error(cancelled ? 'Run cancelled by user' : `Run failed: ${msg}`);
      await this.repo
        .completeAgentRun(runId, {
          status,
          durationMs: Date.now() - start,
          tokensIn: 0,
          tokensOut: 0,
          findingsCount: 0,
          grounding: '0/0 passed',
          error: msg,
        })
        .catch(() => undefined);
      await this.repo
        .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed', Date.now() - start))
        .catch(() => undefined);
      this.container.runBus.complete(runId);
      throw err;
    }
  }

  /**
   * Resolve the PR intent once per run (shared by every agent): reuse the stored
   * one when the PR is unchanged, regenerate otherwise. Never throws.
   */
  private async resolveIntent(
    workspaceId: string,
    pull: PullRow,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<IntentRun> {
    let diffTokens: number | null = null;
    try {
      diffTokens = this.countTokens(diff.raw);
    } catch {
      /* ratio is informational only */
    }
    try {
      const { result, usage, scopeFilter } = await runLog.step(
        'Resolving PR intent',
        () => this.intents.ensure(workspaceId, pull.id),
        { kind: 'tool' },
      );
      const status = result.regenerated ? 'regenerated' : 'reused';
      const { intent } = result;
      const scope = scopeFilter ? 'applied' : 'skipped (low confidence)';
      const spent = usage
        ? `${usage.tokensIn}/${usage.tokensOut} tokens in/out vs diff ${diffTokens ?? '?'} tokens` +
          (diffTokens ? ` (${Math.round(((usage.tokensIn + usage.tokensOut) / diffTokens) * 100)}%)` : '')
        : 'no model call';
      runLog.info(
        `Intent ${status} · ${intent.provider ?? '?'}/${intent.model ?? '?'} · ${spent} · confidence ${intent.confidence} · scope filter ${scope}`,
      );
      return { status, intent, scopeFilter, usage, diffTokens };
    } catch (err) {
      const error = redactSecrets(err instanceof Error ? err.message : String(err));
      runLog.info(`intent unavailable — reviewing without scope filter: ${error}`);
      return { status: 'failed', diffTokens, error };
    }
  }

  /** The run trace's `intent` block. */
  private intentTrace(
    intentRun: IntentRun,
    scope: { filtered: unknown[]; signal: unknown } | null,
  ): RunIntentTrace {
    if (intentRun.status === 'failed') {
      return { status: 'failed', diff_tokens: intentRun.diffTokens, error: intentRun.error };
    }
    return {
      status: intentRun.status,
      provider: intentRun.intent.provider,
      model: intentRun.intent.model,
      tokens_in: intentRun.usage?.tokensIn ?? null,
      tokens_out: intentRun.usage?.tokensOut ?? null,
      cost_usd: intentRun.usage?.costUsd ?? null,
      diff_tokens: intentRun.diffTokens,
      confidence: intentRun.intent.confidence,
      scope_filter: intentRun.scopeFilter ? 'applied' : 'skipped_low_confidence',
      filtered_out: scope?.filtered.length ?? 0,
      out_of_scope_signal: !!scope?.signal,
      error: null,
    };
  }

  /**
   * Build a compact "Callers of changed symbols" digest for the prompt.
   *
   * Returns `undefined` when nothing should be added (flag off, no callers
   * found, or repo-intel errors) — `reviewPullRequest` omits the section in
   * that case (acceptance #10: flag off → identical prompt).
   *
   * Compact format: one bullet per caller, grouped by file. Trimmed (limit 10
   * rows per `getCallerSignatures` call) so the section stays under ~600
   * tokens even on heavy PRs.
   */
  private async buildCallersDigest(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return undefined;
    let rows;
    try {
      rows = await this.container.repoIntel.getCallerSignatures(repoId, changedFiles, 10);
    } catch (err) {
      // Never let an enrichment break the run — surface only as a Live Log info.
      runLog.info(`callers digest: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
    if (rows.length === 0) return undefined;

    const byFile = new Map<string, string[]>();
    for (const r of rows) {
      const lines = byFile.get(r.file) ?? [];
      lines.push(`- \`${r.symbol}\` — ${r.signature}`);
      byFile.set(r.file, lines);
    }
    const out: string[] = [];
    for (const [file, lines] of byFile) {
      out.push(`### ${file}`);
      out.push(...lines);
    }
    runLog.info(`callers digest: ${rows.length} caller signature(s) attached`);
    return out.join('\n');
  }

  /**
   * T3 — fetch the cached repo skeleton for the prompt's `## Repo skeleton`
   * slot. Returns `undefined` when repo-intel is off / the repo isn't indexed
   * (the facade degrades), so the prompt stays identical to the pre-T3 shape.
   */
  private async buildRepoMapDigest(
    repoId: string,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    try {
      const map = await this.container.repoIntel.getRepoMap(repoId);
      if (map.degraded || map.text.trim().length === 0) return undefined;
      runLog.info(`repo map: ${map.tokens} token(s) attached (cached=${map.cached})`);
      return map.text;
    } catch (err) {
      runLog.info(`repo map: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
  }

  /**
   * T3 — a one-line "N of M changed files are in the top 5% most-depended-on"
   * note appended to the task framing, so the model prioritises hot core files.
   * Empty string when repo-intel is off / no changed file is hot.
   */
  private async buildRankNote(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return '';
    try {
      const ranks = await this.container.repoIntel.getFileRank(repoId, changedFiles);
      if (ranks.length === 0) return '';
      const hot = ranks.filter((r) => r.percentile >= 95);
      if (hot.length === 0) return '';
      runLog.info(`file rank: ${hot.length}/${changedFiles.length} changed file(s) in top 5%`);
      return `\n\n${hot.length} of ${changedFiles.length} changed file(s) are in the top 5% most-depended-on (high blast risk) — prioritise their correctness.`;
    } catch {
      return '';
    }
  }

  /**
   * A minimal RunTrace whose `log` is the run's full SSE buffer — persisted on
   * failure/cancel (and pre-work failures) so the events (and WHY it failed)
   * survive a reload, not just the in-memory stream.
   */
  private traceFromBuffer(
    runId: string,
    pull: PullRow,
    agent: AgentRow,
    grounding: string,
    durationMs = 0,
  ): RunTrace {
    return {
      config: {
        agent: agent.name,
        version: String(agent.version),
        provider: agent.provider,
        model: agent.model,
        pr: pull.number,
        source: 'local',
      },
      stats: { duration_ms: durationMs, tokens_in: 0, tokens_out: 0, cost_usd: null, findings: 0, grounding },
      prompt_assembly: { system: agent.systemPrompt, skills: null, memory: null, specs: null, user: '' },
      tool_calls: [],
      raw_output: '',
      memory_pulled: [],
      specs_read: [],
      log: this.container.runBus.buffer(runId).map((e) => ({ t: e.t, kind: e.kind, msg: e.msg })),
    };
  }
}
