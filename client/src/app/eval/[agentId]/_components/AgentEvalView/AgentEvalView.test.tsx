import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalSuiteRun } from "@devdigest/shared";
import evalMessages from "../../../../../../messages/en/eval.json";
import common from "../../../../../../messages/en/common.json";
import { installFetch, calledRequests } from "@/test/fetch-router";
import { makeRun } from "@/test/eval-fixtures";

const nav = { push: vi.fn(), replace: vi.fn(), range: null as string | null };
vi.mock("next/navigation", () => ({
  useParams: () => ({ agentId: "a1" }),
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.range ? `range=${nav.range}` : ""),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ crumb, children }: { crumb: { label: string }[]; children: React.ReactNode }) => (
    <div>
      <nav aria-label="breadcrumb">{crumb.map((c) => c.label).join(" › ")}</nav>
      {children}
    </div>
  ),
}));
// The Compare modal has its own test; here only its mount/unmount matters.
vi.mock("../CompareRunsModal", () => ({
  CompareRunsModal: ({ baseId, headId }: { baseId: string; headId: string }) => (
    <div role="dialog" aria-label="compare-stub">{`${baseId}->${headId}`}</div>
  ),
}));

import { AgentEvalView } from "./AgentEvalView";

const AGENTS = [
  { id: "a1", name: "Security Reviewer", model: "gpt-4.1", provider: "openai" },
  { id: "a2", name: "Perf Reviewer", model: "gpt-4.1", provider: "openai" },
];

interface View {
  runs: EvalSuiteRun[];
  latest?: EvalSuiteRun | null;
  previous?: EvalSuiteRun | null;
  activeCases?: number;
}

function setup(view: View, extra?: Parameters<typeof installFetch>[0]) {
  const state = { ...view };
  const spy = installFetch((url, init) => {
    if (url === "/agents/a1") return { body: AGENTS[0] };
    if (url === "/agents") return { body: AGENTS };
    if (url.startsWith("/agents/a1/eval-runs") && (init?.method ?? "GET") === "GET") {
      return {
        body: {
          agent_id: "a1",
          active_cases: state.activeCases ?? 5,
          runs: state.runs,
          trend: state.runs
            .filter((r) => r.status === "completed")
            .map((r) => ({ ran_at: r.created_at, recall: r.recall, precision: r.precision, strict_precision: r.strict_precision, unexpected_findings: 0, citation_accuracy: r.citation_accuracy, pass_rate: 0.8, cost_usd: null })),
          latest_completed: state.latest ?? null,
          previous_completed: state.previous ?? null,
        },
      };
    }
    return extra?.(url, init);
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: evalMessages, common }}>
        <AgentEvalView />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { spy, state, qc };
}

beforeEach(() => {
  nav.range = null;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.push.mockClear();
  nav.replace.mockClear();
});

const PREV = makeRun({ id: "r6", agent_version: 6, config_hash: "h6", recall: 0.8, precision: 0.9, citation_accuracy: 0.9, created_at: "2026-11-01T10:00:00.000Z", started_at: "2026-11-01T10:00:00.000Z" });
const LATEST = makeRun({ id: "r7", agent_version: 7, config_hash: "h7", recall: 0.84, precision: 0.9, citation_accuracy: 0.95, strict_precision: 0.7, unexpected_findings: 2, created_at: "2026-11-02T10:00:00.000Z", started_at: "2026-11-02T10:00:00.000Z" });

