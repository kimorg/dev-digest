import type { CSSProperties } from "react";

/** Columns beyond this many get a fixed minimum width and scroll. */
const MAX_EQUAL_COLUMNS = 4;

export const s = {
  grid: (count: number): CSSProperties => ({
    display: "grid",
    gridTemplateColumns:
      count > MAX_EQUAL_COLUMNS ? `repeat(${count}, minmax(260px, 1fr))` : `repeat(${count}, minmax(0, 1fr))`,
    gap: 12,
    overflowX: count > MAX_EQUAL_COLUMNS ? "auto" : "visible",
  }),
} as const;
