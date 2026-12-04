import type { CSSProperties } from "react";

/** Co-located styles for AgentEvalRow. */
export const s = {
  row: {
    display: "flex",
    alignItems: "center",
    gap: 18,
    padding: "16px 20px",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 11,
    color: "inherit",
    textDecoration: "none",
  } satisfies CSSProperties,
  icon: {
    display: "grid",
    placeItems: "center",
    width: 36,
    height: 36,
    borderRadius: 8,
    background: "var(--accent-bg)",
    color: "var(--accent-text)",
    flexShrink: 0,
  } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  nameRow: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  name: { fontSize: 16, fontWeight: 600 } satisfies CSSProperties,
  sub: { fontSize: 13, color: "var(--text-muted)", marginTop: 4 } satisfies CSSProperties,
  metrics: { display: "flex", gap: 28 } satisfies CSSProperties,
  metric: { display: "flex", flexDirection: "column", alignItems: "center", gap: 2, minWidth: 54 } satisfies CSSProperties,
  metricLabel: { fontSize: 11, letterSpacing: "0.06em", color: "var(--text-muted)" } satisfies CSSProperties,
  metricValue: (color: string): CSSProperties => ({ fontSize: 22, fontWeight: 700, color }),
  chevron: { color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
} as const;
