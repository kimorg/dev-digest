/* ConfigureRunView — Configure run (SPEC-008 AC-53…AC-65, mockups 02 and 03). */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import type { Agent, PrMeta } from "@devdigest/shared";
import { installFetch, calledRequests, type FakeResponse } from "@/test/fetch-router";
import { nav } from "@/test/navigation";
import { agent, renderWithProviders } from "@/test/multi-agent";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).navigationMock());
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => false }));

import { ConfigureRunView } from "./ConfigureRunView";

const STORAGE_KEY = "dd-multi-agent-selection";

function pr(number: number, title: string, status: PrMeta["status"] = "open"): PrMeta {
  return {
    id: `pr${number}`,
    number,
    title,
    author: "ana",
    branch: "feat",
    base: "main",
    head_sha: "abc",
    additions: 1,
    deletions: 1,
    files_count: 1,
    status,
  };
}

const PULLS = [pr(482, "Add rate limiting"), pr(481, "Old change", "merged"), pr(480, "Dropped", "closed")];

const AGENTS: Agent[] = [
  agent("a1", "General", { has_history: true, est_duration_ms: 8200, est_cost_usd: 0.06 }),
  agent("a2", "Security", { has_history: true, est_duration_ms: 11_000, est_cost_usd: 0.04 }),
  agent("a3", "Performance"),
  agent("a4", "Disabled one", { enabled: false }),
];

beforeEach(() => {
  window.localStorage.clear();
  nav.reset("/repos/r1/multi-agent", { repoId: "r1" });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serve(agents: Agent[] = AGENTS, pulls: PrMeta[] = PULLS, review?: FakeResponse) {
  return installFetch((url, init) => {
    if (url === "/repos/r1/pulls") return { body: pulls };
    if (url === "/agents") return { body: agents };
    if (url === "/pulls/pr482/review" && init?.method === "POST") {
      return review ?? { body: { pr_id: "pr482", multi_run_id: "m1", runs: [], reviews: [] } };
    }
    return undefined;
  });
}

const open = (url = "/repos/r1/multi-agent") => {
  nav.reset(url, { repoId: "r1" });
  return renderWithProviders(<ConfigureRunView />);
};

const runButton = () => screen.getByRole("button", { name: /^Run multi-agent review/ });
const box = (name: RegExp) => screen.getByRole("checkbox", { name });
const checkedCount = () =>
  screen.getAllByRole("checkbox").filter((c) => c.getAttribute("aria-checked") === "true").length;

describe("ConfigureRunView — layout and states (AC-53…AC-55, AC-118)", () => {
  it("without a PR shows the empty state, a disabled Run button and every PR in the dropdown", async () => {
    serve();
    open();

    expect(screen.getByRole("heading", { name: "Run a Multi-Agent Review" })).toBeInTheDocument();
    expect(screen.getByText(/they run in parallel and you compare their findings side by side/)).toBeInTheDocument();
    expect(screen.getByText("Pick a pull request first")).toBeInTheDocument();
    expect(
      screen.getByText("Choose which PR to review above, then select the agents to run on it."),
    ).toBeInTheDocument();
    expect(runButton()).toBeDisabled();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

    await screen.findByRole("option", { name: "#482 · Add rate limiting" });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Select a pull request…",
      "#482 · Add rate limiting",
      "#481 · Old change (merged)",
      "#480 · Dropped (closed)",
    ]);
  });

  it("picking a PR shows one card per enabled agent with description and estimate", async () => {
    serve();
    open();
    await screen.findByRole("option", { name: "#482 · Add rate limiting" });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "482" } });

    expect(await screen.findByRole("checkbox", { name: /General/ })).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    expect(screen.queryByText("Disabled one")).not.toBeInTheDocument();
    expect(box(/General/)).toHaveAccessibleName(/General description/);
    expect(box(/General/)).toHaveAccessibleName(/8\.2s · \$0\.06/);
    expect(box(/Performance/)).toHaveAccessibleName(/— \/ no history/);
    expect(screen.queryByText("Pick a pull request first")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select all" })).toBeInTheDocument();
  });

  it("shows an HTML-looking description and PR title as text, without creating elements", async () => {
    const evil = '<img src=x onerror="alert(1)">';
    serve([agent("a1", "General", { description: evil })], [pr(482, evil)]);
    const { container } = open("/repos/r1/multi-agent?pr=482");

    expect(await screen.findByRole("option", { name: `#482 · ${evil}` })).toBeInTheDocument();
    expect(await screen.findByText(evil)).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("ConfigureRunView — selection and estimate (AC-56…AC-62, EC-4)", () => {
  it("'Select all' takes the first 8 of 9 and disables the ninth", async () => {
    window.localStorage.setItem(STORAGE_KEY, "[]");
    serve(Array.from({ length: 9 }, (_, i) => agent(`a${i + 1}`, `Agent ${i + 1}`)));
    open("/repos/r1/multi-agent?pr=482");
    await screen.findByRole("checkbox", { name: /Agent 1 / });
    expect(checkedCount()).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(checkedCount()).toBe(8);
    expect(box(/Agent 9/)).not.toBeChecked();
    expect(box(/Agent 9/)).toBeDisabled();
    expect(runButton()).toHaveAccessibleName("Run multi-agent review (8)");
  });

  it("under 2 selected the button is disabled with the hint; from 2 it counts and estimates without a request", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(["a1"]));
    const spy = serve();
    open("/repos/r1/multi-agent?pr=482");
    await screen.findByRole("checkbox", { name: /General/ });
    expect(runButton()).toBeDisabled();
    expect(screen.getByText("Select at least 2 agents")).toBeInTheDocument();

    const requests = calledRequests(spy).length;
    fireEvent.click(box(/Security/));
    expect(runButton()).toBeEnabled();
    expect(runButton()).toHaveAccessibleName("Run multi-agent review (2)");
    expect(screen.queryByText("Select at least 2 agents")).not.toBeInTheDocument();
    // AC-59: longest time (11.0s, not 19.2s), summed cost ($0.10).
    expect(screen.getByText(/^≈ 11\.0s · \$0\.100? · parallel fan-out$/)).toBeInTheDocument();

    fireEvent.click(box(/Performance/));
    expect(screen.getByText(/^≈ 11\.0s · \$0\.100? · parallel fan-out · \+1 no history$/)).toBeInTheDocument();
    // AC-61, AC-62: recomputed locally and saved for both screens.
    expect(calledRequests(spy)).toHaveLength(requests);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!)).toEqual(["a1", "a2", "a3"]);
  });
});

