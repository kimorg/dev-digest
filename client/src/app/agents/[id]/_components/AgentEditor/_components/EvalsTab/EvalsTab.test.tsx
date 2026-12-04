import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent, EvalCaseListItem, EvalSuiteRun } from "@devdigest/shared";
import evalMessages from "../../../../../../../../messages/en/eval.json";
import common from "../../../../../../../../messages/en/common.json";
import agentsMessages from "../../../../../../../../messages/en/agents.json";
import { installFetch, calledRequests } from "@/test/fetch-router";
import { makeCase, makeResult, makeRun } from "@/test/eval-fixtures";
import { EvalsTab } from "./EvalsTab";

const AGENT: Agent = {
  id: "a1",
  name: "Security Reviewer",
  description: "",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "x",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 3,
};

interface Setup {
  cases?: EvalCaseListItem[];
  runs?: EvalSuiteRun[];
  latest?: EvalSuiteRun | null;
  previous?: EvalSuiteRun | null;
  active?: EvalSuiteRun;
}

function setup({ cases = [], runs = [], latest = null, previous = null, active }: Setup = {}) {
  return installFetch((url, init) => {
    const method = init?.method ?? "GET";
    if (url.startsWith("/agents/a1/eval-runs") && method === "GET") {
      return {
        body: { agent_id: "a1", active_cases: cases.length, runs, trend: [], latest_completed: latest, previous_completed: previous },
      };
    }
    if (url === "/agents/a1/eval-cases" && method === "GET") return { body: cases };
    if (active && url === `/eval-runs/${active.id}`) return { body: { ...active, case_results: [] } };
    if (url === "/agents/a1/eval-runs" && method === "POST") return { status: 202, body: { id: "new", status: "running", cases_total: cases.length } };
    if (url === "/eval-cases/c1/runs" && method === "POST") return { status: 202, body: { result_id: "r" } };
    if (url.startsWith("/eval-cases/") && method === "DELETE") return { status: 204 };
    return undefined;
  });
}

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: evalMessages, common, agents: agentsMessages }}>
        <EvalsTab agent={AGENT} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CASES: EvalCaseListItem[] = [
  makeCase({
    id: "c1",
    name: "stripe-key-leak",
    latest_result: makeResult({ status: "passed", source: "suite", agent_version: 3, expected_count: 1, kept: [{ id: "k", severity: "CRITICAL", category: "security", title: "t", file: "a", start_line: 1, end_line: 1, rationale: "", confidence: 1 }] }),
  }),
  makeCase({
    id: "c2",
    name: "no-false-alarm",
    case_kind: "must_not_flag",
    source: "finding",
    source_finding_id: "f9",
    input_meta: { title: "t", body: "", pr_number: 42 },
    expected_output: [{ file: "src/a.ts", start_line: 1, end_line: 2 }],
    latest_result: makeResult({ id: "r2", case_id: "c2", status: "failed", source: "single", agent_version: null, expected_count: 1, kept: [] }),
  }),
  makeCase({ id: "c3", name: "<b>x</b>", case_kind: "must_not_flag", expected_output: [], latest_result: null }),
];

describe("EvalsTab — metrics (AC-16, AC-17, AC-18)", () => {
  it("shows '—' and 'No eval runs yet' while there is no completed run", async () => {
    setup({ cases: CASES });
    renderTab();
    expect(await screen.findByText("No eval runs yet")).toBeInTheDocument();
    for (const label of ["Recall", "Precision", "Citation accuracy", "Traces passed"]) {
      expect(within(screen.getByTestId(`eval-tile-${label.toLowerCase().replace(/\s+/g, "-")}`)).getByText("—")).toBeInTheDocument();
    }
    expect(screen.getByRole("link", { name: "View full dashboard →" })).toHaveAttribute("href", "/eval/a1");
  });

  it("shows the latest completed run with deltas against the previous one", async () => {
    setup({
      cases: CASES,
      latest: makeRun({ recall: 0.84, precision: 0.9, citation_accuracy: 0.95, cases_passed: 4, cases_total: 5 }),
      previous: makeRun({ id: "p", recall: 0.8, precision: 0.92, citation_accuracy: 0.95 }),
    });
    renderTab();
    const recall = await screen.findByTestId("eval-tile-recall");
    await waitFor(() => expect(within(recall).getByText("84%")).toBeInTheDocument());
    expect(within(recall).getByText("↑ +4 pts")).toBeInTheDocument();
    expect(within(screen.getByTestId("eval-tile-precision")).getByText("↓ −2 pts")).toBeInTheDocument();
    expect(within(screen.getByTestId("eval-tile-traces-passed")).getByText("4/5")).toBeInTheDocument();
    expect(screen.queryByText("No eval runs yet")).not.toBeInTheDocument();
  });
});

