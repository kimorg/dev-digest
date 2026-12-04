import type { CSSProperties } from "react";

/** Co-located styles for EvalRunCells. */
export const s = {
  cell: { padding: "12px 8px", verticalAlign: "middle" } satisfies CSSProperties,
  bar: { display: "flex", alignItems: "center", gap: 8, minWidth: 130 } satisfies CSSProperties,
  barTrack: { flex: 1, minWidth: 60 } satisfies CSSProperties,
  pct: { width: 38, textAlign: "right", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  state: (tone: "muted" | "accent" | "crit"): CSSProperties => ({
    fontSize: 13,
    color: tone === "crit" ? "var(--crit)" : tone === "accent" ? "var(--accent-text)" : "var(--text-muted)",
  }),
} as const;
