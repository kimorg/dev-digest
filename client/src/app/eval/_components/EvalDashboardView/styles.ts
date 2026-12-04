import type { CSSProperties } from "react";

/** Co-located styles for the Eval Dashboard. */
export const s = {
  page: { padding: "28px 36px", maxWidth: 1280, margin: "0 auto", width: "100%" } satisfies CSSProperties,
  head: { display: "flex", alignItems: "flex-start", gap: 16, marginBottom: 20 } satisfies CSSProperties,
  headText: { flex: 1 } satisfies CSSProperties,
  title: { fontSize: 26, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 6 } satisfies CSSProperties,
  agents: { display: "flex", flexDirection: "column", gap: 12, marginBottom: 32 } satisfies CSSProperties,
  tableWrap: {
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
  empty: { padding: "28px 20px", textAlign: "center", color: "var(--text-muted)", fontSize: 14 } satisfies CSSProperties,
} as const;
