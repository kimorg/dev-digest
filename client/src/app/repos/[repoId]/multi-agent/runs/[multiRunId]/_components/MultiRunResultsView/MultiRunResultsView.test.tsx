/* MultiRunResultsView — results page, shell and Columns view (SPEC-008 AC-66…AC-90,
   AC-118, AC-126, AC-130). */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import type { MultiAgentRun } from "@devdigest/shared";
import { installFetch, calledRequests, type FakeResponse } from "@/test/fetch-router";
import { nav } from "@/test/navigation";
import { agent, column, finding, multiRun, renderWithProviders } from "@/test/multi-agent";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).navigationMock());
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => false }));

import { MultiRunResultsView } from "./MultiRunResultsView";

const PAGE = "/repos/r1/multi-agent/runs/m1";

class FakeEventSource {
  static all: FakeEventSource[] = [];
  onmessage: unknown = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeEventSource.all.push(this);
  }
  addEventListener() {}
  close() {}
}

beforeEach(() => {
  window.localStorage.clear();
  FakeEventSource.all = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Serves the page; `run` may be a function so each poll can answer differently. */
function serve(run: MultiAgentRun | (() => FakeResponse), extra: Record<string, FakeResponse> = {}) {
  return installFetch((url, init) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    if (extra[key]) return extra[key];
    if (key === "GET /multi-agent-runs/m1") return typeof run === "function" ? run() : { body: run };
    if (key === "GET /agents") return { body: [] };
    if (key.startsWith("GET /pulls/pr1/multi-agent-runs")) return { body: [] };
    return undefined;
  });
}

function open(query = "") {
  nav.reset(PAGE + query, { repoId: "r1", multiRunId: "m1" });
  return renderWithProviders(<MultiRunResultsView />);
}

const columns = () => screen.getAllByTestId("multi-run-column");
const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

const FOUR = [
  column("run1", "Security", { score: 38, findings: [finding("f1", { title: "Stripe key", severity: "CRITICAL" })] }),
  column("run2", "Performance", { findings: [finding("f2"), finding("f3", { start_line: 9, end_line: 9 })] }),
  column("run3", "Mentor"),
  column("run4", "Customer"),
];

describe("MultiRunResultsView — header rows (AC-66…AC-71)", () => {
  it("loads the run named in the URL and shows row 1, row 2 and the columns", async () => {
    const spy = serve(multiRun(FOUR));
    open();

    const title = await screen.findByRole("heading", { name: "Multi-Agent Review" });
    expect(calledRequests(spy)).toContain("GET /multi-agent-runs/m1");
    expect(screen.getByRole("button", { name: "Configure run" })).toBeInTheDocument();
    expect(screen.getByText("4 selected agents · parallel")).toBeInTheDocument();
    const recent = screen.getByRole("combobox", { name: "Recent runs" });
    const columnsSwitch = screen.getByRole("button", { name: "Columns" });
    expect(follows(title, recent)).toBe(true);
    expect(follows(recent, columnsSwitch)).toBe(true);

    expect(screen.getByText("#482")).toBeInTheDocument();
    expect(screen.getByText("Add rate limiting")).toBeInTheDocument();
    expect(
      screen.getByText(/4 agents · parallel fan-out · 8\.2s total · \$0\.200? · intent reused$/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/cost incomplete/)).not.toBeInTheDocument();
  });

  it("shows unknown values as '—' (never $0), the intent cost, and 'cost incomplete'", async () => {
    serve(
      multiRun([column("run1", "Security", { status: "running", duration_ms: null, cost_usd: null })], {
        elapsed_ms: null,
        total_cost_usd: null,
        cost_incomplete: true,
        intent_cost_usd: 0.002,
      }),
    );
    open();

    expect(
      await screen.findByText(/1 agents · parallel fan-out · — total · — · cost incomplete · intent \$0\.002/),
    ).toBeInTheDocument();
    expect(within(columns()[0]!).getByText("— · —")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\$0(?![.\d])/);
  });
});

describe("MultiRunResultsView — Columns view (AC-80…AC-87, AC-130)", () => {
  it("shows one column per agent with header, findings and footer", async () => {
    serve(multiRun(FOUR));
    open();
    await screen.findByText("Stripe key");

    expect(columns()).toHaveLength(4);
    const first = within(columns()[0]!);
    expect(first.getByText("Security")).toBeInTheDocument();
    expect(first.getByText(/^8\.2s · \$0\.060?$/)).toBeInTheDocument();
    expect(first.getByText("38")).toBeInTheDocument();
    expect(first.getByText("src/a.ts:3-7")).toBeInTheDocument();
    expect(first.getByRole("button", { name: "View trace" })).toBeInTheDocument();
    expect(first.getByText("1 finding")).toBeInTheDocument();
    expect(within(columns()[1]!).getByText("2 findings")).toBeInTheDocument();
    expect(within(columns()[1]!).getByText("src/a.ts:9")).toBeInTheDocument();
    // AC-80: up to 4 columns share the width.
    expect(columns()[0]!.parentElement!.style.overflowX).not.toBe("auto");
  });

  it("scrolls sideways with more than 4 columns", async () => {
    serve(multiRun([...FOUR, column("run5", "Fifth")]));
    open();
    await screen.findByText("Fifth");
    expect(columns()[0]!.parentElement!.style.overflowX).toBe("auto");
  });

  it("shows each status, and a failed column leaves its neighbour unchanged", async () => {
    serve(
      multiRun([
        column("run1", "Runner", { status: "running", score: 71 }),
        column("run2", "Broken", { status: "failed", error: "provider exploded", cost_usd: null }),
        column("run3", "Reaped", { status: "failed", error: null }),
        column("run4", "Stopped", { status: "cancelled" }),
        column("run5", null, { findings: [finding("f1")] }),
      ]),
    );
    open();
    await screen.findByText("provider exploded");
    const [running, broken, reaped, stopped, deleted] = columns().map((c) => within(c));

    expect(running!.getByText("running")).toBeInTheDocument();
    expect(running!.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(running!.queryByText("71")).not.toBeInTheDocument(); // "running" in place of the score
    expect(broken!.getByText("failed")).toBeInTheDocument();
    expect(broken!.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(reaped!.getByText("Interrupted")).toBeInTheDocument();
    expect(stopped!.getByText("cancelled")).toBeInTheDocument();
    expect(deleted!.getByText("Deleted agent")).toBeInTheDocument();
    expect(deleted!.getByText("Finding f1")).toBeInTheDocument();
  });

  it("shows HTML-looking model text and PR title as text", async () => {
    const evil = '<img src=x onerror="alert(1)">';
    serve(
      multiRun([column("run1", "Security", { findings: [finding("f1", { title: "<script>alert(1)</script>" })] })], {
        pr_title: evil,
      }),
    );
    const { container } = open();

    expect(await screen.findByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(screen.getByText(evil)).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("MultiRunResultsView — trace drawer, cancel, view switch (AC-72, AC-88…AC-91)", () => {
  it("'View trace' on a done column sets ?trace and opens the drawer on the Trace tab", async () => {
    const spy = serve(multiRun([column("run1", "Security")]), {
      "GET /runs/run1/trace": { status: 404, body: { error: { code: "not_found", message: "no trace" } } },
    });
    open();
    fireEvent.click(await screen.findByRole("button", { name: "View trace" }));

    expect(nav.search().get("trace")).toBe("run1");
    const drawer = screen.getByRole("dialog");
    // AC-91: done, but the trace is not stored yet.
    expect(await within(drawer).findByText("No trace available yet.")).toBeInTheDocument();
    expect(within(drawer).queryByPlaceholderText("Filter log…")).not.toBeInTheDocument();
    expect(calledRequests(spy)).toContain("GET /runs/run1/trace");
  });

  it("on a running column the drawer opens on the Live log tab", async () => {
    serve(multiRun([column("run1", "Security", { status: "running" })]));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "View trace" }));

    expect(within(screen.getByRole("dialog")).getByPlaceholderText("Filter log…")).toBeInTheDocument();
    expect(FakeEventSource.all.map((e) => e.url.replace(/^.*\/runs\//, ""))).toContain("run1/events");
  });

  it("?trace= naming a run outside this multi-run opens nothing", async () => {
    const spy = serve(multiRun([column("run1", "Security")]));
    open("?trace=other-run");
    await screen.findByRole("button", { name: "View trace" });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(calledRequests(spy).some((r) => r.includes("other-run"))).toBe(false);
  });

  it("Cancel posts to that column's run only", async () => {
    const spy = serve(
      multiRun([
        column("run1", "Security", { status: "running" }),
        column("run2", "Performance", { status: "running" }),
      ]),
      { "POST /runs/run2/cancel": { body: { ok: true } } },
    );
    open();
    await screen.findByText("Performance");
    fireEvent.click(within(columns()[1]!).getByRole("button", { name: "Cancel" }));

    await waitFor(() =>
      expect(calledRequests(spy).filter((r) => r.startsWith("POST"))).toEqual(["POST /runs/run2/cancel"]),
    );
  });

  it("switching to Tabs and back updates ?view= and sends no run request", async () => {
    const spy = serve(multiRun([column("run1", "Security")]));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Tabs" }));
    expect(nav.search().get("view")).toBe("tabs");
    expect(screen.getByRole("tab", { name: /Security/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Columns" }));
    expect(nav.search().get("view")).toBe("columns");
    expect(columns()).toHaveLength(1);
    expect(calledRequests(spy).filter((r) => r.startsWith("POST"))).toEqual([]);
  });
});

describe("MultiRunResultsView — live status (AC-73…AC-76, AC-126)", () => {
  const running = multiRun([column("run1", "Security", { status: "running" })], { elapsed_ms: null });
  const done = multiRun([column("run1", "Security", { findings: [finding("f1", { title: "Fresh finding" })] })]);
  const polls = (spy: ReturnType<typeof installFetch>) =>
    calledRequests(spy).filter((r) => r === "GET /multi-agent-runs/m1").length;
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it("polls every 3 s while a column is running and stops once all are terminal", async () => {
    vi.useFakeTimers();
    let body = running;
    const spy = serve(() => ({ body }));
    open();
    await advance(0);
    expect(polls(spy)).toBe(1);
    expect(screen.getByText("running")).toBeInTheDocument();

    await advance(2900);
    expect(polls(spy)).toBe(1);
    body = done;
    await advance(200);
    expect(polls(spy)).toBe(2);
    // AC-75: the change is on screen within 4 s.
    expect(screen.getByText("Fresh finding")).toBeInTheDocument();
    expect(screen.queryByText("running")).not.toBeInTheDocument();

    await advance(10_000);
    expect(polls(spy)).toBe(2);
  });

  it("a failed poll keeps the data and shows the paused banner under row 2 until a poll succeeds", async () => {
    vi.useFakeTimers();
    let response: FakeResponse = { body: running };
    const spy = serve(() => response);
    open();
    await advance(0);
    expect(screen.queryByText("Live updates paused — retrying")).not.toBeInTheDocument();

    response = { status: 500, body: { error: { code: "boom", message: "db down" } } };
    await advance(3100);
    const banner = screen.getByText("Live updates paused — retrying");
    expect(columns()).toHaveLength(1);
    expect(follows(screen.getByText("Add rate limiting"), banner)).toBe(true);
    expect(follows(banner, columns()[0]!)).toBe(true);

    const before = polls(spy);
    response = { body: running };
    await advance(3100);
    expect(polls(spy)).toBeGreaterThan(before);
    expect(screen.queryByText("Live updates paused — retrying")).not.toBeInTheDocument();
  });

  it("losing the live-log stream does not stop the column from updating", async () => {
    vi.useFakeTimers();
    let body = running;
    serve(() => ({ body }));
    open("?trace=run1");
    await advance(0);
    expect(FakeEventSource.all).toHaveLength(1);
    act(() => FakeEventSource.all[0]!.onerror!());

    body = done;
    await advance(3100);
    expect(screen.getByText("Fresh finding", { selector: "span" })).toBeInTheDocument();
    expect(within(columns()[0]!).queryByText("running")).not.toBeInTheDocument();
  });
});

describe("MultiRunResultsView — not found, Configure run, Recent runs (AC-77…AC-79)", () => {
  it("an unknown run shows the not-found message with a link to Configure run", async () => {
    serve(() => ({ status: 404, body: { error: { code: "not_found", message: "nope" } } }));
    open();

    expect(await screen.findByText("Multi-agent run not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Configure run" })).toHaveAttribute("href", "/repos/r1/multi-agent");
  });

  it("'Configure run' saves this run's agents, without deleted and disabled ones, and opens ?pr=", async () => {
    const spy = serve(
      multiRun([
        column("run1", "Keep"),
        column("run2", "Off"),
        column("run3", "Gone", { agent_id: null }),
        column("run4", "Also keep"),
      ]),
      {
        "GET /agents": {
          body: [
            agent("agent-run1", "Keep"),
            agent("agent-run2", "Off", { enabled: false }),
            agent("agent-run4", "Also keep"),
          ],
        },
      },
    );
    open();
    await screen.findByText("Also keep");
    await waitFor(() => expect(calledRequests(spy)).toContain("GET /agents"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    fireEvent.click(screen.getByRole("button", { name: "Configure run" }));

    expect(JSON.parse(window.localStorage.getItem("dd-multi-agent-selection")!)).toEqual([
      "agent-run1",
      "agent-run4",
    ]);
    expect(nav.push).toHaveBeenCalledWith("/repos/r1/multi-agent?pr=482");
  });

  it("'Recent runs' lists up to 10 runs of the PR with date, agent count and status, and opens one", async () => {
    const ranAt = "2026-12-20T10:00:00Z";
    const spy = serve(multiRun([column("run1", "Security")]), {
      "GET /pulls/pr1/multi-agent-runs?limit=10": {
        body: [
          { id: "m1", ran_at: "2026-12-22T11:00:00Z", status: "done", agent_count: 1 },
          { id: "m0", ran_at: ranAt, status: "partial", agent_count: 3 },
        ],
      },
    });
    open();
    const option = await screen.findByRole("option", {
      name: `${new Date(ranAt).toLocaleString()} · 3 agents · partial`,
    });
    expect(calledRequests(spy)).toContain("GET /pulls/pr1/multi-agent-runs?limit=10");

    fireEvent.change(screen.getByRole("combobox", { name: "Recent runs" }), {
      target: { value: (option as HTMLOptionElement).value },
    });
    expect(nav.push).toHaveBeenCalledWith("/repos/r1/multi-agent/runs/m0");
  });
});

describe("MultiRunResultsView — result colour and agent icon", () => {
  it("colours each column by its score, not its position, and gives each agent its icon", async () => {
    serve(
      multiRun([
        column("run1", "Security Reviewer", { score: 100 }),
        column("run2", "General Reviewer", { score: 60 }),
        column("run3", "Performance Reviewer", { score: 20 }),
        column("run4", "Test Quality Reviewer", { status: "running", score: null }),
      ]),
    );
    open();
    await screen.findByText("Security Reviewer");

    expect(columns().map((c) => c.style.borderTopColor)).toEqual([
      "var(--ok)",
      "var(--warn)",
      "var(--crit)",
      "var(--text-muted)",
    ]);
    ["shield", "code", "zap", "flask-conical"].forEach((icon, i) =>
      expect(columns()[i]!.querySelector(`.lucide-${icon}`)).not.toBeNull(),
    );
  });
});

describe("MultiRunResultsView — findings order", () => {
  it.each(["columns", "tabs"])("lists findings from critical to suggestion in the %s view", async (view) => {
    serve(
      multiRun([
        column("run1", "Security Reviewer", {
          findings: [
            finding("f1", { title: "Suggestion A", severity: "SUGGESTION" }),
            finding("f2", { title: "Warning A", severity: "WARNING" }),
            finding("f3", { title: "Critical A", severity: "CRITICAL" }),
            finding("f4", { title: "Warning B", severity: "WARNING" }),
          ],
        }),
      ]),
    );
    open(`?view=${view}`);
    await screen.findByText("Critical A");

    const titles = screen.getAllByText(/^(Critical|Warning|Suggestion) [AB]$/).map((el) => el.textContent);
    expect(titles).toEqual(["Critical A", "Warning A", "Warning B", "Suggestion A"]);
  });
});
