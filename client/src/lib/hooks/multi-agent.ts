/* hooks/multi-agent.ts — multi-agent runs: one run, a PR's runs, per-column cancel. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { MultiAgentRun, MultiAgentRunSummary } from "@devdigest/shared";
import { api } from "../api";
import { queryKeys } from "./query-keys";

/** How often a multi-run re-polls while something is still running. */
const MULTI_RUN_POLL_MS = 3000;

/** Default length of a PR's multi-run list. */
const MULTI_RUN_LIST_LIMIT = 10;

const listPath = (prId: string | null | undefined, limit: number) =>
  `/pulls/${prId}/multi-agent-runs?limit=${limit}`;

/** One multi-run; polls until every column is terminal. */
export function useMultiAgentRun(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.multiAgentRun(id),
    queryFn: () => api.get<MultiAgentRun>(`/multi-agent-runs/${id}`),
    enabled: !!id,
    refetchInterval: (query) => (query.state.data?.status === "running" ? MULTI_RUN_POLL_MS : false),
  });
}

/** A PR's multi-runs, newest first. */
export function usePrMultiAgentRuns(prId: string | null | undefined, limit = MULTI_RUN_LIST_LIMIT) {
  return useQuery({
    queryKey: queryKeys.prMultiAgentRuns(prId, limit),
    queryFn: () => api.get<MultiAgentRunSummary[]>(listPath(prId, limit)),
    enabled: !!prId,
  });
}

/** The PR's newest multi-run, or null when there is none or no list was ever loaded.
    A failed refetch keeps the last one. Errors stay silent: the link is optional. */
export function usePrLatestMultiRun(prId: string | null | undefined): MultiAgentRunSummary | null {
  const { data } = useQuery({
    queryKey: queryKeys.prMultiAgentRuns(prId, 1),
    queryFn: () => api.get<MultiAgentRunSummary[]>(listPath(prId, 1)),
    enabled: !!prId,
    meta: { silent: true },
    refetchInterval: (query) => (query.state.data?.[0]?.status === "running" ? MULTI_RUN_POLL_MS : false),
  });
  return data?.[0] ?? null;
}

/** Cancel the agent run behind one column of a multi-run. */
export function useCancelMultiRunColumn(multiRunId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.post<{ ok: boolean }>(`/runs/${runId}/cancel`),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.multiAgentRun(multiRunId) }),
  });
}
