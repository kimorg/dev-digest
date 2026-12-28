/* agent-selection.ts — which agents a multi-agent run starts, shared by the PR
   picker and Configure run. Pure functions only. */
import type { Agent } from "@devdigest/shared";

export const MIN_MULTI_RUN_AGENTS = 2;
export const MAX_MULTI_RUN_AGENTS = 8;
export const AGENT_SELECTION_STORAGE_KEY = "dd-multi-agent-selection";

/** Enough agents for a multi-agent run; fewer means a single review. */
export function isMultiRun(ids: string[]): boolean {
  return ids.length >= MIN_MULTI_RUN_AGENTS;
}

/** The first agents that fit in one run, in list order. */
export function selectFirst(ids: string[]): string[] {
  return ids.slice(0, MAX_MULTI_RUN_AGENTS);
}

/** The saved selection limited to the enabled agents, in list order. With nothing
    saved, the first agents that fit are selected. */
export function restoreSelection(saved: string[] | null, enabledIds: string[]): string[] {
  if (saved === null) return selectFirst(enabledIds);
  return selectFirst(enabledIds.filter((id) => saved.includes(id)));
}

/** Check or uncheck one agent; checking is ignored once the run is full. */
export function toggleAgent(selected: string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((x) => x !== id);
  return selected.length >= MAX_MULTI_RUN_AGENTS ? selected : [...selected, id];
}

export interface SelectionEstimate {
  /** Longest of the known durations (the agents run in parallel). */
  durationMs: number | null;
  /** Sum of the known costs. */
  costUsd: number | null;
  /** Selected agents without run history. */
  noHistory: number;
}

export function estimateSelection(
  agents: Pick<Agent, "has_history" | "est_duration_ms" | "est_cost_usd">[],
): SelectionEstimate {
  const known = agents.filter((a) => a.has_history);
  const durations = known.flatMap((a) => (a.est_duration_ms == null ? [] : [a.est_duration_ms]));
  const costs = known.flatMap((a) => (a.est_cost_usd == null ? [] : [a.est_cost_usd]));
  return {
    durationMs: durations.length ? Math.max(...durations) : null,
    costUsd: costs.length ? costs.reduce((sum, c) => sum + c, 0) : null,
    noHistory: agents.length - known.length,
  };
}
