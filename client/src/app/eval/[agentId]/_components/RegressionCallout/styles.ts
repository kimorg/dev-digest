import type { CSSProperties } from "react";

/** Co-located styles for RegressionCallout. */
export const s = {
  box: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "12px 16px",
    borderRadius: 9,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    fontSize: 14,
  } satisfies CSSProperties,
  icon: { color: "var(--warn)", flexShrink: 0 } satisfies CSSProperties,
} as const;
