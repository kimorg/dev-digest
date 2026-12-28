/* DisagreeBlock — "Where agents disagree" (SPEC-008 AC-100, AC-105…AC-116, AC-130). */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentColumnStatus, MatchGroup } from "@devdigest/shared";
import { messages } from "@/test/multi-agent";
import { DisagreeBlock } from "./DisagreeBlock";

afterEach(cleanup);

const take = (
  agent_name: string | null,
  state: MatchGroup["takes"][number]["state"],
  severity: MatchGroup["takes"][number]["severity"] = null,
  note: string | null = null,
) => ({ agent_id: agent_name, agent_name, state, severity, note });

const original = (id: string, agent_name: string | null, title: string) => ({
  finding_id: id,
  agent_name,
  severity: "CRITICAL" as const,
  title,
  file: "src/config.ts",
  start_line: 12,
  end_line: 14,
});

const CONFLICT: MatchGroup = {
  file: "src/config.ts",
  start_line: 12,
  end_line: 14,
  title: "Secret in config",
  is_conflict: true,
  takes: [
    take("Security", "flagged", "CRITICAL", "Secret note"),
    take("General", "did_not_flag"),
    take("Broken", "did_not_run"),
    take("Slow", "pending"),
    take(null, "flagged", "WARNING", "<img src=x onerror=alert(1)>"),
  ],
  findings: [
    original("f1", "Security", "The full, untruncated original title of the secret finding"),
    original("f2", null, "Another original"),
  ],
};

const AGREED: MatchGroup = {
  file: "src/users.ts",
  start_line: 45,
  end_line: 45,
  title: "Query in a loop",
  is_conflict: false,
  takes: [take("Security", "flagged", "WARNING", "n"), take("General", "flagged", "WARNING", "n")],
  findings: [original("f3", "Security", "x")],
};

const statuses = (...list: AgentColumnStatus[]) => list.map((status) => ({ status }));
const TWO_DONE = statuses("done", "done");

function renderBlock(groups: MatchGroup[], columns = TWO_DONE) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DisagreeBlock columns={columns} groups={groups} />
    </NextIntlClientProvider>,
  );
}

const toggle = () => screen.getByRole("switch", { name: "Show only conflicts" });

describe("DisagreeBlock — groups and cells (AC-100, AC-105…AC-110, AC-130)", () => {
  it("shows location and title, and one cell per take with its stance", () => {
    renderBlock([CONFLICT]);

    expect(screen.getByRole("heading", { name: "Where agents disagree" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /src\/config\.ts:12-14.*Secret in config/ })).toBeInTheDocument();
    const cell = (name: string) => screen.getByText(name).parentElement!;
    expect(cell("Security")).toHaveTextContent(/critical/i);
    expect(cell("Security")).toHaveTextContent("Secret note");
    expect(cell("General").textContent).toBe("Generaldid not flag");
    expect(cell("Broken").textContent).toBe("Brokendid not run");
    expect(cell("Slow").textContent).toBe("Slowpending");
    expect(cell("Deleted agent")).toHaveTextContent(/warning/i);
  });

  it("shows an HTML-looking note as text", () => {
    const { container } = renderBlock([CONFLICT]);
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("expanding a group lists every original with agent, severity, full title and file:line", () => {
    renderBlock([CONFLICT]);
    const head = screen.getByRole("button", { name: /Secret in config/ });
    expect(screen.queryByRole("list")).not.toBeInTheDocument();

    fireEvent.click(head);
    expect(head).toHaveAttribute("aria-expanded", "true");
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Security");
    expect(items[0]).toHaveTextContent(/critical/i);
    expect(items[0]).toHaveTextContent("The full, untruncated original title of the secret finding");
    expect(items[0]).toHaveTextContent("src/config.ts:12-14");
    expect(items[1]).toHaveTextContent("Deleted agent");
  });
});

describe("DisagreeBlock — filter and empty states (AC-111…AC-116)", () => {
  it("shows every group by default and only conflicts with the toggle on", () => {
    renderBlock([CONFLICT, AGREED]);
    expect(toggle()).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("Secret in config")).toBeInTheDocument();
    expect(screen.getByText("Query in a loop")).toBeInTheDocument();

    fireEvent.click(toggle());
    expect(screen.getByText("Secret in config")).toBeInTheDocument();
    expect(screen.queryByText("Query in a loop")).not.toBeInTheDocument();
  });

  it("says when the filter leaves nothing", () => {
    renderBlock([AGREED]);
    fireEvent.click(toggle());
    expect(screen.getByText("No conflicts — agents agree on every location")).toBeInTheDocument();
    expect(screen.queryByText("Query in a loop")).not.toBeInTheDocument();
  });

  it("needs two finished agents, even when there are groups", () => {
    renderBlock([AGREED], statuses("done", "failed", "running"));
    expect(screen.getByText("Needs at least two finished agents")).toBeInTheDocument();
    expect(screen.queryByText("Query in a loop")).not.toBeInTheDocument();
  });

  it("with two finished agents and no findings says there is nothing to compare", () => {
    renderBlock([]);
    expect(screen.getByText("No findings to compare")).toBeInTheDocument();
    expect(screen.queryByText("Needs at least two finished agents")).not.toBeInTheDocument();
  });
});

describe("DisagreeBlock — severity order", () => {
  const withSeverity = (id: string, severity: "CRITICAL" | "WARNING" | "SUGGESTION") => ({
    ...original(id, "Security", `${severity} ${id}`),
    severity,
  });
  const group = (line: number, title: string, findings: MatchGroup["findings"]): MatchGroup => ({
    ...AGREED,
    start_line: line,
    end_line: line,
    title,
    findings,
  });

  it("orders groups by their most severe finding, keeping the API order on ties", () => {
    renderBlock([
      group(1, "Group suggestion", [withSeverity("a", "SUGGESTION")]),
      group(2, "Group warning 1", [withSeverity("b", "WARNING")]),
      group(3, "Group critical", [withSeverity("c", "SUGGESTION"), withSeverity("d", "CRITICAL")]),
      group(4, "Group warning 2", [withSeverity("e", "WARNING")]),
    ]);

    expect(screen.getAllByText(/^Group /).map((el) => el.textContent)).toEqual([
      "Group critical",
      "Group warning 1",
      "Group warning 2",
      "Group suggestion",
    ]);
  });

  it("orders the originals of an expanded group from critical to suggestion", () => {
    renderBlock([
      group(1, "Mixed", [withSeverity("a", "SUGGESTION"), withSeverity("b", "CRITICAL"), withSeverity("c", "WARNING")]),
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Mixed/ }));

    expect(screen.getAllByText(/^(CRITICAL|WARNING|SUGGESTION) [abc]$/).map((el) => el.textContent)).toEqual([
      "CRITICAL b",
      "WARNING c",
      "SUGGESTION a",
    ]);
  });
});