describe("AgentEvalView — page (AC-105, AC-107, AC-108, AC-112)", () => {
  it("shows header, tiles with sign-and-arrow deltas, strict line; default range sends days=30", async () => {
    const { spy } = setup({ runs: [LATEST, PREV], latest: LATEST, previous: PREV });
    expect(await screen.findByRole("heading", { name: "Security Reviewer" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "breadcrumb" })).toHaveTextContent("Skills Lab › Eval Dashboard › Security Reviewer");
    expect(screen.getByRole("link", { name: "All agents" })).toHaveAttribute("href", "/eval");
    expect(await screen.findByText("Regression harness · 2 runs on the 5-trace gold set")).toBeInTheDocument();
    expect(screen.getByText("gpt-4.1", { selector: "span" })).toBeInTheDocument();
    expect(calledRequests(spy)).toContain("GET /agents/a1/eval-runs?days=30");

    const recall = await screen.findByTestId("eval-tile-recall");
    expect(within(recall).getByText("84%")).toBeInTheDocument();
    expect(within(recall).getByText("↑ +4 pts")).toBeInTheDocument(); // glyph + sign, not colour alone (NFR-6)
    expect(within(screen.getByTestId("eval-tile-precision")).getByText("strict 70% · 2 unexpected")).toBeInTheDocument();
    expect(within(screen.getByTestId("eval-tile-citation-accuracy")).getByText("↑ +5 pts")).toBeInTheDocument();
    // two completed runs → a trend, not the hint
    expect(screen.queryByText("Run at least twice to see a trend")).not.toBeInTheDocument();
  });

  it("shows the trend hint with fewer than 2 completed runs", async () => {
    setup({ runs: [LATEST], latest: LATEST });
    expect(await screen.findByText("Run at least twice to see a trend")).toBeInTheDocument();
  });

  it("keeps the picked range in the URL and asks the API for that window; 'All' omits days", async () => {
    nav.range = "7";
    const { spy } = setup({ runs: [] });
    await screen.findByText("No runs in this range"); // EC-19
    expect(calledRequests(spy)).toContain("GET /agents/a1/eval-runs?days=7");

    fireEvent.click(screen.getByRole("button", { name: "Range" }));
    fireEvent.click(screen.getByText("90 days"));
    expect(nav.replace).toHaveBeenCalledWith("/eval/a1?range=90");

    fireEvent.click(screen.getByRole("button", { name: "Agent" }));
    fireEvent.click(await screen.findByText("Perf Reviewer", { selector: "div,button,span" }));
    expect(nav.push).toHaveBeenCalledWith("/eval/a2?range=7"); // AC-106
  });

  it("range 'all' requests the history without a days filter", async () => {
    nav.range = "all";
    const { spy } = setup({ runs: [] });
    await screen.findByText("No runs in this range");
    expect(calledRequests(spy)).toContain("GET /agents/a1/eval-runs");
  });
});

describe("AgentEvalView — regression callout (AC-110, AC-111)", () => {
  const dropped = makeRun({ id: "r8", agent_version: 7, config_hash: "h7", recall: 0.85, precision: 0.88, citation_accuracy: 0.95, false_positives: 2 });
  const before = makeRun({ id: "r7", agent_version: 6, config_hash: "h6", recall: 0.8, precision: 0.9, citation_accuracy: 0.9, false_positives: 1 });

  it("builds the sentence from the data", async () => {
    setup({ runs: [dropped, before], latest: dropped, previous: before });
    const callout = await screen.findByTestId("eval-regression-callout");
    expect(callout).toHaveTextContent("Precision dipped 2 pts on v7 — 1 new false positive. Recall and citation both up.");
    expect(callout).not.toHaveTextContent("Same config");
  });

  it("appends 'Same config — likely model noise' when the snapshots are identical", async () => {
    setup({ runs: [dropped, before], latest: dropped, previous: { ...before, config_hash: "h7" } });
    expect(await screen.findByTestId("eval-regression-callout")).toHaveTextContent(
      "Precision dipped 2 pts on v7 — 1 new false positive. Recall and citation both up. Same config — likely model noise",
    );
  });

  it("shows no callout when nothing dropped by a point", async () => {
    setup({ runs: [LATEST, PREV], latest: LATEST, previous: PREV });
    await screen.findByTestId("eval-tile-recall");
    expect(screen.queryByTestId("eval-regression-callout")).not.toBeInTheDocument();
  });
});

