import type { CSSProperties } from "react";

export const s = {
  page: { display: "flex", flexDirection: "column", gap: 16, padding: "22px 24px 48px" } satisfies CSSProperties,
  paused: {
    padding: "8px 12px",
    borderRadius: 7,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    fontSize: 13,
  } satisfies CSSProperties,
  notFound: { display: "flex", flexDirection: "column", alignItems: "center" } satisfies CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "underline" } satisfies CSSProperties,
} as const;
