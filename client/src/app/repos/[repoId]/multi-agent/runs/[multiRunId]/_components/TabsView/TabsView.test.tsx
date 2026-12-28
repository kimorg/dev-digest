/* TabsView + the shared FindingCard on the results page (SPEC-008 AC-92…AC-99, AC-125).
   Rendered through the page, so `?agent=` and the refetch after Accept are real. */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import type { AgentColumn } from "@devdigest/shared";
import { installFetch, calledRequests } from "@/test/fetch-router";
import { nav } from "@/test/navigation";
import { column, finding, multiRun, renderWithProviders } from "@/test/multi-agent";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).navigationMock());
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => false }));

import { MultiRunResultsView } from "../MultiRunResultsView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => window.localStorage.clear());

const F1 = finding("f1", {
  title: "Hardcoded key",
  category: "security",
  rationale: "The key is committed.",
  suggestion: "Read it from the environment.",
});

const COLUMNS = [
  column("run1", "Security", { score: 38, summary: "One secret to rotate.", findings: [F1] }),
  column("run2", null, { agent_id: null, score: 64 }),
  column("run3", "Runner", { status: "running" }),
  column("run4", "Broken", { status: "failed", error: "provider exploded" }),
  column("run5", "Stopped", { status: "cancelled" }),
];

/** A stateful server: Accept / Dismiss is stored and returned by the next read. */
function serve(columns: AgentColumn[] = COLUMNS) {
  const state = new Map<string, "accepted" | "dismissed">();
  return installFetch((url, init) => {
    const method = init?.method ?? "GET";
    const action = url.match(/^\/findings\/(\w+)\/(accept|dismiss)$/);
    if (method === "POST" && action) {
      state.set(action[1]!, action[2] === "accept" ? "accepted" : "dismissed");
      return { body: { finding: {} } };
    }
    if (method === "POST" && url === "/findings/f1/eval-case") return { body: { id: "c1" } };
    if (url === "/multi-agent-runs/m1") {
      const stored = columns.map((c) => ({
        ...c,
        findings: c.findings.map((f) => ({ ...f, state: state.get(f.id) ?? f.state })),
      }));
      return { body: multiRun(stored) };
    }
    if (url === "/agents" || url.startsWith("/pulls/pr1/multi-agent-runs")) return { body: [] };
    if (url === "/agents/agent-run1/eval-cases") return { body: [] };
    return undefined;
  });
}

function open(query = "?view=tabs") {
  nav.reset("/repos/r1/multi-agent/runs/m1" + query, { repoId: "r1", multiRunId: "m1" });
  return renderWithProviders(<MultiRunResultsView />);
}

const tab = (name: RegExp) => screen.getByRole("tab", { name });
const panel = () => within(screen.getByRole("tabpanel"));
const expand = () => fireEvent.click(panel().getByRole("button", { name: "Hardcoded key" }));

describe("TabsView — tabs and summary (AC-92, AC-93)", () => {
  it("has one keyboard-reachable tab per agent with name and score, and a summary card", async () => {
    serve();
    open();
    await screen.findByText("One secret to rotate.");

    expect(screen.getAllByRole("tab")).toHaveLength(5);
    expect(tab(/Security/)).toHaveTextContent("38");
    expect(tab(/Security/)).toHaveAttribute("aria-selected", "true");
    expect(tab(/Deleted agent/)).toHaveTextContent("64");
    // NFR-5: native buttons, so Tab and Enter/Space work.
    screen.getAllByRole("tab").forEach((t) => expect(t.tagName).toBe("BUTTON"));
    expect(panel().getByRole("button", { name: "View trace" })).toBeInTheDocument();
    expect(panel().getByText(/^8\.2s · \$0\.060?$/)).toBeInTheDocument();
  });

  it("keeps the selected tab in ?agent=: the agent id, or the run id for a deleted agent", async () => {
    serve();
    open();
    await screen.findByText("One secret to rotate.");

    fireEvent.click(tab(/Deleted agent/));
    expect(nav.search().get("agent")).toBe("run2");
    expect(tab(/Deleted agent/)).toHaveAttribute("aria-selected", "true");

    fireEvent.click(tab(/Security/));
    expect(nav.search().get("agent")).toBe("agent-run1");
    expect(panel().getByText("Hardcoded key")).toBeInTheDocument();
  });

  it("opens on the tab named in the URL", async () => {
    serve();
    open("?view=tabs&agent=run2");
    await screen.findAllByRole("tab");
    expect(tab(/Deleted agent/)).toHaveAttribute("aria-selected", "true");
  });
});

describe("TabsView — findings (AC-94…AC-98)", () => {
  it("collapsed shows title, category, file:lines and confidence; expanding adds details and actions", async () => {
    serve();
    open();
    await screen.findByText("Hardcoded key");

    expect(panel().getByText("security")).toBeInTheDocument();
    expect(panel().getByText("src/a.ts:3-7")).toBeInTheDocument();
    expect(panel().getByText("95% conf")).toBeInTheDocument();
    expect(panel().queryByText("The key is committed.")).not.toBeInTheDocument();

    expand();
    expect(panel().getByText("The key is committed.")).toBeInTheDocument();
    expect(panel().getByText("Suggested fix")).toBeInTheDocument();
    expect(panel().getByText("Read it from the environment.")).toBeInTheDocument();
    expect(panel().getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(panel().getByRole("button", { name: "Dismiss" })).toBeInTheDocument();
    expect(panel().getByRole("button", { name: /Turn into eval case/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Learn/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Reply/ })).not.toBeInTheDocument();
  });

  it.each([
    ["Accept", "accept", "accepted"],
    ["Dismiss", "dismiss", "dismissed"],
  ])("%s is stored, shown after the refetch and after a reload", async (button, action, label) => {
    const spy = serve();
    open();
    await screen.findByText("Hardcoded key");
    expect(panel().queryByText(label)).not.toBeInTheDocument();
    expand();
    fireEvent.click(panel().getByRole("button", { name: button }));

    expect(await panel().findByText(label)).toBeInTheDocument();
    expect(calledRequests(spy)).toContain(`POST /findings/f1/${action}`);

    cleanup();
    open();
    expect(await screen.findByText(label)).toBeInTheDocument();
  });

  it("'Turn into eval case' posts the finding, once it is decided", async () => {
    const spy = serve([column("run1", "Security", { findings: [{ ...F1, state: "accepted" }] })]);
    open();
    await screen.findByText("Hardcoded key");
    expand();
    fireEvent.click(panel().getByRole("button", { name: /Turn into eval case/ }));

    await waitFor(() => expect(calledRequests(spy)).toContain("POST /findings/f1/eval-case"));
  });
});

describe("TabsView — non-done agents and the trace (AC-99, AC-125)", () => {
  it.each([
    ["Runner", "running"],
    ["Broken", "failed"],
    ["Stopped", "cancelled"],
  ])("the tab of %s shows '%s' in place of findings", async (name, status) => {
    serve();
    open();
    await screen.findByText("Hardcoded key");
    fireEvent.click(tab(new RegExp(name)));

    expect(panel().getByText(status)).toBeInTheDocument();
    expect(panel().queryByText("Hardcoded key")).not.toBeInTheDocument();
    expect(panel().queryByText("No findings")).not.toBeInTheDocument();
  });

  it("'View trace' on the summary card opens the drawer for that run", async () => {
    serve();
    open();
    await screen.findByText("Hardcoded key");
    fireEvent.click(panel().getByRole("button", { name: "View trace" }));

    expect(nav.search().get("trace")).toBe("run1");
    expect(screen.getByRole("dialog")).toHaveTextContent("Agent run · Security");
  });
});
