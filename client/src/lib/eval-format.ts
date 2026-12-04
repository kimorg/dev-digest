/* eval-format.ts — pure display helpers for eval metrics (0–1 ratios, points,
   pass figures, date stamps). No React, no strings that need translating. */
import type { EvalSuiteRun } from "@devdigest/shared";

/** A 0–1 ratio as a whole percent; null when the metric is undefined (zero denominator). */
export function toPercent(ratio: number | null | undefined): number | null {
  return ratio == null || !Number.isFinite(ratio) ? null : Math.round(ratio * 100);
}

/** Change from `previous` to `current` in whole points; null when either side is unknown. */
export function deltaPoints(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (current == null || previous == null) return null;
  return Math.round((current - previous) * 100);
}

export type DeltaDirection = "up" | "down" | "flat";

export function deltaDirection(points: number): DeltaDirection {
  return points > 0 ? "up" : points < 0 ? "down" : "flat";
}

const ARROW: Record<DeltaDirection, string> = { up: "↑", down: "↓", flat: "→" };

/** Arrow glyph + explicit sign + magnitude, e.g. { arrow: "↑", sign: "+", value: 4 }. */
export function deltaParts(points: number): { arrow: string; sign: string; value: number } {
  const dir = deltaDirection(points);
  return { arrow: ARROW[dir], sign: dir === "up" ? "+" : dir === "down" ? "−" : "", value: Math.abs(points) };
}

/** "YYYY-MM-DD HH:mm" in local time; the raw string when unparseable. */
export function formatRunStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Sequence of numbers for a sparkline: nulls dropped. */
export function definedValues(values: ReadonlyArray<number | null | undefined>): number[] {
  return values.filter((v): v is number => v != null && Number.isFinite(v));
}

/** A run finished with usable metrics. */
export function isCompleted(run: Pick<EvalSuiteRun, "status">): boolean {
  return run.status === "completed";
}
