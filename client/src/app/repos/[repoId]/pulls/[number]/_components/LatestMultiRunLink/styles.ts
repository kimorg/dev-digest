import type { CSSProperties } from "react";

export const s = {
  link: {
    display: "inline-flex",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 8,
    padding: "5px 9px",
    borderRadius: 6,
    border: "1px solid var(--border)",
    color: "var(--text-secondary)",
    fontSize: 12.5,
    fontWeight: 500,
    lineHeight: 1.2,
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  running: {
    padding: "0 6px",
    borderRadius: 5,
    background: "var(--accent-bg)",
    color: "var(--accent-text)",
    fontSize: 11,
    fontWeight: 600,
  } satisfies CSSProperties,
} as const;
