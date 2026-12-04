import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalDashboardAgent, EvalDashboardView as DashboardData, EvalSuiteRun } from "@devdigest/shared";
import evalMessages from "../../../../../messages/en/eval.json";
import common from "../../../../../messages/en/common.json";
import { installFetch, calledRequests } from "@/test/fetch-router";
import { makeRun } from "@/test/eval-fixtures";

const notifyError = vi.fn();
vi.mock("@/lib/toast", () => ({
  notify: { error: (m: string) => notifyError(m), success: vi.fn(), info: vi.fn(), toast: vi.fn() },
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ crumb, children }: { crumb: { label: string }[]; children: React.ReactNode }) => (
    <div>
      <nav aria-label="breadcrumb">{crumb.map((c) => c.label).join(" › ")}</nav>
      {children}
    </div>
  ),
}));

import { EvalDashboardView } from "./EvalDashboardView";

function agent(over: Partial<EvalDashboardAgent> = {}): EvalDashboardAgent {
  return {
    agent_id: "a1",
    agent_name: "Security Reviewer",
    provider: "openai",
    model: "gpt-4.1",
    strategy: "single-pass",
    enabled: true,
    active_cases: 5,
    latest_run: null,
    previous_completed: null,
    recall_trend: [],
    ...over,
  };
}

function renderView(data: DashboardData, extra?: Parameters<typeof installFetch>[0]) {
  const spy = installFetch((url, init) => {
    if (url === "/eval-dashboard") return { body: data };
    return extra?.(url, init);
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: evalMessages, common }}>
        <EvalDashboardView />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return spy;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  notifyError.mockClear();
});

const DONE = makeRun({ id: "r1", agent_version: 3, recall: 0.8, precision: 0.9, citation_accuracy: 0.95, cases_passed: 4, cases_total: 5 });

describe("EvalDashboardView — layout (AC-92…AC-97, AC-104)", () => {
  it("shows breadcrumb, title, subtitle, Run all, agent rows and the runs table", async () => {
    const withRun = agent({ latest_run: DONE, recall_trend: [0.6, 0.7, 0.8] });
    const noRuns = agent({ agent_id: "a2", agent_name: "Perf Reviewer", model: "claude-x" });
    renderView({
      agents: [withRun, noRuns],
      recent_runs: [DONE, makeRun({ id: "r0", agent_version: 2, status: "completed", recall: null, cases_passed: 3, cases_total: 4, cases_errored: 1 })],
    });

    expect(screen.getByRole("navigation", { name: "breadcrumb" })).toHaveTextContent("Skills Lab › Eval Dashboard");
    expect(screen.getByRole("heading", { name: "Eval Dashboard" })).toBeInTheDocument();
    expect(screen.getByText("Regression harness across all reviewer agents · pick an agent to see its runs")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all agents" })).toBeInTheDocument();

    const row = await screen.findByRole("link", { name: "Open eval page of Security Reviewer" });
    expect(row).toHaveAttribute("href", "/eval/a1"); // AC-94
    expect(within(row).getByText("gpt-4.1")).toBeInTheDocument();
    expect(within(row).getByText(/^Last run v3 · \d{4}-\d{2}-\d{2} \d{2}:\d{2} · 4\/5 pass$/)).toBeInTheDocument();
    for (const [label, value] of [["RECALL", "80%"], ["PREC", "90%"], ["CITE", "95%"]] as const) {
      expect(within(row).getByText(label).nextElementSibling).toHaveTextContent(value);
    }
    expect(row.querySelector('svg[width="90"]')).not.toBeNull(); // recall sparkline

    // agent without a completed run (AC-95)
    const empty = screen.getByRole("link", { name: "Open eval page of Perf Reviewer" });
    expect(within(empty).getByText("No eval runs yet")).toBeInTheDocument();
    expect(within(empty).getAllByText("—")).toHaveLength(3);
    expect(empty.querySelector('svg[width="90"]')).toBeNull();

    // recent runs table (AC-97)
    const rows = screen.getAllByTestId("eval-recent-run");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("Security Reviewer")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("v3")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("80%")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("4/5")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("n/a")).toBeInTheDocument(); // AC-88
    expect(within(rows[1]!).getByText("3/4 · 1 errored")).toBeInTheDocument(); // AC-89
    ["Agent", "Ran at", "Version", "Recall", "Precision", "Citation", "Pass"].forEach((h) =>
      expect(screen.getByRole("columnheader", { name: h })).toBeInTheDocument(),
    );
  });

  it("shows the empty text when the workspace has no eval runs (AC-104)", async () => {
    renderView({ agents: [agent()], recent_runs: [] });
    expect(await screen.findByText("No eval runs yet — open an agent's Evals tab to add cases")).toBeInTheDocument();
    expect(screen.queryByTestId("eval-recent-run")).not.toBeInTheDocument();
  });
});

