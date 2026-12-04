import type { CSSProperties } from "react";

/** Co-located styles for CompareRunsModal. */
export const s = {
  body: { display: "flex", flexDirection: "column", gap: 18, padding: 24 } satisfies CSSProperties,
  tiles: { display: "flex", gap: 14, flexWrap: "wrap" } satisfies CSSProperties,
  note: {
    fontSize: 13,
    padding: "8px 12px",
    borderRadius: 7,
    background: "var(--bg-surface)",
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  facts: { display: "flex", flexDirection: "column", gap: 6, fontSize: 14 } satisfies CSSProperties,
  lists: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 } satisfies CSSProperties,
  listTitle: { fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 6 } satisfies CSSProperties,
  listItem: { fontSize: 13.5 } satisfies CSSProperties,
  legend: { display: "flex", gap: 14, fontSize: 13, color: "var(--text-secondary)", marginBottom: 8 } satisfies CSSProperties,
  swatch: (color: string): CSSProperties => ({ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: color, marginRight: 6 }),
  diff: {
    background: "var(--bg-base, var(--bg-surface))",
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: "10px 0",
    fontSize: 13,
    lineHeight: 1.6,
    maxHeight: 280,
    overflow: "auto",
  } satisfies CSSProperties,
  line: (kind: "same" | "added" | "removed"): CSSProperties => ({
    padding: "0 14px",
    whiteSpace: "pre-wrap",
    background: kind === "added" ? "var(--ok-bg)" : kind === "removed" ? "var(--crit-bg)" : "transparent",
    color: kind === "added" ? "var(--ok)" : kind === "removed" ? "var(--crit)" : "var(--text-secondary)",
  }),
  muted: { fontSize: 14, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
