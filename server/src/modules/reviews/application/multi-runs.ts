import type { MultiAgentRun, MultiAgentRunSummary } from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import { toMultiAgentRun, toMultiRunSummary } from '../domain/multi-run.js';
import type { MultiRunStore } from '../ports.js';

/** Reads of multi-agent runs; starting one is `ReviewService.startReview`. */
export class MultiRunService {
  constructor(
    private deps: {
      store: MultiRunStore;
      pullExists: (workspaceId: string, prId: string) => Promise<boolean>;
    },
  ) {}

  async get(workspaceId: string, id: string): Promise<MultiAgentRun> {
    const source = await this.deps.store.getMultiRun(workspaceId, id);
    if (!source) throw new NotFoundError('Multi-agent run not found');
    return toMultiAgentRun(source);
  }

  async listForPull(
    workspaceId: string,
    prId: string,
    limit: number,
  ): Promise<MultiAgentRunSummary[]> {
    if (!(await this.deps.pullExists(workspaceId, prId))) {
      throw new NotFoundError('Pull request not found');
    }
    const items = await this.deps.store.listMultiRunsForPull(workspaceId, prId, limit);
    return items.map(toMultiRunSummary);
  }
}
