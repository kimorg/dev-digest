import { describe, it, expect } from "vitest";
import { agentIcon, resultColor } from "./helpers";

describe("resultColor", () => {
  it.each([
    [100, "var(--ok)"],
    [75, "var(--ok)"],
    [74, "var(--warn)"],
    [50, "var(--warn)"],
    [49, "var(--crit)"],
    [0, "var(--crit)"],
  ])("score %i is %s, like the score ring", (score, color) => {
    expect(resultColor({ status: "done", score })).toBe(color);
  });

  it("is neutral without a finished score", () => {
    expect(resultColor({ status: "done", score: null })).toBe("var(--text-muted)");
    expect(resultColor({ status: "running", score: null })).toBe("var(--text-muted)");
    expect(resultColor({ status: "failed", score: 90 })).toBe("var(--text-muted)");
  });
});

describe("agentIcon", () => {
  it.each([
    ["Security Reviewer", "Shield"],
    ["Performance Reviewer", "Zap"],
    ["Test Quality Reviewer", "FlaskConical"],
    ["API Contract Reviewer", "Globe"],
    ["General Reviewer", "Code"],
    ["Architecture", "Boxes"],
    ["Customer-Facing", "Users"],
    ["Junior Mentor", "Lightbulb"],
    ["My own agent", "Cpu"],
    [null, "Cpu"],
  ])("%s → %s", (name, icon) => {
    expect(agentIcon(name)).toBe(icon);
  });
});
