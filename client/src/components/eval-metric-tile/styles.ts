import type { CSSProperties } from "react";

/** Co-located styles for EvalMetricTile. */
export const s = {
  tile: {
    flex: 1,
    minWidth: 0,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 9,
    padding: 18,
  } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", justifyContent: "space-between" } satisfies CSSProperties,
  label: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--text-muted)",
    letterSpacing: "0.03em",
    textTransform: "uppercase",
  } satisfies CSSProperties,
  row: { display: "flex", alignItems: "baseline", gap: 10, marginTop: 12 } satisfies CSSProperties,
  value: (color?: string): CSSProperties => ({
    fontSize: 32,
    fontWeight: 700,
    letterSpacing: "-0.02em",
    color: color ?? "var(--text-primary)",
  }),
  delta: (direction: "up" | "down" | "flat"): CSSProperties => ({
    fontSize: 13,
    fontWeight: 600,
    color: direction === "up" ? "var(--ok)" : direction === "down" ? "var(--crit)" : "var(--text-muted)",
  }),
  extra: { marginTop: 8, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
