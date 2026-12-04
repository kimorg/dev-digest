import type { CSSProperties } from "react";

/** Co-located styles for MetricTrendCard. */
export const s = {
  card: {
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 9,
    padding: 20,
  } satisfies CSSProperties,
  legend: { display: "flex", gap: 16 } satisfies CSSProperties,
  legendItem: (color: string): CSSProperties => ({
    fontSize: 13,
    color: "var(--text-secondary)",
    borderLeft: `3px solid ${color}`,
    paddingLeft: 6,
  }),
  empty: { padding: "40px 0", textAlign: "center", color: "var(--text-muted)", fontSize: 14 } satisfies CSSProperties,
} as const;
