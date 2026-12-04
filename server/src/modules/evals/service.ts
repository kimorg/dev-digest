import type {
  EvalAgentRunsView,
  EvalCaseListItem,
  EvalCaseRecord,
  EvalCaseUpsertInput,
  EvalCompareResult,
  EvalDashboardAgent,
  EvalDashboardView,
  EvalSuiteRunDetail,
  UnifiedDiff,
} from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import type { EvalCaseStore, EvalRunStore, EvalSourceReader } from './ports.js';
import {
  AGENT_RUNS_LIMIT,
  MAX_CASE_DIFF_BYTES,
  MAX_CASE_NAME_CHARS,
  MAX_PR_BODY_CHARS,
  MAX_PR_TITLE_CHARS,
  RECALL_TREND_POINTS,
  RECENT_EVAL_RUNS_LIMIT,
} from './constants.js';
import {
  assertCaseInput,
  caseKindFromDecision,
  diffByteLength,
  frozenFileDiff,
  isRangeInDiff,
} from './domain/case-rules.js';
import { compareRuns } from './domain/compare.js';
import {
  CompareAgentMismatchError,
  DiffTooLargeError,
  DiffUnavailableError,
  FindingHasNoAgentError,
  FindingOutsideDiffError,
  FindingUndecidedError,
} from './domain/errors.js';
import { toTrendPoint, truncate } from './helpers.js';

export interface EvalServiceDeps {
  cases: EvalCaseStore;
  runs: EvalRunStore;
  source: EvalSourceReader;
  parseDiff: (raw: string) => UnifiedDiff;
  /** Fails stale runs; every read and start calls it first (AC-74). */
  reapStale: () => Promise<void>;
  now?: () => Date;
}

const DAY_MS = 86_400_000;

/** Eval cases, history, dashboard and Compare. Run execution lives in `EvalExecutor`. */
export class EvalService {
  private now: () => Date;

