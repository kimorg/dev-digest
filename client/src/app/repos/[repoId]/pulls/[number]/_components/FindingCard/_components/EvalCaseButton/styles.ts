import type { CSSProperties } from "react";

/** Co-located styles for EvalCaseButton. */
export const s = {
  hintWrap: { display: "inline-flex" } satisfies CSSProperties,
  inSet: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "5px 9px",
    fontSize: 12.5,
    fontWeight: 600,
    color: "var(--ok)",
    border: "1px solid var(--border)",
    borderRadius: 6,
    textDecoration: "none",
  } satisfies CSSProperties,
} as const;
