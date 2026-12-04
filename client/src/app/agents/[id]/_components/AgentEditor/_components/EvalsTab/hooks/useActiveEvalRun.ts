"use client";

import { isRunInProgress, useAgentEvalRuns, useEvalRun } from "@/lib/hooks/eval";

/** The agent's eval history plus its in-progress run (polled every 2 s until it settles). */
export function useActiveEvalRun(agentId: string) {
  const runs = useAgentEvalRuns(agentId, null);
  const listed = runs.data?.runs.find((r) => isRunInProgress(r.status)) ?? null;
  const polled = useEvalRun(listed?.id);
  // Prefer the polled detail (fresher progress); a settled detail means the list refetch is on its way.
  const active = polled.data && isRunInProgress(polled.data.status) ? polled.data : listed;
  return { runs, active };
}
