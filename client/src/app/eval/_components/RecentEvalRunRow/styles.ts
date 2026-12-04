import type { CSSProperties } from "react";

/** Co-located styles for RecentEvalRunRow. */
export const s = {
  row: { borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  agent: { padding: "12px 8px 12px 16px", fontWeight: 600 } satisfies CSSProperties,
  cell: { padding: "12px 8px", color: "var(--text-secondary)" } satisfies CSSProperties,
  version: { padding: "12px 8px", color: "var(--accent-text)" } satisfies CSSProperties,
  pass: { padding: "12px 16px 12px 8px", fontWeight: 700 } satisfies CSSProperties,
} as const;