describe("EvalDashboardView — run states (AC-98…AC-100)", () => {
  it("shows running k/N, queued · N ahead and failed with the error as tooltip", async () => {
    const running: EvalSuiteRun = makeRun({ id: "rr", agent_name: "A-run", status: "running", cases_done: 2, cases_total: 5 });
    const queued: EvalSuiteRun = makeRun({ id: "rq", agent_name: "A-queue", status: "queued", queue_ahead: 1, started_at: null });
    const failed: EvalSuiteRun = makeRun({ id: "rf", agent_name: "A-fail", status: "failed", error: "server_restart" });
    renderView(
      { agents: [], recent_runs: [running, queued, failed] },
      (url) => {
        const m = /^\/eval-runs\/(rr|rq)$/.exec(url);
        if (!m) return undefined;
        return { body: { ...(m[1] === "rr" ? running : queued), case_results: [] } };
      },
    );
    expect(await screen.findByText("running 2/5")).toBeInTheDocument();
    expect(screen.getByText("queued · 1 ahead")).toBeInTheDocument();
    const failedLabel = screen.getByText("failed");
    expect(failedLabel).toHaveAttribute("title", "server_restart");
    // no metric bars on those rows
    for (const r of screen.getAllByTestId("eval-recent-run")) expect(within(r).queryByText(/%/)).not.toBeInTheDocument();
  });
});

describe("EvalDashboardView — Run all agents (AC-101, AC-103)", () => {
  it("posts run-all and refreshes the dashboard", async () => {
    const spy = renderView({ agents: [agent()], recent_runs: [] }, (url, init) =>
      url === "/eval-runs/run-all" && init?.method === "POST"
        ? { status: 202, body: { started: [{ id: "n", status: "queued", cases_total: 5, agent_id: "a1" }], skipped: [] } }
        : undefined,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Run all agents" }));
    await waitFor(() => expect(calledRequests(spy)).toContain("POST /eval-runs/run-all"));
    await waitFor(() => expect(calledRequests(spy).filter((r) => r === "GET /eval-dashboard").length).toBe(2));
    expect(notifyError).not.toHaveBeenCalled();
  });

  it("toasts the reasons of every skipped agent on 422 no_eligible_agents", async () => {
    renderView(
      { agents: [agent({ agent_id: "a1", agent_name: "Security Reviewer" }), agent({ agent_id: "a2", agent_name: "Perf Reviewer" })], recent_runs: [] },
      (url, init) =>
        url === "/eval-runs/run-all" && init?.method === "POST"
          ? {
              status: 422,
              body: {
                error: {
                  code: "no_eligible_agents",
                  message: "No eligible agents",
                  details: { skipped: [{ agent_id: "a1", reason: "no_eval_cases" }, { agent_id: "a2", reason: "provider_key_missing" }] },
                },
              },
            }
          : undefined,
    );
    await screen.findByRole("link", { name: "Open eval page of Perf Reviewer" });
    fireEvent.click(screen.getByRole("button", { name: "Run all agents" }));
    await waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
    const msg = notifyError.mock.calls[0]![0] as string;
    expect(msg).toContain("Security Reviewer — no eval cases");
    expect(msg).toContain("Perf Reviewer — no API key for the provider");
  });
});
