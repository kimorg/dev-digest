import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrDetail } from "@/lib/types";
import messages from "../../../../../../../../messages/en/prReview.json";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/hooks/agents", () => ({ useAgents: () => ({ data: [] }) }));
vi.mock("@/lib/hooks/reviews", () => ({ useRunReview: () => ({ mutate: vi.fn(), isPending: false }) }));

import { PrDetailHeader } from "./PrDetailHeader";

afterEach(cleanup);

const PR = {
  number: 482,
  title: "Add rate limiting",
  author: "ana",
  branch: "feat/rate",
  base: "main",
  additions: 10,
  deletions: 2,
  status: "open",
  files_count: 3,
} as unknown as PrDetail;

function renderHeader(pr: PrDetail, onSetTab = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      <PrDetailHeader
        pr={pr}
        prId="p1"
        repoId="r1"
        tab="overview"
        findingsCount={2}
        githubUrl={null}
        onSetTab={onSetTab}
        onRunStart={() => {}}
        onRunsStarted={() => {}}
      />
    </NextIntlClientProvider>,
  );
  return onSetTab;
}

describe("PrDetailHeader — tabs", () => {
  it("names the tabs the e2e flows click ('Agent runs', 'Files changed')", () => {
    const onSetTab = renderHeader(PR);
    fireEvent.click(screen.getByRole("button", { name: /Agent runs/ }));
    expect(onSetTab).toHaveBeenCalledWith("findings");
    fireEvent.click(screen.getByRole("button", { name: /Files changed/ }));
    expect(onSetTab).toHaveBeenCalledWith("diff");
  });
});

describe("PrDetailHeader — latest multi-agent run link (AC-132…AC-134, AC-137)", () => {
  function renderWithRun(latestMultiRun: { id: string; status: "running" | "done" | "partial" | "failed" } | null) {
    render(
      <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
        <PrDetailHeader
          pr={PR}
          prId="p1"
          repoId="r1"
          latestMultiRun={latestMultiRun}
          tab="overview"
          findingsCount={0}
          githubUrl={null}
          onSetTab={() => {}}
          onRunStart={() => {}}
          onRunsStarted={() => {}}
        />
      </NextIntlClientProvider>,
    );
  }
  const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("links to the newest run, between 'View on GitHub' and 'Run Review'", () => {
    renderWithRun({ id: "m1", status: "done" });
    const link = screen.getByRole("link", { name: "Latest multi-agent run" });
    expect(link).toHaveAttribute("href", "/repos/r1/multi-agent/runs/m1");
    expect(follows(screen.getByRole("button", { name: /View on GitHub/ }), link)).toBe(true);
    expect(follows(link, screen.getByRole("button", { name: /Run Review/ }))).toBe(true);
  });

  it("marks a running run", () => {
    renderWithRun({ id: "m1", status: "running" });
    expect(screen.getByRole("link", { name: /Latest multi-agent run.*running/ })).toBeInTheDocument();
  });

  it.each(["partial", "failed"] as const)("shows no mark for a %s run", (status) => {
    renderWithRun({ id: "m1", status });
    expect(screen.getByRole("link", { name: "Latest multi-agent run" })).toBeInTheDocument();
  });

  it("shows the header actions without the link when there is no run", () => {
    renderWithRun(null);
    expect(screen.queryByRole("link", { name: /multi-agent/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /View on GitHub/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Run Review/ })).toBeInTheDocument();
  });
});

describe("PrDetailHeader — closed PRs", () => {
  it("warns that a review of a merged PR is informational only", () => {
    renderHeader({ ...PR, status: "merged" } as PrDetail);
    expect(screen.getByText(/This PR is already merged/)).toBeInTheDocument();
  });

  it("shows no warning on an open PR", () => {
    renderHeader(PR);
    expect(screen.queryByText(/already/)).not.toBeInTheDocument();
  });
});
