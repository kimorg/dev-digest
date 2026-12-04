import type { CSSProperties } from "react";
import type { CaseStatus } from "../../helpers";

const STATUS_COLOR: Record<CaseStatus, string> = {
  passed: "var(--ok)",
  failed: "var(--crit)",
  errored: "var(--warn)",
  running: "var(--accent)",
  never: "var(--text-muted)",
};

/** Co-located styles for EvalCaseRow. */
export const s = {
  row: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    padding: "14px 16px",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 9,
  } satisfies CSSProperties,
  statusIcon: (status: CaseStatus): CSSProperties => ({
    display: "grid",
    placeItems: "center",
    width: 20,
    flexShrink: 0,
    color: STATUS_COLOR[status],
  }),
  spin: { animation: "ddspin 1s linear infinite" } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  name: {
    fontSize: 14,
    fontWeight: 600,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  meta: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
    marginTop: 3,
    fontSize: 13,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  tag: {
    fontSize: 11,
    fontWeight: 600,
    padding: "1px 7px",
    borderRadius: 4,
    background: "var(--bg-hover)",
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 4, flexShrink: 0 } satisfies CSSProperties,
} as const;
