/* Fixtures and a provider wrapper shared by the multi-agent review tests. */
import React from "react";
import { render, type RenderResult } from "@testing-library/react";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { QueryClientProvider } from "@tanstack/react-query";
import type { Agent, AgentColumn, AgentColumnFinding, MatchGroup, MultiAgentRun } from "@devdigest/shared";
import { createQueryClient } from "@/lib/query-client";
import { ToastProvider } from "@/lib/toast";
import common from "../../messages/en/common.json";
import multiAgent from "../../messages/en/multiAgent.json";
import prReview from "../../messages/en/prReview.json";
import runs from "../../messages/en/runs.json";
import shell from "../../messages/en/shell.json";

export const messages = { common, multiAgent, prReview, runs, shell } as unknown as AbstractIntlMessages;

/** The app's client (with its global error toasts), without retries. */
export function testQueryClient() {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } });
  return client;
}

export function renderWithProviders(ui: React.ReactElement): RenderResult {
  const client = testQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={messages} now={new Date("2026-12-22T12:00:00Z")} timeZone="UTC">
        <ToastProvider>{ui}</ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

export function agent(id: string, name: string, over: Partial<Agent> = {}): Agent {
  return {
    id,
    name,
    description: `${name} description`,
    provider: "openai",
    model: "gpt-4.1",
    system_prompt: "x",
    enabled: true,
    version: 1,
    strategy: "single-pass",
    ci_fail_on: "critical",
    repo_intel: true,
    has_history: false,
    est_duration_ms: null,
    est_cost_usd: null,
    ...over,
  };
}

export function finding(id: string, over: Partial<AgentColumnFinding> = {}): AgentColumnFinding {
  return {
    id,
    severity: "WARNING",
    category: "perf",
    title: `Finding ${id}`,
    file: "src/a.ts",
    start_line: 3,
    end_line: 7,
    confidence: 0.95,
    rationale: `Rationale of ${id}`,
    suggestion: null,
    state: "pending",
    ...over,
  };
}

export function column(runId: string, name: string | null, over: Partial<AgentColumn> = {}): AgentColumn {
  return {
    run_id: runId,
    agent_id: `agent-${runId}`,
    agent_name: name,
    provider: "openai",
    model: "gpt-4.1",
    status: "done",
    error: null,
    verdict: "comment",
    score: 71,
    summary: `${name} summary`,
    duration_ms: 8200,
    cost_usd: 0.06,
    tokens_in: 100,
    tokens_out: 10,
    findings: [],
    ...over,
  };
}

export function multiRun(columns: AgentColumn[], over: Partial<MultiAgentRun> = {}): MultiAgentRun {
  return {
    id: "m1",
    pr_id: "pr1",
    pr_number: 482,
    pr_title: "Add rate limiting",
    ran_at: "2026-12-22T11:00:00Z",
    status: columns.some((c) => c.status === "running") ? "running" : "done",
    agent_count: columns.length,
    elapsed_ms: 8200,
    total_cost_usd: 0.2,
    cost_incomplete: false,
    intent_cost_usd: 0,
    total_tokens_in: 100,
    total_tokens_out: 10,
    columns,
    groups: [] as MatchGroup[],
    ...over,
  };
}