describe("AgentEvalView — Compare selection (AC-113…AC-115, AC-127)", () => {
  const runs = [
    makeRun({ id: "run-fail", agent_version: 9, status: "failed", error: "stale_run" }),
    makeRun({ id: "run-running", agent_version: 8, status: "running", cases_done: 1 }),
    LATEST,
    PREV,
    makeRun({ id: "r5", agent_version: 5 }),
  ];
  const extra = (url: string) =>
    url === "/eval-runs/run-running" ? { body: { ...runs[1], case_results: [] } } : undefined;

  it("enables Compare only with exactly 2 completed runs and locks the rest", async () => {
    setup({ runs, latest: LATEST, previous: PREV }, extra);
    const compare = await screen.findByRole("button", { name: "Compare" });
    expect(compare).toBeDisabled();
    expect(screen.getByText("0 selected")).toBeInTheDocument();

    // non-completed runs can never be selected
    expect(screen.getByRole("checkbox", { name: "Select run v9" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Select run v8" })).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: "Select run v7" }));
    expect(compare).toBeDisabled();
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select run v5" })).toBeEnabled();

    fireEvent.click(screen.getByRole("checkbox", { name: "Select run v6" }));
    expect(compare).toBeEnabled();
    expect(screen.getByRole("checkbox", { name: "Select run v5" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Select run v7" })).toBeEnabled(); // selected ones can be unticked

    fireEvent.click(compare);
    // older → newer
    expect(screen.getByRole("dialog", { name: "compare-stub" })).toHaveTextContent("r6->r7");

    fireEvent.click(screen.getByRole("checkbox", { name: "Select run v7" }));
    expect(screen.getByRole("button", { name: "Compare" })).toBeDisabled();
  });

  it("drops selected runs that leave the listed window, so the rest stay selectable", async () => {
    const { state, qc } = setup({ runs: [LATEST, PREV, makeRun({ id: "r5", agent_version: 5 })], latest: LATEST, previous: PREV });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select run v7" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select run v6" }));
    expect(screen.getByText("2 selected")).toBeInTheDocument();

    // e.g. a narrower range: only v5 is still listed
    state.runs = [makeRun({ id: "r5", agent_version: 5 })];
    await qc.invalidateQueries();

    expect(await screen.findByText("0 selected")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select run v5" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Compare" })).toBeDisabled();
  });

  it("shows the table columns", async () => {
    setup({ runs, latest: LATEST, previous: PREV }, extra);
    await screen.findByRole("button", { name: "Compare" });
    ["Ran at", "Version", "Recall", "Precision", "Citation", "Pass", "Cost"].forEach((h) =>
      expect(screen.getByRole("columnheader", { name: h })).toBeInTheDocument(),
    );
    expect(screen.getByText("failed")).toHaveAttribute("title", "stale_run");
  });
});

describe("AgentEvalView — Run eval (AC-24, AC-116)", () => {
  it("starts a run and shows it as running in RECENT RUNS with a disabled 'Running k/N' button", async () => {
    const running = makeRun({ id: "new", agent_version: 8, status: "running", cases_done: 0, cases_total: 5 });
    const { spy, state } = setup({ runs: [LATEST], latest: LATEST }, (url, init) => {
      if (url === "/agents/a1/eval-runs" && init?.method === "POST") {
        state.runs = [running, LATEST];
        return { status: 202, body: { id: "new", status: "running", cases_total: 5 } };
      }
      if (url === "/eval-runs/new") return { body: { ...running, case_results: [] } };
      return undefined;
    });
    const btn = await screen.findByRole("button", { name: "Run eval" });
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    await waitFor(() => expect(calledRequests(spy)).toContain("POST /agents/a1/eval-runs"));
    expect(await screen.findByText("running 0/5")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Running 0/5" })).toBeDisabled();
  });
});