  constructor(private deps: EvalServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  private async requireAgent(workspaceId: string, agentId: string) {
    const agent = await this.deps.source.getAgent(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  /** `created` is false when an active case for the (finding, agent) pair already exists (AC-6). */
  async createFromFinding(
    workspaceId: string,
    findingId: string,
  ): Promise<{ record: EvalCaseRecord; created: boolean }> {
    const { cases, source, parseDiff } = this.deps;
    const src = await source.getFinding(workspaceId, findingId);
    if (!src) throw new NotFoundError('Finding not found');

    const kind = caseKindFromDecision(src.acceptedAt, src.dismissedAt);
    if (!kind) throw new FindingUndecidedError();
    if (!src.agentId) throw new FindingHasNoAgentError();
    const agent = await source.getAgent(workspaceId, src.agentId);
    if (!agent) throw new FindingHasNoAgentError();

    const existing = await cases.findActiveByFinding(workspaceId, agent.id, findingId);
    if (existing) return { record: existing, created: false };

    if (!src.patch) throw new DiffUnavailableError();
    const frozen = frozenFileDiff(src.file, src.patch);
    if (diffByteLength(frozen) > MAX_CASE_DIFF_BYTES) throw new DiffTooLargeError(MAX_CASE_DIFF_BYTES);
    if (!isRangeInDiff(parseDiff(frozen), src.file, src.startLine, src.endLine)) {
      throw new FindingOutsideDiffError();
    }

    const active = new Set((await cases.listActive(workspaceId, agent.id)).map((c) => c.name));
    const base = truncate(src.title, MAX_CASE_NAME_CHARS - 10);
    const name = active.has(base) ? `${base} · ${findingId.slice(0, 8)}` : base;

    try {
      const record = await cases.insert({
        workspaceId,
        agentId: agent.id,
        name,
        caseKind: kind,
        source: 'finding',
        sourceFindingId: findingId,
        inputDiff: frozen,
        inputMeta: {
          title: truncate(src.pr.title, MAX_PR_TITLE_CHARS),
          body: truncate(src.pr.body ?? '', MAX_PR_BODY_CHARS),
          pr_number: src.pr.number,
          author: src.pr.author,
        },
        expected: [
          {
            file: src.file,
            start_line: src.startLine,
            end_line: src.endLine,
            severity: src.severity,
            category: src.category,
            title: src.title,
          },
        ],
      });
      return { record, created: true };
    } catch (err) {
      // A concurrent request created the same case first: answer with it (AC-6).
      const again = await cases.findActiveByFinding(workspaceId, agent.id, findingId);
      if (again) return { record: again, created: false };
      throw err;
    }
  }

  async createCase(
    workspaceId: string,
    agentId: string,
    input: EvalCaseUpsertInput,
  ): Promise<EvalCaseRecord> {
    await this.requireAgent(workspaceId, agentId);
    assertCaseInput(input, this.deps.parseDiff);
    return this.deps.cases.insert({
      workspaceId,
      agentId,
      name: input.name,
      caseKind: input.case_kind,
      source: 'manual',
      sourceFindingId: null,
      inputDiff: input.input_diff,
      inputMeta: input.input_meta,
      expected: input.expected_output,
    });
  }

  /** Diff and PR meta of a finding-born case are read-only: the input values are ignored (AC-47). */
  async updateCase(
    workspaceId: string,
    id: string,
    input: EvalCaseUpsertInput,
  ): Promise<EvalCaseRecord> {
    const existing = await this.deps.cases.getActive(workspaceId, id);
    if (!existing) throw new NotFoundError('Eval case not found');
    const frozen = existing.source === 'finding';
    const merged = {
      case_kind: input.case_kind,
      input_diff: frozen ? existing.input_diff : input.input_diff,
      input_meta: frozen ? existing.input_meta : input.input_meta,
      expected_output: input.expected_output,
    };
    assertCaseInput(merged, this.deps.parseDiff);
    const updated = await this.deps.cases.update(workspaceId, id, {
      name: input.name,
      caseKind: merged.case_kind,
      inputDiff: merged.input_diff,
      inputMeta: merged.input_meta,
      expected: merged.expected_output,
    });
    if (!updated) throw new NotFoundError('Eval case not found');
    return updated;
  }

  async archiveCase(workspaceId: string, id: string): Promise<void> {
    if (!(await this.deps.cases.archive(workspaceId, id))) {
      throw new NotFoundError('Eval case not found');
    }
  }

  async listCases(workspaceId: string, agentId: string): Promise<EvalCaseListItem[]> {
    await this.requireAgent(workspaceId, agentId);
    await this.deps.reapStale();
    const list = await this.deps.cases.listActive(workspaceId, agentId);
    const latest = await this.deps.cases.latestResults(list.map((c) => c.id));
    return list.map((c) => ({ ...c, latest_result: latest.get(c.id) ?? null }));
  }

  async getAgentRuns(
    workspaceId: string,
    agentId: string,
    days: number | null,
  ): Promise<EvalAgentRunsView> {
    await this.requireAgent(workspaceId, agentId);
    await this.deps.reapStale();
    const since = days ? new Date(this.now().getTime() - days * DAY_MS) : null;
    const [runs, completed, active] = await Promise.all([
      this.deps.runs.listForAgent(workspaceId, agentId, since, AGENT_RUNS_LIMIT),
      this.deps.runs.latestCompletedForAgent(workspaceId, agentId, 2),
      this.deps.cases.listActive(workspaceId, agentId),
    ]);
    return {
      agent_id: agentId,
      active_cases: active.length,
      runs,
      trend: runs
        .filter((r) => r.status === 'completed')
        .reverse()
        .map(toTrendPoint),
      latest_completed: completed[0] ?? null,
      previous_completed: completed[1] ?? null,
    };
  }

  /**
   * `previous_completed` is the newest completed run OLDER than `latest_run`:
   * the base of the deltas shown next to the latest run's metrics.
   */
  async getDashboard(workspaceId: string): Promise<EvalDashboardView> {
    await this.deps.reapStale();
    const [agents, counts, summaries, recent] = await Promise.all([
      this.deps.source.listAgents(workspaceId),
      this.deps.cases.countActiveByAgent(workspaceId),
      this.deps.runs.summariesByAgent(workspaceId),
      this.deps.runs.listRecent(workspaceId, RECENT_EVAL_RUNS_LIMIT),
    ]);
    const rows: EvalDashboardAgent[] = agents.map((a) => {
      const s = summaries.get(a.id);
      const latest = s?.latest ?? null;
      const completed = s?.completed ?? [];
      return {
        agent_id: a.id,
        agent_name: a.name,
        provider: a.provider,
        model: a.model,
        strategy: a.strategy,
        enabled: a.enabled,
        active_cases: counts.get(a.id) ?? 0,
        latest_run: latest,
        previous_completed: latest?.status === 'completed' ? (completed[1] ?? null) : (completed[0] ?? null),
        recall_trend: completed
          .slice(0, RECALL_TREND_POINTS)
          .reverse()
          .map((r) => r.recall),
      };
    });
    rows.sort((x, y) => {
      const a = x.latest_run?.created_at;
      const b = y.latest_run?.created_at;
      if (a && b) return a < b ? 1 : a > b ? -1 : 0;
      if (a) return -1;
      if (b) return 1;
      return x.agent_name.localeCompare(y.agent_name);
    });
    return { agents: rows, recent_runs: recent };
  }

  async getRun(workspaceId: string, id: string): Promise<EvalSuiteRunDetail> {
    await this.deps.reapStale();
    const run = await this.deps.runs.getSuiteRun(workspaceId, id);
    if (!run) throw new NotFoundError('Eval run not found');
    return run;
  }

  async compare(workspaceId: string, baseId: string, headId: string): Promise<EvalCompareResult> {
    await this.deps.reapStale();
    const [base, head] = await Promise.all([
      this.deps.runs.forCompare(workspaceId, baseId),
      this.deps.runs.forCompare(workspaceId, headId),
    ]);
    if (!base || !head) throw new NotFoundError('Eval run not found');
    if (base.run.agent_id !== head.run.agent_id) throw new CompareAgentMismatchError();
    return { base: base.run, head: head.run, ...compareRuns(base.side, head.side) };
  }
}