describe("ConfigureRunView — agents request fails", () => {
  it("shows an error with a retry instead of 'Enable agents', and recovers", async () => {
    let isDown = true;
    installFetch((url) => {
      if (url === "/repos/r1/pulls") return { body: PULLS };
      if (url === "/agents" && !isDown) return { body: AGENTS };
      return undefined; // the router answers 500
    });
    open("/repos/r1/multi-agent?pr=482");

    expect(await screen.findByText("Couldn't load agents")).toBeInTheDocument();
    expect(screen.queryByText(/Enable agents to run reviews/)).not.toBeInTheDocument();

    isDown = false;
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button"));
    expect(await screen.findByRole("checkbox", { name: /General/ })).toBeInTheDocument();
  });
});

describe("ConfigureRunView — starting (AC-63…AC-65, EC-10)", () => {
  it("?pr=482 preselects the PR; Run posts the agents and opens the results of the new multi-run", async () => {
    const spy = serve();
    open("/repos/r1/multi-agent?pr=482");
    await screen.findByRole("checkbox", { name: /General/ });
    expect(screen.getByRole("combobox")).toHaveValue("482");

    fireEvent.click(runButton());
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/repos/r1/multi-agent/runs/m1"));
    const post = spy.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(JSON.parse(String(post[1]!.body))).toEqual({ agentIds: ["a1", "a2", "a3"] });
  });

  it("400 agent_disabled: toast, agents reloaded, and the user stays on the page", async () => {
    const spy = serve(AGENTS, PULLS, {
      status: 400,
      body: { error: { code: "agent_disabled", message: "raw", details: { agent_ids: ["a2"] } } },
    });
    open("/repos/r1/multi-agent?pr=482");
    await screen.findByRole("checkbox", { name: /General/ });
    const agentLoads = () => calledRequests(spy).filter((r) => r === "GET /agents").length;
    expect(agentLoads()).toBe(1);

    fireEvent.click(runButton());
    expect(await screen.findByText("An agent was disabled — selection refreshed")).toBeInTheDocument();
    await waitFor(() => expect(agentLoads()).toBe(2));
    expect(screen.queryByText("raw")).not.toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();
  });
});
