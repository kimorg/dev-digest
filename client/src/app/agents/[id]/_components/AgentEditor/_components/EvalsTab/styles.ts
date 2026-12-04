import type { CSSProperties } from "react";

/** Co-located styles for the Evals tab. */
export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 24 } satisfies CSSProperties,
  metricsHead: { display: "flex", alignItems: "center", justifyContent: "space-between" } satisfies CSSProperties,
  dashLink: { fontSize: 13, color: "var(--text-secondary)", textDecoration: "none" } satisfies CSSProperties,
  tiles: { display: "flex", gap: 16, flexWrap: "wrap" } satisfies CSSProperties,
  noRuns: { marginTop: 10, fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  casesHead: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  casesTitle: { fontSize: 18, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  passing: {
    fontSize: 12.5,
    fontWeight: 600,
    padding: "3px 10px",
    borderRadius: 5,
    color: "var(--ok)",
    background: "var(--ok-bg)",
  } satisfies CSSProperties,
  headActions: { marginLeft: "auto", display: "flex", gap: 8 } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
} as const;
