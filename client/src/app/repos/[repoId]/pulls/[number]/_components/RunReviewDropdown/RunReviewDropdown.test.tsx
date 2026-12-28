/* RunReviewDropdown — the agent picker on the PR page (SPEC-008 AC-37…51). */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import type { Agent } from "@devdigest/shared";
import { installFetch, calledRequests, type FakeResponse } from "@/test/fetch-router";
import { nav } from "@/test/navigation";
import { agent, renderWithProviders } from "@/test/multi-agent";

vi.mock("next/navigation", async () => (await import("@/test/navigation")).navigationMock());

import { RunReviewDropdown } from "./RunReviewDropdown";

const STORAGE_KEY = "dd-multi-agent-selection";

beforeEach(() => {
  window.localStorage.clear();
  nav.reset("/repos/r1/pulls/482", { repoId: "r1", number: "482" });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const THREE: Agent[] = [
  agent("a1", "General", { has_history: true, est_duration_ms: 8200, est_cost_usd: 0.01 }),
  agent("a2", "Security"),
  agent("a3", "Performance"),
  agent("a4", "Disabled one", { enabled: false }),
];

/** Serves `GET /agents`; POST /review answers with `review` (default: echo the ids). */
function serve(agents: Agent[], review?: FakeResponse) {
  return installFetch((url, init) => {
    if (url === "/agents") return { body: agents };
    if (url === "/pulls/pr1/review" && init?.method === "POST") {
      if (review) return review;
      const body = JSON.parse(String(init.body)) as { agentId?: string; agentIds?: string[] };
      const ids = body.agentIds ?? [body.agentId!];
      return {
        body: {
          pr_id: "pr1",
          ...(body.agentIds ? { multi_run_id: "m1" } : {}),
          runs: ids.map((id) => ({ run_id: `run-${id}`, agent_id: id, agent_name: id })),
          reviews: [],
        },
      };
    }
    return undefined;
  });
}

async function openPicker() {
  fireEvent.click(screen.getByRole("button", { name: /Run Review/ }));
  return screen.getByRole("dialog", { name: "Pick agents to run" });
}

/** The picker once the agents have loaded. */
async function openLoaded() {
  const dialog = await openPicker();
  await within(dialog).findAllByRole("checkbox");
  return dialog;
}

const runButton = (dialog: HTMLElement) => within(dialog).getByRole("button", { name: /^Run (review|multi-agent)/ });
const box = (dialog: HTMLElement, name: RegExp) => within(dialog).getByRole("checkbox", { name });
const checkedCount = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole("checkbox")
    .filter((c) => c.getAttribute("aria-checked") === "true").length;

const postBody = (spy: ReturnType<typeof installFetch>) =>
  JSON.parse(String(spy.mock.calls.find(([, init]) => init?.method === "POST")![1]!.body));

describe("RunReviewDropdown (smoke)", () => {
  it("renders the trigger label", () => {
    serve(THREE);
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    expect(screen.getByText("Run Review")).toBeInTheDocument();
  });
});

describe("RunReviewDropdown — the picker (AC-37…AC-42, AC-51, NFR-5)", () => {
  it("lists only enabled agents with their estimate, a Clear link, the run button and the configure link", async () => {
    serve(THREE);
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    const dialog = await openLoaded();

    expect(within(dialog).getByText("Pick agents to run")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Clear" })).toBeInTheDocument();
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(3);
    expect(within(dialog).queryByText("Disabled one")).not.toBeInTheDocument();
    // AC-37: the estimate, or a dash for an agent without history. NFR-5: each box is named.
    expect(box(dialog, /General/)).toHaveAccessibleName(/~8s/);
    expect(box(dialog, /Security/)).toHaveAccessibleName(/—/);
    expect(within(dialog).getByRole("link", { name: "Configure agents…" })).toBeInTheDocument();
    // AC-40: nothing saved → every enabled agent is selected.
    expect(checkedCount(dialog)).toBe(3);
  });

  it("restores the saved selection without the disabled agents", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(["a2", "a4"]));
    serve(THREE);
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    const dialog = await openLoaded();

    expect(box(dialog, /Security/)).toBeChecked();
    expect(box(dialog, /General/)).not.toBeChecked();
    expect(checkedCount(dialog)).toBe(1);
  });

  it("Clear unchecks everything and disables the run button; toggling keeps the popover open", async () => {
    serve(THREE);
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    const dialog = await openLoaded();

    fireEvent.click(within(dialog).getByRole("button", { name: "Clear" }));
    expect(checkedCount(dialog)).toBe(0);
    expect(runButton(dialog)).toBeDisabled();

    fireEvent.mouseDown(box(dialog, /Security/));
    fireEvent.click(box(dialog, /Security/));
    expect(screen.getByRole("dialog", { name: "Pick agents to run" })).toBeInTheDocument();
    expect(box(dialog, /Security/)).toBeChecked();
    expect(runButton(dialog)).toBeEnabled();
  });

  it("closes on Escape and on a click outside", async () => {
    serve(THREE);
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    await openLoaded();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await openPicker();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("with no enabled agent shows the message and a link to the Agents page (AC-39)", async () => {
    serve([agent("a4", "Disabled one", { enabled: false })]);
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    const dialog = await openPicker();

    expect(await within(dialog).findByText("Enable agents to run reviews")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Go to Agents" })).toHaveAttribute("href", "/agents");
    expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
  });
});

describe("RunReviewDropdown — what the run button starts (AC-43, AC-44, AC-48, AC-50)", () => {
  it("one selected agent: 'Run review' posts {agentId}", async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(["a2"]));
    const spy = serve(THREE);
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    const dialog = await openLoaded();

    expect(runButton(dialog)).toHaveAccessibleName("Run review");
    fireEvent.click(runButton(dialog));
    await waitFor(() => expect(calledRequests(spy)).toContain("POST /pulls/pr1/review"));
    expect(postBody(spy)).toEqual({ agentId: "a2" });
  });

  it("three selected agents: 'Run multi-agent review (3)' posts {agentIds}", async () => {
    const spy = serve(THREE);
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    const dialog = await openLoaded();

    expect(runButton(dialog)).toHaveAccessibleName("Run multi-agent review (3)");
    fireEvent.click(runButton(dialog));
    await waitFor(() => expect(calledRequests(spy)).toContain("POST /pulls/pr1/review"));
    expect(postBody(spy)).toEqual({ agentIds: ["a1", "a2", "a3"] });
  });

  it("with 8 of 9 selected the ninth checkbox is disabled, until one is unchecked", async () => {
    serve(Array.from({ length: 9 }, (_, i) => agent(`a${i + 1}`, `Agent ${i + 1}`)));
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    const dialog = await openLoaded();

    expect(checkedCount(dialog)).toBe(8);
    expect(box(dialog, /Agent 9/)).toBeDisabled();
    expect(box(dialog, /Agent 1/)).toBeEnabled();

    fireEvent.click(box(dialog, /Agent 1/));
    expect(box(dialog, /Agent 9/)).toBeEnabled();
  });

  it("on a merged PR shows the warning and still allows the run; on an open PR shows none", async () => {
    serve(THREE);
    renderWithProviders(<RunReviewDropdown prId="pr1" warnMerged />);
    const dialog = await openLoaded();
    expect(within(dialog).getByText("Already merged — review is informational")).toBeInTheDocument();
    expect(runButton(dialog)).toBeEnabled();

    cleanup();
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    const open = await openLoaded();
    expect(within(open).queryByText(/Already merged/)).not.toBeInTheDocument();
  });
});

describe("RunReviewDropdown — after the start (AC-45…AC-47, AC-49)", () => {
  it("toasts 'Multi-agent review started' with a link to that multi-run and reports the runs", async () => {
    serve(THREE);
    const onRunsStarted = vi.fn();
    renderWithProviders(<RunReviewDropdown prId="pr1" onRunsStarted={onRunsStarted} />);
    const dialog = await openLoaded();
    fireEvent.click(runButton(dialog));

    expect(await screen.findByText("Multi-agent review started")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open results" })).toHaveAttribute(
      "href",
      "/repos/r1/multi-agent/runs/m1",
    );
    // AC-46: the parent gets the run ids for its run-status area.
    expect(onRunsStarted).toHaveBeenCalledWith(["run-a1", "run-a2", "run-a3"]);
    // AC-45: the PR page stays open.
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("'Configure agents…' leads to Configure run with this PR preselected", async () => {
    serve(THREE);
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    const dialog = await openLoaded();
    expect(within(dialog).getByRole("link", { name: "Configure agents…" })).toHaveAttribute(
      "href",
      "/repos/r1/multi-agent?pr=482",
    );
  });

  it("409 multi_run_active: one toast linking to the active run, no generic error toast", async () => {
    serve(THREE, {
      status: 409,
      body: { error: { code: "multi_run_active", message: "raw server text", details: { multi_run_id: "m0" } } },
    });
    renderWithProviders(<RunReviewDropdown prId="pr1" />);
    const dialog = await openLoaded();
    fireEvent.click(runButton(dialog));

    const link = await screen.findByRole("link", { name: "Open results" });
    expect(link).toHaveAttribute("href", "/repos/r1/multi-agent/runs/m0");
    expect(screen.queryByText("raw server text")).not.toBeInTheDocument();
    expect(screen.queryByText("Multi-agent review started")).not.toBeInTheDocument();
  });
});
