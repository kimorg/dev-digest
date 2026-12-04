/* hooks/eval.ts — React Query hooks for the eval pipeline (SPEC-007): cases,
   eval runs, the dashboard and Compare. Polling (2 s) runs only while something
   is in progress. */
"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { queryKeys } from "./query-keys";
import type {
  EvalAgentRunsView,
  EvalCaseDryRunInput,
  EvalCaseListItem,
  EvalCaseRecord,
  EvalCaseResult,
  EvalCaseRunStarted,
  EvalCaseUpsertInput,
  EvalCompareResult,
  EvalDashboardView,
  EvalRunAllResult,
  EvalSuiteRunDetail,
  EvalSuiteRunStarted,
} from "@devdigest/shared";

/** How often an in-progress run (or a running single-case result) is re-read. */
export const EVAL_POLL_MS = 2000;

export function isRunInProgress(status: string | null | undefined): boolean {
  return status === "queued" || status === "running";
}

export function useEvalDashboard() {
  return useQuery({
    queryKey: queryKeys.evalDashboard(),
    queryFn: () => api.get<EvalDashboardView>("/eval-dashboard"),
  });
}

/** History + trend + tiles of one agent. `days` null = all time. */
export function useAgentEvalRuns(agentId: string | null | undefined, days: number | null) {
  return useQuery({
    queryKey: queryKeys.agentEvalRuns(agentId, days),
    queryFn: () => api.get<EvalAgentRunsView>(`/agents/${agentId}/eval-runs${days == null ? "" : `?days=${days}`}`),
    enabled: !!agentId,
  });
}

/** One eval run; polls every 2 s while it is queued or running, then stops. */
export function useEvalRun(id: string | null | undefined) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.evalRun(id),
    queryFn: () => api.get<EvalSuiteRunDetail>(`/eval-runs/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (isRunInProgress(q.state.data?.status) ? EVAL_POLL_MS : false),
  });
  // When a run settles, the lists that show it (history, dashboard, case rows) are stale.
  const wasInProgress = React.useRef(false);
  const status = query.data?.status;
  const agentId = query.data?.agent_id;
  React.useEffect(() => {
    if (isRunInProgress(status)) {
      wasInProgress.current = true;
    } else if (status && wasInProgress.current) {
      wasInProgress.current = false;
      qc.invalidateQueries({ queryKey: queryKeys.agentEvalRuns(agentId) });
      qc.invalidateQueries({ queryKey: queryKeys.agentEvalCases(agentId) });
      qc.invalidateQueries({ queryKey: queryKeys.evalDashboard() });
    }
  }, [status, agentId, qc]);
  return query;
}

/** A listed run kept fresh: while it is queued or running its detail is polled; otherwise the listed row is returned. */
export function useLiveEvalRun<T extends { id: string; status: string }>(run: T | null | undefined) {
  const polled = useEvalRun(run && isRunInProgress(run.status) ? run.id : null);
  return polled.data && isRunInProgress(run?.status) ? polled.data : (run ?? null);
}

/** Active cases of an agent with their latest result. Polls while a result is running (or `isPolling`). */
export function useAgentEvalCases(agentId: string | null | undefined, opts?: { isPolling?: boolean }) {
  return useQuery({
    queryKey: queryKeys.agentEvalCases(agentId),
    queryFn: () => api.get<EvalCaseListItem[]>(`/agents/${agentId}/eval-cases`),
    enabled: !!agentId,
    refetchInterval: (q) =>
      opts?.isPolling || q.state.data?.some((c) => c.latest_result?.status === "running") ? EVAL_POLL_MS : false,
  });
}

export function useEvalCompare(base: string | null | undefined, head: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.evalCompare(base, head),
    queryFn: () => api.get<EvalCompareResult>(`/eval-runs/compare?base=${base}&head=${head}`),
    enabled: !!base && !!head,
  });
}

export function useCreateEvalCaseFromFinding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { findingId: string }) => api.post<EvalCaseRecord>(`/findings/${v.findingId}/eval-case`),
    onSuccess: (data) => qc.invalidateQueries({ queryKey: queryKeys.agentEvalCases(data.agent_id) }),
  });
}

export function useCreateEvalCase(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: EvalCaseUpsertInput) => api.post<EvalCaseRecord>(`/agents/${agentId}/eval-cases`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.agentEvalCases(agentId) }),
  });
}

export function useUpdateEvalCase(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; input: EvalCaseUpsertInput }) =>
      api.patch<EvalCaseRecord>(`/eval-cases/${v.id}`, v.input),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.agentEvalCases(agentId) }),
  });
}

export function useDeleteEvalCase(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<void>(`/eval-cases/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.agentEvalCases(agentId) }),
  });
}

export function useRunEvalCase(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<EvalCaseRunStarted>(`/eval-cases/${id}/runs`),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.agentEvalCases(agentId) }),
  });
}

/** Dry run of unsaved modal content. The modal shows its own banner, so no global toast. */
export function useDryRunEvalCase(agentId: string) {
  return useMutation({
    mutationFn: (input: EvalCaseDryRunInput) =>
      api.post<EvalCaseResult>(`/agents/${agentId}/eval-cases/dry-run`, input),
    meta: { silent: true },
  });
}

export function useStartEvalRun(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<EvalSuiteRunStarted>(`/agents/${agentId}/eval-runs`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.agentEvalRuns(agentId) });
      qc.invalidateQueries({ queryKey: queryKeys.evalDashboard() });
    },
  });
}

/** Queue every eligible agent. A 422 carries `details.skipped`; the dashboard builds its own toast. */
export function useRunAllEvals() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<EvalRunAllResult>("/eval-runs/run-all"),
    meta: { silent: true },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.evalDashboard() }),
  });
}
