import type { CSSProperties } from "react";

/** Co-located styles for the per-agent eval page. */
export const s = {
  page: {
    padding: "28px 36px",
    maxWidth: 1280,
    margin: "0 auto",
    width: "100%",
    display: "flex",
    flexDirection: "column",
    gap: 20,
  } satisfies CSSProperties,
  back: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    fontSize: 14,
    fontWeight: 500,
    color: "var(--text-secondary)",
    textDecoration: "none",
    alignSelf: "flex-start",
  } satisfies CSSProperties,
  head: { display: "flex", alignItems: "flex-end", gap: 16, flexWrap: "wrap" } satisfies CSSProperties,
  headText: { flex: 1, minWidth: 260 } satisfies CSSProperties,
  titleRow: { display: "flex", alignItems: "center", gap: 12 } satisfies CSSProperties,
  title: { fontSize: 26, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 6 } satisfies CSSProperties,
  controls: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  tiles: { display: "flex", gap: 16, flexWrap: "wrap" } satisfies CSSProperties,
  runsHead: { display: "flex", alignItems: "center", gap: 12 } satisfies CSSProperties,
  selected: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  runsActions: { marginLeft: "auto" } satisfies CSSProperties,
} as const;
