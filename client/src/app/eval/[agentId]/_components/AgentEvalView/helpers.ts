/* Pure helpers for the per-agent eval page: range parsing, the regression
   callout (numbers only — the sentence is built from messages), trend series. */
import type { EvalSuiteRun, EvalTrendPoint } from "@devdigest/shared";
import { deltaDirection, type DeltaDirection } from "@/lib/eval-format";

export const RANGE_KEYS = ["7", "30", "90", "all"] as const;
export type RangeKey = (typeof RANGE_KEYS)[number];
export const DEFAULT_RANGE: RangeKey = "30";

/** `?range=` → a valid key (default 30). */
export function parseRange(value: string | null | undefined): RangeKey {
  return RANGE_KEYS.find((k) => k === value) ?? DEFAULT_RANGE;
}

/** Range key → the `days` query value; null = all time. */
export function rangeDays(range: RangeKey): number | null {
  return range === "all" ? null : Number(range);
}

export type MetricKey = "recall" | "precision" | "citation_accuracy";
const METRICS: readonly MetricKey[] = ["recall", "precision", "citation_accuracy"];

/** A drop of at least this many points in a metric triggers the callout. */
export const REGRESSION_MIN_POINTS = 1;

export interface RegressionCallout {
  metric: MetricKey;
  /** Whole points the metric dipped. */
  pts: number;
  version: number;
  /** What the counts say: `kind` is the metric's reason template, "none" when the counts show nothing. */
  reason: { kind: MetricKey | "none"; count: number };
  others: { metric: MetricKey; direction: DeltaDirection }[];
  /** The two runs have an identical config snapshot: the dip is likely model noise. */
  isSameConfig: boolean;
}

function reasonCount(metric: MetricKey, latest: EvalSuiteRun, previous: EvalSuiteRun): number {
  if (metric === "precision") return latest.false_positives - previous.false_positives;
  if (metric === "recall") return latest.expected_total - latest.matched_total;
  return latest.dropped_total - previous.dropped_total;
}

/** Callout data for the latest completed run against the previous one, or null when no metric dropped ≥ 1 point. */
export function buildRegressionCallout(
  latest: EvalSuiteRun | null | undefined,
  previous: EvalSuiteRun | null | undefined,
): RegressionCallout | null {
  if (!latest || !previous) return null;
  const drops = METRICS.map((m) => {
    const cur = latest[m];
    const prev = previous[m];
    return { metric: m, drop: cur == null || prev == null ? 0 : (prev - cur) * 100 };
  });
  // Floating point: 0.91 → 0.90 is a drop of 0.9999… points; the epsilon keeps it a point.
  const worst = drops.reduce((a, b) => (b.drop > a.drop ? b : a));
  if (worst.drop < REGRESSION_MIN_POINTS - 1e-9) return null;

  const count = Math.max(0, reasonCount(worst.metric, latest, previous));
  return {
    metric: worst.metric,
    pts: Math.round(worst.drop),
    version: latest.agent_version,
    reason: { kind: count > 0 ? worst.metric : "none", count },
    others: drops
      .filter((d) => d.metric !== worst.metric)
      .map((d) => ({ metric: d.metric, direction: deltaDirection(-Math.round(d.drop)) })),
    isSameConfig: latest.config_hash === previous.config_hash,
  };
}

export interface TrendSeriesData {
  recall: (number | null)[];
  precision: (number | null)[];
  citation: (number | null)[];
}

/** One point per completed eval run, as the three chart series (AC-109). A null metric
 *  stays a null point, which only its own line skips; a run with no known metric at all
 *  has nothing to plot and is left out. */
export function toTrendSeries(trend: readonly EvalTrendPoint[]): TrendSeriesData {
  const plotted = trend.filter((p) => p.recall != null || p.precision != null || p.citation_accuracy != null);
  return {
    recall: plotted.map((p) => p.recall),
    precision: plotted.map((p) => p.precision),
    citation: plotted.map((p) => p.citation_accuracy),
  };
}

/** Chart y-range hugging the known data (0.1 steps, within 0–1). */
export function trendDomain(series: TrendSeriesData): { yMin: number; yMax: number } {
  const all = [...series.recall, ...series.precision, ...series.citation].filter((v): v is number => v != null);
  if (all.length === 0) return { yMin: 0, yMax: 1 };
  const yMin = Math.max(0, Math.floor(Math.min(...all) * 10) / 10 - 0.1);
  const yMax = Math.min(1, Math.ceil(Math.max(...all) * 10) / 10);
  return { yMin, yMax: yMax > yMin ? yMax : 1 };
}

/** Toggle a run id in the selection; at most 2 stay selected (a third is ignored). */
export function toggleSelection(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((x) => x !== id);
  return selected.length >= 2 ? [...selected] : [...selected, id];
}

/** Two selected runs ordered older → newer. */
export function orderRuns(a: EvalSuiteRun, b: EvalSuiteRun): [EvalSuiteRun, EvalSuiteRun] {
  const at = (r: EvalSuiteRun) => Date.parse(r.started_at ?? r.created_at);
  return at(a) <= at(b) ? [a, b] : [b, a];
}
