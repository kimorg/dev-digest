import type { CSSProperties } from "react";

/** Co-located styles for EvalRunsTable. */
export const s = {
  wrap: {
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 9,
    overflow: "hidden",
  } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13.5 } satisfies CSSProperties,
  th: {
    textAlign: "left",
    padding: "10px 8px",
    fontSize: 11.5,
    fontWeight: 700,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  row: (isSelected: boolean): CSSProperties => ({
    borderBottom: "1px solid var(--border)",
    background: isSelected ? "var(--bg-hover)" : "transparent",
  }),
  check: { padding: "12px 8px 12px 16px", width: 40 } satisfies CSSProperties,
  cell: { padding: "12px 8px", color: "var(--text-secondary)" } satisfies CSSProperties,
  version: { padding: "12px 8px", color: "var(--accent-text)" } satisfies CSSProperties,
  pass: { padding: "12px 8px", fontWeight: 700 } satisfies CSSProperties,
  empty: { padding: "28px 20px", textAlign: "center", color: "var(--text-muted)", fontSize: 14 } satisfies CSSProperties,
} as const;
