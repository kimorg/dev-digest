import type { CSSProperties } from "react";
import { scoreColor } from "../../../../helpers";

export const s = {
  tabList: {
    display: "flex",
    gap: 2,
    overflowX: "auto",
    marginBottom: 20,
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  tab: (isActive: boolean, color: string): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "10px 14px",
    border: "none",
    borderBottom: `2px solid ${isActive ? color : "transparent"}`,
    background: "transparent",
    cursor: "pointer",
    whiteSpace: "nowrap",
    fontSize: 13.5,
    fontWeight: isActive ? 600 : 500,
    color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
  }),
  tabIcon: (isActive: boolean, color: string): CSSProperties => ({ color: isActive ? color : "var(--text-muted)" }),
  score: (score: number): CSSProperties => ({ fontSize: 12, fontWeight: 700, color: scoreColor(score) }),
  panel: { display: "flex", flexDirection: "column", gap: 10, maxWidth: 700 } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
