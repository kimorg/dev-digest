import type { ReviewRunTarget } from '@devdigest/shared';
import type { MultiRunAgent, MultiRunListItem, MultiRunSource } from './types.js';

/** Storage of multi-agent runs. Every read and write is workspace-scoped. */
export interface MultiRunStore {
  /**
   * Create a multi-run with one `running` agent run per agent, in order, atomically.
   * Rejects with `MultiRunActiveError` while the PR has an active multi-run.
   */
  createMultiRun(input: {
    workspaceId: string;
    prId: string;
    agents: MultiRunAgent[];
  }): Promise<{ multiRunId: string; runs: ReviewRunTarget[] }>;

  getMultiRun(workspaceId: string, id: string): Promise<MultiRunSource | undefined>;

  /** Newest first. */
  listMultiRunsForPull(
    workspaceId: string,
    prId: string,
    limit: number,
  ): Promise<MultiRunListItem[]>;
}
