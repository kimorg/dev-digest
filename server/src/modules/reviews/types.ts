import type { AgentColumn } from '@devdigest/shared';

/** A multi-agent run as stored: what the status, sums and match groups are derived from. */
export interface MultiRunSource {
  id: string;
  prId: string;
  prNumber: number;
  prTitle: string;
  ranAt: Date;
  /** The stored settle time; null while active, or when the settle was missed. */
  finishedAt: Date | null;
  /** End times of the columns that have one; read only when `finishedAt` is null. */
  columnEnds?: Date[];
  intentCostUsd: number | null;
  /** In request order. */
  columns: AgentColumn[];
}

/** One agent to start as a column of a new multi-agent run. */
export interface MultiRunAgent {
  id: string;
  name: string;
  provider: string;
  model: string;
}

/** A multi-agent run as listed for a PR. */
export interface MultiRunListItem {
  id: string;
  ranAt: Date;
  columnStatuses: AgentColumn['status'][];
}