describe("EvalsTab — case rows (AC-19…AC-21, AC-32, EC-4)", () => {
  it("renders counter, row texts, chips, tags and shows names as literal text", async () => {
    setup({ cases: CASES });
    renderTab();
    expect(await screen.findByText("1 / 3 passing")).toBeInTheDocument();

    const rows = screen.getAllByTestId("eval-case-row");
    expect(rows).toHaveLength(3);
    const [r1, r2, r3] = rows;
    expect(within(r1!).getByText("stripe-key-leak")).toBeInTheDocument();
    expect(within(r1!).getByText("expected 1 finding, got 1")).toBeInTheDocument();
    expect(within(r1!).getByText("run v3")).toBeInTheDocument();
    expect(within(r1!).getByText("CRITICAL · security")).toBeInTheDocument();
    expect(within(r1!).getByText("manual")).toBeInTheDocument();

    expect(within(r2!).getByText("single run")).toBeInTheDocument();
    expect(within(r2!).getByText("must not flag")).toBeInTheDocument();
    expect(within(r2!).getByText("from PR #42")).toBeInTheDocument();
    expect(within(r2!).getByRole("img", { name: "Latest result: failed" })).toBeInTheDocument();

    // untrusted name: literal text, not markup
    expect(within(r3!).getByText("<b>x</b>")).toBeInTheDocument();
    expect(r3!.querySelector("b")).toBeNull();
    expect(within(r3!).getByText("never run")).toBeInTheDocument();
    expect(within(r3!).getByText("empty []")).toBeInTheDocument();

    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);
    expect(names.indexOf("Run all evals")).toBeLessThan(names.indexOf("New eval case"));
  });

  it("keeps a case whose source finding was deleted but drops its 'from PR #N' tag (EC-4)", async () => {
    setup({
      cases: [
        makeCase({
          id: "orphan",
          name: "orphaned-case",
          source: "finding",
          source_finding_id: null,
          input_meta: { title: "t", body: "", pr_number: 42 },
        }),
      ],
    });
    renderTab();
    const row = await screen.findByTestId("eval-case-row");
    expect(within(row).getByText("orphaned-case")).toBeInTheDocument();
    expect(within(row).queryByText("from PR #42")).not.toBeInTheDocument();
    expect(within(row).queryByText("from finding")).not.toBeInTheDocument();
    expect(within(row).queryByText("manual")).not.toBeInTheDocument();
  });

  it("shows the empty text and disables 'Run all evals' with no active cases (AC-22)", async () => {
    setup({ cases: [] });
    renderTab();
    expect(await screen.findByText("No eval cases yet — turn a finding into one or create a case")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeDisabled();
  });

  it("shows a spinner on a running case row (AC-30)", async () => {
    setup({ cases: [makeCase({ latest_result: makeResult({ status: "running" }) })] });
    renderTab();
    expect(await screen.findByRole("img", { name: "Running stripe-key-leak" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Run case stripe-key-leak" })).not.toBeInTheDocument();
  });
});

describe("EvalsTab — run all (AC-23, AC-24, AC-33)", () => {
  it("starts an eval run on click", async () => {
    const spy = setup({ cases: CASES });
    renderTab();
    const btn = await screen.findByRole("button", { name: "Run all evals" });
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    await waitFor(() => expect(calledRequests(spy)).toContain("POST /agents/a1/eval-runs"));
  });

  it("shows 'Running 2/5' disabled while a run is running", async () => {
    const active = makeRun({ id: "act", status: "running", cases_done: 2, cases_total: 5 });
    setup({ cases: CASES, runs: [active], active });
    renderTab();
    const btn = await screen.findByRole("button", { name: "Running 2/5" });
    expect(btn).toBeDisabled();
  });

  it("shows 'Queued · 1 ahead' disabled while a run is queued", async () => {
    const active = makeRun({ id: "act", status: "queued", queue_ahead: 1, started_at: null });
    setup({ cases: CASES, runs: [active], active });
    renderTab();
    const btn = await screen.findByRole("button", { name: "Queued · 1 ahead" });
    expect(btn).toBeDisabled();
  });
});

describe("EvalsTab — row actions (AC-25, AC-30)", () => {
  it("runs a single case from its row", async () => {
    const spy = setup({ cases: CASES });
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Run case stripe-key-leak" }));
    await waitFor(() => expect(calledRequests(spy)).toContain("POST /eval-cases/c1/runs"));
  });

  it("deletes a case only after the confirmation", async () => {
    const spy = setup({ cases: CASES });
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Delete case stripe-key-leak" }));
    expect(await screen.findByText("Delete eval case stripe-key-leak? Past runs keep its results.")).toBeInTheDocument();
    expect(calledRequests(spy).some((r) => r.startsWith("DELETE"))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(calledRequests(spy)).toContain("DELETE /eval-cases/c1"));
  });

  it("does not delete when the confirmation is cancelled", async () => {
    const spy = setup({ cases: CASES });
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Delete case stripe-key-leak" }));
    await screen.findByText(/Past runs keep its results/);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText(/Past runs keep its results/)).not.toBeInTheDocument());
    expect(calledRequests(spy).some((r) => r.startsWith("DELETE"))).toBe(false);
  });
});
