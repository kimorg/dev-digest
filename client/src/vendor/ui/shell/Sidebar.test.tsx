import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { Sidebar } from "./Sidebar";
import { activeKeyFor } from "@/components/app-shell/helpers";

afterEach(cleanup);

describe("Sidebar — Eval Dashboard item (SPEC-007 AC-91)", () => {
  it("lists 'Eval Dashboard' right after Conventions in SKILLS LAB, active on /eval pages", () => {
    render(<Sidebar ctx={{ repoId: "r1", activeKey: "eval" }} />);
    const link = screen.getByRole("link", { name: /Eval Dashboard/ });
    expect(link).toHaveAttribute("href", "/eval");

    const group = screen.getByText("SKILLS LAB").parentElement as HTMLElement;
    const names = within(group)
      .getAllByRole("link")
      .map((a) => a.textContent ?? "");
    const i = names.findIndex((n) => /Conventions/.test(n));
    expect(i).toBeGreaterThan(-1);
    expect(names[i + 1]).toMatch(/Eval Dashboard/);

    expect(activeKeyFor("/eval")).toBe("eval");
    expect(activeKeyFor("/eval/agent-1")).toBe("eval");
  });
});

describe("Sidebar — GLOBAL section (SPEC-008 AC-52)", () => {
  it("holds exactly one link, 'Multi-Agent Review', to the active repo's Configure run", () => {
    render(<Sidebar ctx={{ repoId: "r1", activeKey: "pulls" }} />);
    const group = screen.getByText("GLOBAL").parentElement as HTMLElement;
    const links = within(group).getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAccessibleName("Multi-Agent Review");
    expect(links[0]).toHaveAttribute("href", "/repos/r1/multi-agent");
  });
});

describe("Sidebar — Project Context item (AC-1)", () => {
  it("shows 'Project Context' in the WORKSPACE group, linking to the active repo's context page", () => {
    render(<Sidebar ctx={{ repoId: "r1", activeKey: "pulls" }} />);
    const link = screen.getByRole("link", { name: /Project Context/ });
    expect(link).toHaveAttribute("href", "/repos/r1/context");

    // The link sits in the same group block as the WORKSPACE section label.
    const group = screen.getByText("WORKSPACE").parentElement as HTMLElement;
    expect(within(group).getByRole("link", { name: /Project Context/ })).toBe(link);
    expect(within(group).getByRole("link", { name: /Pull Requests/ })).toBeInTheDocument();
  });
});
