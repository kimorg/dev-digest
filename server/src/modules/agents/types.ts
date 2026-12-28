/** Means over an agent's recent runs; null when none of them has the value. */
export interface AgentRunEstimate {
  durationMs: number | null;
  costUsd: number | null;
}
