import { describe, it, expect } from "vitest";
import { estimateSelection, isMultiRun, restoreSelection, selectFirst, toggleAgent } from "./agent-selection";

const NINE = Array.from({ length: 9 }, (_, i) => `a${i + 1}`);

describe("agent selection (AC-40, AC-50, AC-56)", () => {
  it("is a multi-run from 2 agents; 0 or 1 is not (AC-42…AC-44)", () => {
    expect(isMultiRun([])).toBe(false);
    expect(isMultiRun(["a1"])).toBe(false);
    expect(isMultiRun(["a1", "a2"])).toBe(true);
  });

  it("with nothing saved selects the enabled agents, or the first 8 of more", () => {
    expect(restoreSelection(null, ["a1", "a2"])).toEqual(["a1", "a2"]);
    expect(restoreSelection(null, NINE)).toEqual(NINE.slice(0, 8));
  });

  it("restores a saved selection filtered to enabled agents, capped at 8", () => {
    expect(restoreSelection(["a3", "gone", "a1"], ["a1", "a2", "a3"])).toEqual(["a1", "a3"]);
    expect(restoreSelection([], ["a1", "a2"])).toEqual([]);
    expect(restoreSelection(NINE, NINE)).toEqual(NINE.slice(0, 8));
  });

  it("'Select all' takes the first 8 in list order", () => {
    expect(selectFirst(NINE)).toEqual(NINE.slice(0, 8));
  });

  it("toggling never goes past 8, and unchecking still works when full", () => {
    const full = NINE.slice(0, 8);
    expect(toggleAgent(full, "a9")).toEqual(full);
    expect(toggleAgent(full, "a1")).toEqual(full.slice(1));
    expect(toggleAgent(["a1"], "a2")).toEqual(["a1", "a2"]);
  });
});

describe("estimateSelection (AC-59, AC-60)", () => {
  const known = (ms: number | null, cost: number | null) => ({
    has_history: true,
    est_duration_ms: ms,
    est_cost_usd: cost,
  });
  const unknown = { has_history: false, est_duration_ms: null, est_cost_usd: null };

  it("takes the longest time, sums the costs and counts the agents without history", () => {
    const e = estimateSelection([known(8000, 0.06), known(12_000, 0.04), unknown, unknown]);
    expect(e.durationMs).toBe(12_000);
    expect(e.costUsd).toBeCloseTo(0.1);
    expect(e.noHistory).toBe(2);
  });

  it("an unknown cost is left out of the sum, and with none known there is no sum (not $0)", () => {
    expect(estimateSelection([known(1000, null), known(2000, 0.02)]).costUsd).toBeCloseTo(0.02);
    expect(estimateSelection([known(1000, null)]).costUsd).toBeNull();
    expect(estimateSelection([unknown])).toEqual({ durationMs: null, costUsd: null, noHistory: 1 });
  });
});
