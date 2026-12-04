import { describe, it, expect } from "vitest";
import { buildRegressionCallout, parseRange, rangeDays, toggleSelection, toTrendSeries, trendDomain } from "./helpers";
import type { EvalTrendPoint } from "@devdigest/shared";
import { makeRun } from "@/test/eval-fixtures";

describe("buildRegressionCallout (AC-110, AC-111)", () => {
  it("names the metric, points, version and the new-false-positive count; others both up", () => {
    const previous = makeRun({ agent_version: 6, config_hash: "h0", recall: 0.8, precision: 0.9, citation_accuracy: 0.9, false_positives: 1 });
    const latest = makeRun({ agent_version: 7, recall: 0.85, precision: 0.88, citation_accuracy: 0.95, false_positives: 2 });
    expect(buildRegressionCallout(latest, previous)).toEqual({
      metric: "precision",
      pts: 2,
      version: 7,
      reason: { kind: "precision", count: 1 },
      others: [
        { metric: "recall", direction: "up" },
        { metric: "citation_accuracy", direction: "up" },
      ],
      isSameConfig: false,
    });
  });

  it("flags identical config snapshots so the 'likely model noise' tail is added", () => {
    const previous = makeRun({ precision: 0.9, config_hash: "same" });
    const latest = makeRun({ precision: 0.85, config_hash: "same" });
    expect(buildRegressionCallout(latest, previous)?.isSameConfig).toBe(true);
  });

  it("returns null for a drop under 1 point or with a null metric", () => {
    const previous = makeRun({ recall: 0.8, precision: 0.9, citation_accuracy: 0.9 });
    expect(buildRegressionCallout(makeRun({ recall: 0.795, precision: 0.895, citation_accuracy: 0.895 }), previous)).toBeNull();
    expect(buildRegressionCallout(makeRun({ recall: null, precision: 0.9, citation_accuracy: 0.9 }), previous)).toBeNull();
    expect(buildRegressionCallout(makeRun(), null)).toBeNull();
  });

  it("treats a drop of exactly 1 point (0.91 → 0.90) as a callout despite float error", () => {
    const previous = makeRun({ precision: 0.91 });
    const latest = makeRun({ precision: 0.9 });
    expect(buildRegressionCallout(latest, previous)?.pts).toBe(1);
  });
});

describe("range + selection helpers (AC-107, AC-114)", () => {
  it("defaults the range to 30 days; 'all' means no days filter", () => {
    expect(parseRange(null)).toBe("30");
    expect(parseRange("bogus")).toBe("30");
    expect(parseRange("all")).toBe("all");
    expect(rangeDays("all")).toBeNull();
    expect(rangeDays("7")).toBe(7);
  });

  it("keeps at most two selected runs", () => {
    expect(toggleSelection(["a", "b"], "c")).toEqual(["a", "b"]);
    expect(toggleSelection(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("toTrendSeries / trendDomain (AC-109)", () => {
  const point = (over: Partial<EvalTrendPoint>): EvalTrendPoint => ({
    ran_at: "2026-12-01T00:00:00Z",
    recall: 0.8,
    precision: 0.9,
    strict_precision: 0.9,
    unexpected_findings: 0,
    citation_accuracy: 0.95,
    pass_rate: 1,
    cost_usd: null,
    ...over,
  });

  it("keeps one point per run and skips a null metric only on its own line", () => {
    const series = toTrendSeries([point({}), point({ precision: null }), point({ recall: 0.7 })]);
    expect(series.recall).toEqual([0.8, 0.8, 0.7]);
    expect(series.precision).toEqual([0.9, null, 0.9]);
    expect(series.citation).toEqual([0.95, 0.95, 0.95]);
  });

  it("leaves out a run with no known metric at all", () => {
    const series = toTrendSeries([point({}), point({ recall: null, precision: null, citation_accuracy: null })]);
    expect(series.recall).toEqual([0.8]);
  });

  it("ignores null points when sizing the y-range", () => {
    const { yMin, yMax } = trendDomain({ recall: [0.8, null], precision: [null, 0.9], citation: [0.95, 0.95] });
    expect(yMin).toBeCloseTo(0.7);
    expect(yMax).toBe(1);
  });
});
